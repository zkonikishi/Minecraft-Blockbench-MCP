// Editing windows never replace the archival project. Whole animations only:
// splitting a clip across time would change handles, events and interpolation.
const FAST=30000, NORMAL=140000, MAX_PAGES=16;
const quick=['walk','idle','run','jump','sprint','swim','sneak','fly','climb','fall'];
const priority=name=>quick.indexOf(String(name).toLowerCase().split(/[.:/]/).at(-1));
const weight=a=>Object.values(a.animators??{}).reduce((n,t)=>n+(t.keyframes?.length??0),0);
const empty=()=>({keys:0,rows:[]});
function push(page,row){
 page.keys+=row.keys;
 page.rows.push(row);
}

export function planEdit(model,bytes=0){
 const clips=(model.animations??[]).map((a,index)=>({index,uuid:a.uuid,name:a.name,keys:weight(a)}));
 const keys=clips.reduce((n,c)=>n+c.keys,0);
 if(!clips.length||keys<=200000&&bytes<=128*1024*1024)return null;
 const start=empty(),selected=new Set();
 const candidates=clips.filter(c=>priority(c.name)>=0).sort((a,b)=>priority(a.name)-priority(b.name)||a.index-b.index);
 for(const c of candidates){
  if(start.keys+c.keys>FAST||start.rows.length>=32)continue;
  push(start,c);selected.add(c.index);
 }
 if(!selected.size){
  const small=clips.find(c=>c.keys<=FAST);
  if(small){push(start,small);selected.add(small.index);}
 }
 // First fit by weight; preserve the original order within each volume. The
 // archive index keeps exact original positions even for duplicate clip names.
 const other=[];
 for(const c of clips.filter(c=>!selected.has(c.index)).sort((a,b)=>b.keys-a.keys||a.index-b.index)){
  let page=other.find(p=>p.keys+c.keys<=NORMAL&&p.rows.length<128);
  if(!page){
   if(other.length+1>=MAX_PAGES)continue;
   page=empty();other.push(page);
  }
  push(page,c);
 }
 const pages=[start,...other];
 for(const p of pages)p.rows.sort((a,b)=>a.index-b.index);
 return {keys,clips,pages};
}

export function editCopy(model,rows,full,first=false){
 const {ysm_archive,animation_controllers,animations,...base}=model;
 return {...base,animations:rows.map(r=>animations[r.index]),
  ...(first&&ysm_archive?{ysm_archive}:{}),
  ysm_edit_volume:{version:1,full,controllersOnlyInFull:animation_controllers?.length??0,indices:rows.map(c=>c.index)}};
}

export async function writeEditVolumes(model,full,order,bytes,save,budget){
 const plan=planEdit(model,bytes);
 if(!plan)return null;
 const main=full==='OPEN.bbmodel',base=main?'edits/':'edits/model-'+order+'/';
 const volumes=[],clips=plan.clips.map(c=>({...c,file:null}));
 // Bound duplication of model/texture data, including unusual huge rigs. A
 // skipped page is indexed explicitly; --edit can extract any whole clip.
 const baseBytes=budget.measure(editCopy(model,[],full));
 let reserved=false;
 for(const [i,p] of plan.pages.entries()){
  const file=i===0&&main?'EDIT.bbmodel':base+'part-'+String(i+1).padStart(2,'0')+'.bbmodel';
  // Reserve the entire original project once, then each additional rig copy.
  const cost=(reserved?baseBytes:bytes)+8192;
  if(cost>budget.remaining)break;
  budget.remaining-=cost;reserved=true;
  await save(file,editCopy(model,p.rows,full,i===0&&main));
  volumes.push({file,clips:p.rows.length,keys:p.keys,oversize:p.keys>NORMAL});
  for(const row of p.rows)clips[row.index].file=file;
 }
 return {full,open:volumes[0]?.file??full,keys:plan.keys,controllers:model.animation_controllers?.length??0,
  volumes,clips,deferred:clips.filter(c=>!c.file).length};
}

export function verifyEditIndex(index,hashes){
 if(index?.schema!==1||!Array.isArray(index.models)||!index.models.length)throw Error('Invalid edit index');
 const all=new Set(),projects=new Set();
 for(const {full,open,clips,keys,volumes,deferred} of index.models){
  if(!hashes.has(full)||projects.has(full)||!Array.isArray(clips)||!Array.isArray(volumes)||
   open!==(volumes[0]?.file??full))throw Error('Invalid edit project');
  projects.add(full);
  const totals=new Map();
  for(const page of volumes){
   if(!hashes.has(page.file)||all.has(page.file)||!/^((edits\/(model-\d+\/)?part-\d+)|EDIT)\.bbmodel$/.test(page.file))
    throw Error('Missing or repeated edit volume');
   all.add(page.file);totals.set(page.file,{clips:0,keys:0});
  }
  let n=0,missing=0;
  for(const [i,c] of clips.entries()){
   if(c.index!==i||!Number.isSafeInteger(c.keys)||c.keys<0)throw Error('Invalid clip index');
   n+=c.keys;
   if(c.file===null){missing++;continue;}
   const page=totals.get(c.file);
   if(!page)throw Error('Clip volume missing');
   page.clips++;page.keys+=c.keys;
  }
  if(n!==keys||missing!==deferred||volumes.some(v=>v.keys!==totals.get(v.file).keys||v.clips!==totals.get(v.file).clips))
    throw Error('Edit counts mismatch');
 }
 return index.models.find(m=>m.full==='OPEN.bbmodel')?.open??'OPEN.bbmodel';
}
