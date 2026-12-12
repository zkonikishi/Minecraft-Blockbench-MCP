// The same player can have an arm animation file with tracks for both rigs.
// Plan this before conversion to make the result independent of asset order.
// Do not infer roles from filenames, or resolve by aliases or case folding.
export function planPlayerSplit(jsons){
 const configs=jsons.filter(f=>/(^|\/)ysm\.json$/i.test(f.path));
 const player=configs.length===1?configs[0].json?.files?.player:null;
 const main=player?.model?.main,arm=player?.model?.arm,file=player?.animation?.arm;
 if(!main||!arm||main===arm||typeof file!=='string')return null;
 const index=new Map();
 for(const f of jsons)index.set(f.path,index.has(f.path)?null:f.json);
 const rig=path=>{
  const g=index.get(path)?.['minecraft:geometry'];
  if(!Array.isArray(g)||g.length!==1||!Array.isArray(g[0].bones))return null;
  return new Set(g[0].bones.map(b=>b.name));
 };
 const body=rig(main),hands=rig(arm),src=index.get(file)?.animations;
 if(!body||!hands||!src)return null;
 const reserved=new Set();
 for(const [role,path] of Object.entries(player.animation)){
  if(role==='arm')continue;
  if(path===file||!index.get(path))return null;
  for(const name of Object.keys(index.get(path).animations??{}))reserved.add(name);
 }
 const clips=new Map();
 for(const [name,a] of Object.entries(src)){
  if(reserved.has(name))continue;
  const bones=new Map();
  for(const [bone,track] of Object.entries(a?.bones??{})){
   if(!hands.has(bone)&&body.has(bone)&&track&&['position','rotation','scale'].some(c=>track[c]!=null&&(typeof track[c]!=='object'||Object.keys(track[c]).length>0)))
    bones.set(bone,track);
  }
  if(bones.size)clips.set(name,bones);
 }
 return {main,arm,file,clips};
}
