import {z} from './schema.js';
import {zodTool} from './registry.js';
import {compileProject} from './creature-tools.js';
import {paintOptions,planPaint,type PaintSnapshot} from './build-paint.js';
import {planAtlas} from './build-atlas.js';
import {auditModel,textureLookup,type EngineTarget} from './engine-audit.js';
import {auditBrief} from './brief-review.js';
import {inspectShape} from './quality-pass.js';
import {fingerprint} from './revisions.js';

const ref=z.string().trim().min(1).max(128);
const xyz=z.array(z.number().finite().min(-1e6).max(1e6)).length(3);
const operation=z.object({
  kind:z.enum(['group','cube','edit']),name:ref,parent:ref.optional(),
  from:xyz.optional(),to:xyz.optional(),origin:xyz.optional(),rotation:xyz.optional(),
  by:xyz.optional(),texture:ref.optional(),map:z.boolean().optional()
}).strict();
const atlas=z.object({
  paint:paintOptions.optional(),texture:ref,density:z.number().finite().min(.0625).max(64).optional(),
  padding:z.number().int().min(0).max(32).optional(),reuse:z.boolean().optional()
}).strict();
const schema=z.object({
  atlas:atlas.optional(),
  ops:z.array(operation).min(1).max(96).optional(),
  chunks:z.array(z.array(operation).min(1).max(96)).min(2).max(4).optional(),
  target:z.enum(['bettermodel','modelengine','both']).optional(),
  commit:z.boolean().default(false),ticket:z.string().regex(/^[a-f0-9]{16}$/).optional()
}).strict();
type Op=z.infer<typeof operation>;
type Host=Record<string,any>;
type Audit=ReturnType<typeof auditModel>;
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
const geometry=(model:Host)=>JSON.stringify([model.elements,model.groups,model.outliner]);

function resolveOne(nodes:any[],ref:string,kind:string){
  const found=nodes.filter(n=>n.uuid===ref||n.name===ref);
  if(found.length!==1)throw Error('Missing or ambiguous '+kind+': '+ref);
  return found[0];
}
function unlocked(node:any){
  const seen=new Set();
  for(let n=node;n&&typeof n==='object';n=n.parent){
    if(seen.has(n))throw Error('Cyclic parent hierarchy');
    seen.add(n);
    if(n.locked)throw Error('Locked node: '+n.name);
  }
}

function plan(g:Host,ops:Op[],model:Host,options?:z.infer<typeof atlas>,prior?:PaintSnapshot){
  const sheet=options?resolveOne(g.Texture?.all??[],options.texture,'texture'):undefined;
  if(options){
    if(!sheet.uuid||g.Project.box_uv)throw Error('Atlas requires a named texture and per-face UV');
    if(sheet.frameCount>1||sheet.frame_count>1)throw Error('Use a static texture');
  }
  const groups:any[]=g.Group.all,cubes:any[]=g.Cube.all;
  const names=new Set<string>(),pending=new Set<string>(),edited=new Set<any>();
  for(const n of [...groups,...cubes]){names.add(n.name);names.add(n.uuid);}
  // Index by both identity and display name, but never resolve a collision.
  const byRef=new Map<string,Host|null>();
  if(ops.length>=16)for(const c of cubes)for(const key of [c.uuid,c.name]){
    byRef.set(key,byRef.has(key)&&byRef.get(key)!==c?null:c);
  }
  const shift=(v:number[],by:number[])=>v.map((x,i)=>x+by[i]);
  const steps=ops.map((op,index)=>{
    const fail=(reason:string):never=>{throw Error('ops['+index+']: '+reason);};
    const {kind,name,parent,by,texture}=op;
    if(op.map!==undefined&&(kind!=='edit'||!options))fail('map is only for atlas edits');
    if(options&&texture)fail('Use atlas.texture instead of per-cube texture');
    const map=!!options&&(kind==='cube'||op.map===true);
    let {from,to,origin,rotation}=op;
    let existing:any,owner:any,textureId:string|undefined;
    if(kind==='edit'){
      if(parent||texture)fail('parent and texture are creation-only');
      existing=byRef.size?byRef.get(name):resolveOne(cubes,name,'cube');
      if(!existing)fail('Missing or ambiguous cube: '+name);
      unlocked(existing);
      if(edited.has(existing))fail('Combine edits to the same cube');
      edited.add(existing);
      if(by){
        if(from||to||origin)fail('by cannot be combined with absolute coordinates');
        from=shift(existing.from,by);to=shift(existing.to,by);origin=shift(existing.origin,by);
      }
      if(!map&&!from&&!to&&!origin&&!rotation)fail('Empty edit');
      from??=existing.from;to??=existing.to;
    }else{
      if(names.has(name))fail('Duplicate node name: '+name);
      names.add(name);
      if(by)fail('by only applies to edits');
      if(parent&&!pending.has(parent)){
        owner=resolveOne(groups,parent,'parent');
        unlocked(owner);
      }
      if(kind==='group'){
        if(from||to||texture)fail('A group only takes parent, origin and rotation');
        pending.add(name);
      }else{
        if(!parent||!from||!to)fail('A cube requires parent, from and to');
        const textures=g.Texture?.all??[];
        textureId=map?sheet.uuid:texture?resolveOne(textures,texture,'texture').uuid:(g.Texture?.getDefault?.()??textures[0])?.uuid;
      }
    }
    if(kind!=='group'){
      if(!from||!to||from.some((v,i)=>v>to![i]))fail('Inverted cube bounds');
      if([from,to,origin].some(v=>v&&(!Array.isArray(v)||v.length!==3||![0,1,2].every(i=>Number.isFinite(v[i])&&Math.abs(v[i])<=1e6))))fail('Cube outside coordinate range');
    }
    const fields:Record<string,number[]>={};
    if(from)fields.from=[...from];
    if(to)fields.to=[...to];
    if(origin)fields.origin=[...origin];
    if(rotation)fields.rotation=[...rotation];
    return {kind,name,parent,existing,owner,fields,textureId,map};
  });
  const mapping=options?planAtlas(model,steps,sheet.uuid,options):undefined;
  const paint=options?.paint&&mapping?planPaint(sheet,model.resolution,mapping.regions,options.paint,prior):undefined;
  return {steps,mapping,paint,edited:[...edited],counts:{groups:pending.size,cubes:steps.length-edited.size-pending.size,edits:edited.size}};
}

// Match existing errors by location as well as code. Fixing an unrelated error
// must not mask an additional defect at a different node.
export function newError(before:Audit,after:Audit){
  const counts=new Map<string,number>();
  for(const report of [before,after]){
    for(const f of report.findings){
      if(f.severity!=='error')continue;
      const key=JSON.stringify([f.code,f.path]);
      const n=counts.get(key)??0;
      if(report===after&&!n)return f;
      counts.set(key,n+(report===before?1:-1));
    }
  }
}

export function ready(g:Host,project:any){
  if(!project||project!==g.Project||g.Format?.id!=='free')throw Error('Use the same open Generic/free project');
  const mode=g.Modes?.selected?.id??g.Modes?.id;
  if(g.Timeline?.playing||g.Modes?.animate||(mode&&mode!=='edit'))throw Error('Stop playback and switch to Edit mode');
  if(g.Undo?.current_save)throw Error('Finish the current Blockbench edit first');
  if(!g.Cube?.all||!g.Group?.all)throw Error('Native geometry API unavailable');
}

// No awaits, nested tools or additional undo entries inside the edit.
function commit(g:Host,project:any,batch:ReturnType<typeof plan>,before:Audit,original:string,target:EngineTarget){
  const undo=g.Undo;
  if(!undo?.initEdit||!undo.finishEdit||!undo.cancelEdit)throw Error('Native reversible edit API unavailable');
  const aspects={...batch.paint?.aspects,elements:[...batch.edited],groups:[] as any[],outliner:true};
  const groups=new Map<string,any>();
  const created:any[]=[],ids:string[]=[];
  const label='Minecraft MCP build batch';
  ready(g,project);
  undo.initEdit(aspects);
  const save=undo.current_save;
  if(!save)throw Error('Native undo did not expose an active edit; no geometry written');
  const own=()=>project===g.Project&&undo===g.Undo&&save===undo.current_save;
  try{
    for(const step of batch.steps){
      if(!own())throw Error('Active edit changed');
      const {kind,name,owner,parent,existing,fields,textureId}=step;
      if(existing){
        existing.extend(fields);
        batch.mapping?.apply(step,existing);
        ids.push(existing.uuid);
        continue;
      }
      const dest=parent?(owner??groups.get(parent)):'root';
      if(!dest)throw Error('Parent disappeared: '+parent);
      const node=kind==='group'?new g.Group({name,...fields}):new g.Cube({
        name,origin:[...fields.from],...fields,autouv:1,box_uv:!!project.box_uv
      });
      created.push(node);
      (kind==='group'?aspects.groups:aspects.elements).push(node);
      node.init();node.addTo(dest);
      if(node.name!==name||!node.uuid||node.parent!==dest)throw Error('Unexpected native placement: '+name);
      if(kind==='group')groups.set(name,node);
      else if(batch.mapping)batch.mapping.apply(step,node);
      else{
        node.mapAutoUV?.();
        if(textureId){
          for(const face of Object.values(node.faces) as any[])face.texture=textureId;
        }
      }
      ids.push(node.uuid);
    }
    if(!own())throw Error('Active edit changed during build');
    g.Canvas?.updateAll?.();
    if(!own())throw Error('Active edit changed before validation');
    const model=compileProject(false);
    const resolve=textureLookup(model.textures??[]);
    const saved=new Map<string,Host>((model.elements??[]).map((e:Host)=>[e.uuid,e]));
    for(const [i,{kind,fields}] of batch.steps.entries()){
      if(kind==='group')continue;
      const cube=saved.get(ids[i]);
      if(!cube||['from','to'].some(key=>fields[key].some((n,j)=>
        !Number.isFinite(cube[key]?.[j])||Math.abs(cube[key][j]-n)>1e-5)))
        throw Error('Native cube bounds not preserved at ops['+i+']');
    }
    const live=new Map<string,Host>([...g.Group.all,...g.Cube.all].map(n=>[n.uuid,n]));
    for(const [i,{fields}] of batch.steps.entries()){
      const node=live.get(ids[i]);
      if(node&&batch.steps[i].map)batch.mapping!.verify(batch.steps[i],node,saved.get(ids[i])!,resolve);
      if(!node||Object.entries(fields).some(([key,v])=>v.some((n,j)=>
        !Number.isFinite(node[key]?.[j])||Math.abs(node[key][j]-n)>1e-5)))
        throw Error('Native geometry changed unexpectedly at ops['+i+']');
    }
    const after=auditModel(model,target);
    const error=newError(before,after);
    if(error)throw Error(error.code+' at '+error.path+': '+error.message);
    const shape=inspectShape(model,{limit:2,tolerance:.25,mirror_x:0,optimize_geometry:false});
    const result={committed:true,paint:batch.paint?.summary,atlas:batch.mapping?.summary,counts:batch.counts,ids,engine:auditBrief(after,2),
      shape:shape.shape.counts,uv:shape.uv.counts,undo:label};
    if(!own())throw Error('Active edit changed before commit');
    if(batch.paint){
      if(!g.Texture.all.includes(batch.paint.aspects.textures[0]))throw Error('Texture removed during build');
      batch.paint.write();
      if(!own())throw Error('Active edit changed during paint');
    }
    undo.finishEdit(label,aspects);
    return result;
  }catch(e){
    // Never undo the last history item: it might belong to the user.
    if(!own())throw Error('Edit ownership lost; inspect project before retrying. '+message(e));
    try{
      undo.cancelEdit(true);
      if(project!==g.Project||undo.current_save)throw Error('Active edit changed during rollback');
      batch.paint?.verifyCancelled();
      // Some hosts restore edited fields but leave newly initialized nodes registered.
      for(const node of created.reverse()){
        if(g.Cube.all.includes(node)||g.Group.all.includes(node))node.remove(false);
      }
      g.Canvas?.updateAll?.();
      if(geometry(compileProject(false))!==original)throw Error('Geometry differs after cancellation');
    }catch(revert){
      throw Error('Rollback unverified; inspect project before retrying: '+message(revert)+'; cause: '+message(e));
    }
    throw Error('Batch cancelled; geometry restored. '+message(e));
  }
}

export function buildBatchTool(){
  let preview:{ticket:string;project:WeakRef<object>;digest:string;pixels?:PaintSnapshot;ops:Op[];options?:z.infer<typeof atlas>;target:EngineTarget}|undefined;
  return zodTool('mc_build_batch','Generic/free: group (parent optional), cube (parent/from/to, optional texture), edit (name or UUID, by or absolute bounds). Declare parents first. Use ops (1–96) or chunks (2–4 arrays of 1–96, one atomic transaction, no repeated edits). Optional atlas packs new cubes and map:true edits on one texture; reuse shares equal same-direction tiles. atlas.paint fills transparent pixels only (#RRGGBB). Default preflight only. Commit with ticket + commit:true or ops + commit:true. One Undo; new engine errors cancel.',schema,async raw=>{
    const a=raw as z.infer<typeof schema>,g=globalThis as any,project=g.Project;
    ready(g,project);
    if(a.chunks&&(a.ops||a.ticket))throw Error('Use chunks instead of ops or ticket');
    let ops=a.chunks?.flat()??a.ops,options=a.atlas,target=a.target??'both';
    const prior=preview;
    if(a.ticket){
      if(!a.commit||a.ops||a.target||a.atlas)throw Error('Use only ticket and commit:true');
      if(!prior||prior.ticket!==a.ticket||prior.project.deref()!==project)throw Error('Unknown or expired preview; preview again');
      preview=undefined;ops=prior.ops;options=prior.options;target=prior.target;
    }
    if(!ops)throw Error('Provide ops or a preview ticket');
    preview=undefined;
    const model=compileProject(false);
    if(!a.commit||a.ticket){
      const text=JSON.stringify(model);
      const digest=await fingerprint(text);
      ready(g,project);
      if((a.ticket&&digest!==prior!.digest)||JSON.stringify(compileProject(false))!==text)
        throw Error('Project changed since preview; preview again');
      if(!a.commit){
        const {counts,mapping,paint}=plan(g,ops,model,options);
        const ticket=Array.from(crypto.getRandomValues(new Uint8Array(8)),v=>v.toString(16).padStart(2,'0')).join('');
        preview={ticket,digest,pixels:paint?.snapshot,project:new WeakRef(project),ops,options,target};
        return {committed:false,ticket,counts,target,paint:paint?.summary,atlas:mapping?.summary,baseline:auditBrief(auditModel(model,target),2)};
      }
    }
    const batch=plan(g,ops,model,options,a.ticket?prior!.pixels:undefined);
    const before=auditModel(model,target);
    return commit(g,project,batch,before,geometry(model),target);
  },{annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false}});
}
