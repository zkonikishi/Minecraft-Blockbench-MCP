import {refinement,refineProject,type Review} from './refine-project.js';
import type {Sampler} from './visual-motion.js';
import {z} from './schema.js';
import {zodTool} from './registry.js';
import {compileProject} from './creature-tools.js';
import {auditModel,textureLookup} from './engine-audit.js';
import {compactSiblings} from './geometry-optimization.js';
import {ready, newError} from './build-batch.js';
import {fingerprint} from './revisions.js';

type Obj = Record<string,any>;
type Patch = {id:string; face:string; before:number[]; after:number[]};
const request=z.object({
  commit:z.boolean().optional(), ticket:z.string().regex(/^[0-9a-f]{32}$/).optional(),
  refine:refinement.optional(),deduplicate:z.boolean().optional(), uv:z.boolean().optional()
}).strict();

function editable(cube:Obj){
  const seen=new Set();
  for(let n=cube;n&&typeof n==='object';n=n.parent){
    if(seen.has(n)||n.locked||n.visibility===false||n.export===false||/^(hitbox$|shadow$|b_|ob_)/i.test(n.name??''))return false;
    seen.add(n);
  }
  return true;
}

// Translate the entire rectangle. Do not clamp individual corners, shrink,
// unmirror, resize a texture or guess how to re-map a box or animated atlas.
function translated(uv:number[],width:number,height:number){
  const next=[...uv];
  for(const [i,size] of [width,height].entries()){
    const lo=Math.min(uv[i],uv[i+2]),hi=Math.max(uv[i],uv[i+2]);
    if(!Number.isFinite(size)||size<=0||hi-lo>size||hi===lo)return null;
    const shift=lo<0?-lo:hi>size?size-hi:0;
    next[i]+=shift;next[i+2]+=shift;
    if(Math.abs(next[i+2]-next[i]-(uv[i+2]-uv[i]))>1e-7)return null;
  }
  return next;
}
function plan(model:Obj,host:Obj,uv:boolean,deduplicate:boolean){
  const live=new Map<string,Obj>(host.Cube.all.map((c:Obj)=>[c.uuid,c]));
  if(live.size!==host.Cube.all.length)throw Error('Ambiguous live cube identifiers');
  const before=auditModel(model,'both');
  const lookup=textureLookup(model.textures??[]);
  const sheets=new Map<string,Obj>((host.Texture?.all??[]).map((t:Obj)=>[t.uuid,t]));
  const changes:Patch[]=[];
  const skipped:Record<string,number>={};
  function skip(reason:string){skipped[reason]=(skipped[reason]??0)+1;}
  // Work exclusively on a detached copy; never ask the editor to load it.
  const duplicates=deduplicate?compactSiblings(structuredClone(model),513):{removed:0,examples:[]};
  if(duplicates.removed>512)throw Error('Too many duplicates for one repair');
  const removals=duplicates.examples.filter(({keep,remove})=>{
    const a=live.get(keep),b=live.get(remove);
    if(!before.ok||!a||!b||a.parent!==b.parent||!editable(a)||!editable(b)){
      skip('protectedDuplicate');return false;
    }
    return true;
  });
  const removed=new Set(removals.map(r=>r.remove));
  if(uv)for(const e of model.elements){
    if((e.type??'cube')!=='cube'||removed.has(e.uuid))continue;
    const cube=live.get(e.uuid);
    for(const [face,f] of Object.entries<Obj>(e.faces??{})){
      const tex=lookup(f.texture),old=f.uv;
      if(!tex||!Array.isArray(old)||old.length!==4||!old.every(Number.isFinite))continue;
      const w=tex.uv_width??model.resolution?.width,h=tex.uv_height??model.resolution?.height;
      if(!old.some((v:number,i:number)=>v<0||v>(i%2?h:w)))continue;
      if(!cube||!editable(cube)){skip('protectedCube');continue;}
      if(cube.box_uv||e.box_uv||host.Project.box_uv||model.meta?.box_uv){skip('boxUV');continue;}
      const sheet=sheets.get(tex.uuid);
      if(!sheet||sheet.frameCount>1||sheet.frame_count>1){skip('unsupportedTexture');continue;}
      const native=cube.faces?.[face];
      if(!native||JSON.stringify(native.uv)!==JSON.stringify(old)){skip('geometryMismatch');continue;}
      const next=translated(old,w,h);
      if(!next){skip('cannotTranslate');continue;}
      changes.push({id:e.uuid,face,before:old,after:next});
      if(changes.length>4096)throw Error('Too many UV changes for one repair');
    }
  }
  const summary={translatedFaces:changes.length,removedCubes:removals.length,skipped,
    examples:changes.slice(0,4),duplicates:removals.slice(0,4),runtimeVerified:false};
  return {summary,live,changes,removals,removed,before};
}
function apply(g:Obj,project:Obj,p:ReturnType<typeof plan>,original:string){
  const undo=g.Undo;
  if(!undo?.initEdit||!undo.finishEdit||!undo.cancelEdit)throw Error('Native reversible edit API unavailable');
  const touched=[...new Set([...p.changes.map(c=>c.id),...p.removed])].map(id=>p.live.get(id)!);
  const aspects={elements:touched,groups:[],outliner:!!p.removals.length};
  ready(g,project);
  undo.initEdit(aspects);
  const save=undo.current_save;
  if(!save)throw Error('Missing native undo snapshot');
  const own=()=>g.Project===project&&g.Undo===undo&&undo.current_save===save;
  try{
    for(const c of p.changes){
      if(!own())throw Error('Edit ownership lost');
      const cube=p.live.get(c.id)!;
      cube.faces[c.face].uv.splice(0,4,...c.after);
    }
    for(const {remove} of p.removals){
      if(!own())throw Error('Edit ownership lost');
      p.live.get(remove)!.remove(false);
    }
    g.Canvas?.updateAll?.();
    if(!own())throw Error('Edit ownership lost');
    const after=compileProject(false);
    const saved=new Map<string,Obj>(after.elements.map((e:Obj)=>[e.uuid,e]));
    const liveIds=new Set(g.Cube.all.map((c:Obj)=>c.uuid));
    if(liveIds.size!==p.live.size-p.removed.size)throw Error('Unexpected cube count after repair');
    for(const id of p.live.keys()){
      if(p.removed.has(id)?(saved.has(id)||liveIds.has(id)):(!saved.has(id)||!liveIds.has(id)))
        throw Error('Unexpected cube membership after repair');
    }
    for(const c of p.changes){
      const actual=saved.get(c.id)?.faces?.[c.face]?.uv;
      const live=p.live.get(c.id)?.faces?.[c.face]?.uv;
      if([actual,live].some(uv=>!uv||c.after.some((n,i)=>!Number.isFinite(uv[i])||Math.abs(uv[i]-n)>1e-6)))
        throw Error('Native UV readback failed');
    }
    const audit=auditModel(after,'both');
    const error=newError(p.before,audit);
    if(error)throw Error(error.code+' at '+error.path);
    if(!own())throw Error('Edit ownership lost');
    undo.finishEdit('Minecraft MCP repair',{...aspects,elements:touched.filter(c=>!p.removed.has(c.uuid))});
    return {...p.summary,committed:true,remainingUvBounds:audit.findings.filter(f=>f.code==='UV_BOUNDS').length};
  }catch(error){
    if(!own())throw Error('Edit ownership lost. Inspect the project before retrying.');
    undo.cancelEdit(true);
    g.Canvas?.updateAll?.();
    if(g.Project!==project||undo.current_save||JSON.stringify(compileProject(false))!==original)
      throw Error('Rollback unverified; inspect project before retrying');
    throw Error('Repair cancelled and restored: '+String(error));
  }
}
export function repairTool(sample:Sampler){
  let copy:{project:WeakRef<object>;ticket:string;review:Review;expires:number}|undefined;
  let prior:{project:WeakRef<object>;ticket:string;digest:string;actions:string;uv:boolean;deduplicate:boolean;expires:number}|undefined;
  return zodTool('mc2_model_repair','Generic/free. Preview UV translation (may change sampled pixels). Opt in to deduplicate exact unreferenced siblings. Review examples then apply with only commit:true and the single-use ticket within five minutes. One Undo for legacy edits. refine: round, rig (tapered automatic chains), cloth (secondary motion), automatic pixel atlas, texture dedup and repairs (batch collision clearance) on a NEW tab. No changes to source.',request,async raw=>{
    const a=raw as z.infer<typeof request>;
    const host=globalThis as Obj,project=host.Project;
    ready(host,project);
    if(a.commit?(!a.ticket||a.uv!==undefined||a.deduplicate!==undefined||a.refine!==undefined):a.ticket!==undefined)
      throw Error('Apply with only commit:true and a preview ticket');
    const pending=copy;
    copy=undefined;
    if(a.refine||(a.commit&&pending)){
      prior=undefined;
      if(a.uv!==undefined||a.deduplicate!==undefined)throw Error('Use refine separately from in-place repair');
      if(a.commit&&(pending?.ticket!==a.ticket||pending!.project.deref()!==project||Date.now()>=pending!.expires))
        throw Error('Unknown or expired refinement preview');
      const res=await refineProject(a.refine??pending!.review.spec,sample,a.commit?pending!.review:undefined);
      if(!res.review)return {...res.summary,committed:!!a.commit};
      const ticket=crypto.randomUUID().replaceAll('-','');
      copy={project:new WeakRef(project),ticket,review:res.review,expires:Date.now()+300000};
      return {...res.summary,committed:false,ticket};
    }
    if(a.commit&&(!prior||prior.ticket!==a.ticket||prior.project.deref()!==project||Date.now()>=prior.expires))
      throw Error('Unknown or expired preview; preview again');
    const current=a.commit?prior:undefined;
    prior=undefined;
    const uv=current?.uv??a.uv??true,deduplicate=current?.deduplicate??a.deduplicate??false;
    const text=JSON.stringify(compileProject(false));
    const digest=await fingerprint(text);
    ready(host,project);
    if((current&&digest!==current.digest)||text!==JSON.stringify(compileProject(false)))
      throw Error('Project changed since preview; preview again');
    // Resolve live objects only after the final async boundary. Native state
    // (e.g. a newly locked parent) may not appear in the saved project JSON.
    const p=plan(JSON.parse(text),host,uv,deduplicate);
    const actions=JSON.stringify([p.changes,p.removals]);
    if(current){
      if(Date.now()>=current.expires)throw Error('Expired preview; preview again');
      if(actions!==current.actions)throw Error('Repair plan changed; preview again');
      return apply(host,project,p,text);
    }
    if(!p.changes.length&&!p.removals.length)return {...p.summary,committed:false};
    const ticket=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    prior={project:new WeakRef(project),ticket,digest,actions,uv,deduplicate,expires:Date.now()+300000};
    return {...p.summary,committed:false,ticket};
  },{projectChange:true,annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false}});
}
