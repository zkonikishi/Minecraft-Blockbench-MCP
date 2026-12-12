import {z} from './schema.js';
import {zodTool} from './registry.js';
import {compileProject} from './creature-tools.js';
import {fingerprint,revisions} from './revisions.js';

type Obj=Record<string,any>;
type Item={kind:string,id:string,name?:string,parent?:string|null,from?:number[],to?:number[],origin?:number[],rotation?:number[],length?:number};
type Row={item:Item;hash:string};
type Snapshot={pixels:boolean;blocks:string[];rows:Map<string,Row>;counts:Record<string,number>};
const revision=z.string().regex(/^[a-f0-9]{16}$/);
const schema=z.object({since:revision.optional(),at:revision.optional(),pixels:z.boolean().optional(),
  offset:z.number().int().min(0).default(0),limit:z.number().int().min(0).max(50).default(10)}).strict();

async function snapshot(model:Obj,pixels:boolean,previous?:Snapshot):Promise<Snapshot>{
  const {elements,groups=[],outliner,textures=[],animations=[],...settings}=model;
  if(![elements,groups,outliner,textures,animations].every(Array.isArray))throw Error('Invalid project arrays');
  const parents=new Map<string,string|null>(),inline=new Map<string,Obj>();
  const order:string[]=[];
  function visit(nodes:any[],parent:string|null,depth:number){
    if(depth>128||!Array.isArray(nodes))throw Error('Invalid hierarchy');
    for(const n of nodes){
      const id=typeof n==='string'?n:n?.uuid;
      if(typeof id!=='string'||!id||id.length>256||parents.has(id))throw Error('Missing or repeated outliner ID');
      parents.set(id,parent);order.push(id);
      if(typeof n==='object'){
        const {children=[],...attrs}=n;
        inline.set(id,attrs);
        visit(children,id,depth+1);
      }
    }
  }
  visit(outliner,null,0);
  const rows=new Map<string,Row>(),counts:Record<string,number>={};
  const jobs:{key:string,row:Row,text:string}[]=[];
  function add(kind:string,id:string,node:Obj,value:unknown,parent?:string|null){
    const key=kind+':'+id;
    if(typeof id!=='string'||!id||id.length>256||rows.has(key))throw Error('Invalid or duplicate '+kind+' ID');
    if(rows.size>=12000)throw Error('Context exceeds 12000 records; inspect selected nodes instead');
    const item:Item={kind,id,parent};
    if(typeof node.name==='string')item.name=node.name.slice(0,96);
    for(const field of ['from','to','origin','rotation'] as const){
      const v=node[field];
      if(Array.isArray(v)&&v.length===3&&v.every(Number.isFinite))item[field]=v.slice();
    }
    if(kind==='animation'&&Number.isFinite(node.length))item.length=node.length;
    const row={item,hash:''};rows.set(key,row);jobs.push({key,row,text:JSON.stringify([key,parent,value])});
    counts[kind]=(counts[kind]??0)+1;
  }
  const groupIds=new Set<string>();
  for(const g of groups){
    groupIds.add(g.uuid);
    add('group',g.uuid,g,[g,inline.get(g.uuid)],parents.get(g.uuid));
  }
  for(const [id,g] of inline)if(!groupIds.has(id))add('group',id,g,g,parents.get(id));
  for(const e of elements){
    if(inline.has(e.uuid)||groupIds.has(e.uuid))throw Error('Ambiguous element/group ID');
    add('element',e.uuid,e,e,parents.get(e.uuid));
  }
  // Older codecs may omit UUIDs for textures or clips. Their position is then the identity.
  for(const [kind,nodes] of [['texture',textures],['animation',animations]] as const){
    nodes.forEach((n:Obj,i:number)=>add(kind,n.uuid??'#'+i,n,n));
  }
  // Keep ordering and root metadata detectable without retaining their contents.
  add('project','root',settings,[settings,order,Array.from(parents),Array.from(rows.keys())]);
  // Freeze records synchronously above. Never compare half of one pose with half
  // of another while waiting for Web Crypto. Blocks include identities and order.
  const blocks:string[]=[];
  async function block(i:number){
    const batch=jobs.slice(i,i+32);
    const digest=batch.reduce((n,j)=>n+j.text.length,0)<=262144
      ?await fingerprint(batch.map(j=>j.text).join('\n')):'';
    blocks[i/32]=digest;
    if(digest&&digest===previous?.blocks[i/32]){
      for(const job of batch)rows.set(job.key,previous.rows.get(job.key)!);
    }else{
      await Promise.all(batch.map(async job=>{job.row.hash=await fingerprint(job.text);}));
    }
  }
  // Limit concurrency, keep the block order stable and drop processed text.
  for(let start=0;start<jobs.length;start+=128){
    const pending=[];
    for(let i=start;i<Math.min(start+128,jobs.length);i+=32)pending.push(block(i));
    await Promise.all(pending);
    for(let i=start;i<Math.min(start+128,jobs.length);i++)jobs[i].text='';
  }
  return {pixels,rows,counts,blocks};
}

export function contextTool(){
  const cache=revisions<Snapshot>();
  return zodTool('mc_context','Read a project summary; pass since=revision for added, changed and removed records only. Page with at=revision, original since and nextOffset. pixels=true includes embedded texture changes in hashes, never returns bitmaps.',schema,async raw=>{
    const {since,at,limit,offset,pixels}=raw as z.infer<typeof schema>;
    const store=cache((globalThis as any).Project);
    if(offset&&!at)throw Error('Use at for stable pagination');
    const prev=since?store.get(since):undefined;
    const mode=pixels??prev?.pixels??false;
    if(prev&&prev.pixels!==mode)throw Error('Pixel mode changed; start a fresh baseline');
    const current=at?store.get(at):await snapshot(compileProject(mode),mode,prev);
    if((prev||pixels!==undefined)&&current.pixels!==mode)throw Error('Cannot mix pixel modes');
    const page:Item[]=[];
    let total=0;
    function emit(item:Item,change?:string){
      if(total>=offset&&page.length<limit)page.push({...item,...(change?{change}:{})});
      total++;
    }
    for(const [key,row] of current.rows){
      const old=prev?.rows.get(key);
      if(!old||old.hash!==row.hash)emit(row.item,prev?(old?'changed':'added'):undefined);
    }
    if(prev)for(const [key,row] of prev.rows)if(!current.rows.has(key))emit(row.item,'removed');
    if(since)store.touch(since);
    if(at)store.touch(at);
    const revision=at??(since&&total===0?since:store.put(current));
    if(prev&&!total)return {revision,changes:0};
    return {revision,pixels:current.pixels,...(prev?{changes:total}:{counts:current.counts,total}),
      items:page,nextOffset:limit&&offset+limit<total?offset+limit:null};
  },{annotations:{readOnlyHint:true}});
}
