import {label,style,type Style} from './studio-shape.js';
import {fingerprint} from './revisions.js';
import {z} from './schema.js';

const prefix='minecraft_blockbench_mcp:studio:v1:';
type Obj=Record<string,any>;
const stored=z.object({revision:z.string().regex(/^[a-f0-9]{24}$/),design:style}).strict();

function library(){
  const db=globalThis.localStorage;
  if(!db)throw Error('Editor storage unavailable. Use action:recipe to save externally.');
  return db;
}
export function listSlots(){
  const db=library(),slots=[];
  for(let i=0;i<db.length;i++){
    const key=db.key(i);
    if(key?.startsWith(prefix))slots.push(key.slice(prefix.length));
  }
  return slots.sort();
}
export async function readSlot(slot:string){
  const raw=library().getItem(prefix+slot);
  if(!raw||raw.length>65536)throw Error('Missing or invalid saved recipe');
  const parsed=stored.parse(JSON.parse(raw));
  if((await fingerprint(JSON.stringify(parsed.design))).slice(0,24)!==parsed.revision)
    throw Error('Recipe checksum mismatch');
  return parsed;
}
export async function writeSlot(slot:string,value:{revision:string;design:Style}|null,expected?:string){
  const db=library(),key=prefix+slot,old=db.getItem(key);
  if(old!==null){
    const current=await readSlot(slot);
    if(current.revision!==expected||db.getItem(key)!==old)
      throw Error('Slot exists or changed; supply its current revision as since');
  }else if(expected||!value)throw Error('Missing saved recipe');
  else if(listSlots().length>=32)throw Error('Studio library has 32 slots');
  if(value){
    const raw=JSON.stringify(value);
    if(raw.length>65536)throw Error('Recipe exceeds 64K characters');
    db.setItem(key,raw);
  }else db.removeItem(key);
  return {slot,revision:value?.revision,removed:!value};
}

export const transfer=z.object({
  slot:label,parts:z.array(label).min(1).max(24),parent:label,prefix:label.optional()
}).strict();

// Copy geometry from a generated asset, not an editor project. Convert each
// bound to a pivot-relative offset in the destination recipe's units.
export function graft(source:Obj,destination:Obj,spec:z.infer<typeof transfer>){
  const src=source.model,dst=destination.model;
  const target=dst.groups.find((g:Obj)=>g.name===spec.parent);
  if(!target||target.name==='hitbox'||target.name.endsWith('_leg'))throw Error('Invalid destination bone');
  const owners=new Map<string,Obj>();
  function visit(nodes:any[],owner?:Obj){
    for(const n of nodes)if(typeof n==='string'){
      if(owner)owners.set(n,owner);
    }else visit(n.children,src.groups.find((g:Obj)=>g.uuid===n.uuid));
  }
  visit(src.outliner);
  const {stretch,scale,build}=destination.summary;
  const factor=stretch.map((v:number,i:number)=>v*scale*(i!==0?1:build==='stocky'?1.25:build==='slim'?.8:1));
  const parts=spec.parts.map(name=>{
    const cube=src.elements.find((c:Obj)=>c.name===name),owner=owners.get(cube?.uuid);
    if(!owner||owner.name==='hitbox')throw Error('Missing visual part: '+name);
    const shift=(point:number[])=>point.map((v,i)=>+((target.origin[i]+v-owner.origin[i])/factor[i]).toFixed(5));
    return {name:(spec.prefix??'copy')+'_'+name,parent:target.name,from:shift(cube.from),to:shift(cube.to)};
  });
  return style.parse({...destination.design,parts:[...(destination.design.parts??[]),...parts]});
}
