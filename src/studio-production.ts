import type {ToolDefinition} from './registry.js';
import {style,type Style} from './studio-shape.js';
import type {z} from './schema.js';
import type {production} from './studio-pack.js';

type Obj=Record<string,any>;
type Settings=z.infer<typeof production>;

// Do not re-enter the registry queue. Only validated, fixed Studio operations
// are called, never arbitrary names, raw provider arguments or shell commands.
export async function produce(tools:Map<string,ToolDefinition>,base:Style,variants:Style[]|undefined,settings:Settings){
  const {check,...options}=settings;
  const designs=(variants??[{}]).map(p=>style.parse({...base,...p}));
  if(designs.length>3)throw Error('Produce accepts at most three models');
  const names=designs.map(d=>d.name??'walker');
  if(new Set(names).size!==names.length)throw Error('Give each production item a unique name');
  if(check&&designs.some(d=>d.geometry==='hull'||d.geometry==='free'))
    throw Error('Use check:false for free geometry or hulls');
  const invoke=async(name:'mc_studio'|'mc_studio_pack',args:Obj)=>{
    const tool=tools.get(name)!;
    return await tool.execute(tool.validate!(args)) as Obj;
  };
  const items:Obj[]=[];
  for(const [i,design] of designs.entries()){
    const name=names[i];
    const preview=await invoke('mc_studio',{action:'preview',design});
    if(!preview.ok){
      items.push({name,state:'invalid',issues:preview.issues,editorChecked:false});
      continue;
    }
    const selected=check?await invoke('mc_studio',{action:'deliver',revision:preview.revision}):preview;
    const {revision}=selected;
    const meta={name,revision,editorChecked:check,clips:selected.clips,issues:selected.issues};
    if(selected.needsReview){
      items.push({...meta,state:'review',warnings:selected.walk.contacts.filter((p:Obj)=>p.flagged),
        framing:selected.check.needsReview,walkFrames:selected.walk.frames.filter((f:Obj)=>f.state!=='clear')});
      continue;
    }
    const pack=await invoke('mc_studio_pack',{...options,revision});
    if(!pack.ok){
      items.push({...meta,state:'blocked',reports:pack.reports,
        conflicts:pack.files.filter((f:Obj)=>f.status==='conflict').map((f:Obj)=>f.path)});
      continue;
    }
    const changed=pack.files.filter((f:Obj)=>f.status==='new');
    const bytes=changed.reduce((n:number,f:Obj)=>n+(f.copyFrom?0:f.bytes),0);
    items.push({...meta,state:'ready',total:pack.files.length,changed:changed.length,bytes,
      ...(options.include_files?{files:changed,manifest:pack.manifest}:{})});
  }
  const ready=items.filter(i=>i.state==='ready').length;
  return {ok:ready===items.length,counts:{total:items.length,ready},items,runtimeVerified:false};
}
