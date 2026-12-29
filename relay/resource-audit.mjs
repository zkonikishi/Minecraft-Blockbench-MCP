// No host paths or external lookups. A missing vanilla dependency is unknown,
// not proof of either a missing file or a complete client installation.
import {z} from 'zod/v4';

const roots=z.array(z.string().max(256)).max(4096).default([]);
const options=z.object({items:roots,sounds:roots});
const file=z.union([
  z.object({path:z.string(),json:z.record(z.string(),z.unknown())}).strict(),
  z.object({path:z.string(),base64:z.string().base64()}).strict()
]);
const schema=options.extend({files:z.array(file).max(4096)}).strict();
export function validatePack(input){
  try{
    const pack=schema.parse(input);
    return auditResourcePack(pack.files.map(f=>[f.path,'json' in f?
      Buffer.from(JSON.stringify(f.json)):Buffer.from(f.base64,'base64')]),pack);
  }catch{return {ok:false,runtimeVerified:false,issues:[{code:'PACK_INPUT'}]};}
}
export function safeName(path){
  return !!path&&path.length<=512&&!/[\\:\x00-\x1f]/.test(path)&&path.split('/').every(p=>p&&p!=='.'&&p!=='..');
}
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const format=v=>positive(v)||(Array.isArray(v)&&v.length===2&&positive(v[0])&&Number.isSafeInteger(v[1])&&v[1]>=0);
export function auditResourcePack(entries,params={}){
  const {items,sounds}=options.parse(params);
  const files=new Map(),seen=new Set(),models=new Map(),events=new Map(),issues=[],counts={};
  let errors=0,warnings=0,bytes=0,steps=0;
  function issue(code,path='',ref='',warning=false){
    counts[code]=(counts[code]??0)+1;
    if(warning)warnings++;else errors++;
    if(issues.length<32&&counts[code]<=6)issues.push({code,path,ref:typeof ref==='string'?ref.slice(0,256):'',warning});
  }
  const result=()=>({ok:!errors,errors,warnings,counts,issues,files:files.size,bytes,models:models.size,
    soundEvents:events.size,runtimeVerified:false,visualVerified:false});
  const consume=()=>{if(++steps>2000000)throw Error('WORK_LIMIT');};
  function id(ref,path){
    consume();
    if(typeof ref!=='string'||ref.length>256||!/^([a-z0-9_.-]+:)?[a-z0-9_.\/-]+$/.test(ref)||
        !safeName(ref.replace(':','/'))){issue('BAD_ID',path,ref);return;}
    return ref.includes(':')?ref:'minecraft:'+ref;
  }
  function asset(key,kind,suffix){
    const [ns,name]=key.split(':');return 'assets/'+ns+'/'+kind+'/'+name+suffix;
  }
  function missing(code,path,key){
    if(key.startsWith('minecraft:'))issue('VANILLA_EXTERNAL',path,key,true);
    else issue(code,path,key);
  }
  function requireFile(ref,path,kind,ext){
    const key=id(ref,path);
    if(key&&!files.has(asset(key,kind,ext)))missing('MISSING_'+kind.toUpperCase(),path,key);
  }
  function read(path,data){
    try{const v=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(data));if(obj(v))return v;}catch{}
    issue('BAD_JSON',path);return {};
  }
  function item(node,path,depth=0){
    consume();
    if(!obj(node)||depth>64||typeof node.type!=='string')return issue('BAD_ITEM',path);
    const walk=n=>item(n,path,depth+1);
    const many=(list,f)=>Array.isArray(list)&&list.length?list.forEach(f):issue('BAD_ITEM',path);
    switch(node.type.replace(/^minecraft:/,'')){
      case 'model':return requireFile(node.model,path,'models','.json');
      case 'special':return requireFile(node.base,path,'models','.json');
      case 'composite':return many(node.models,walk);
      case 'condition':walk(node.on_true);walk(node.on_false);return;
      case 'select':case 'range_dispatch':
        if(node.fallback!==undefined)walk(node.fallback);
        return many(node.cases??node.entries,n=>walk(n?.model));
      case 'empty':case 'bundle/selected_item':return;
      default:issue('UNKNOWN_ITEM_TYPE',path,node.type,true);
    }
  }
  for(const [path,data] of entries){
    if(!safeName(path)||!Buffer.isBuffer(data)){issue('BAD_PATH',String(path).slice(0,256));continue;}
    if(seen.has(path.toLowerCase())){issue('DUPLICATE_PATH',path);continue;}
    seen.add(path.toLowerCase());bytes+=data.length;
    if(bytes>268435456||seen.size>30000||data.length>16777216){issue('PACK_LIMIT');return result();}
    files.set(path,data);
  }
  const meta=files.get('pack.mcmeta'),pack=meta&&read('pack.mcmeta',meta).pack;
  const pair=f=>Array.isArray(f)?f:[f,0];
  const range=()=>{
    if(!format(pack.min_format)||!format(pack.max_format))return false;
    const [a,b]=pair(pack.min_format),[c,d]=pair(pack.max_format);
    return a<c||(a===c&&b<=d);
  };
  if(!obj(pack)||pack.description==null||('pack_format' in pack&&!positive(pack.pack_format))||
     (('min_format' in pack||'max_format' in pack)?!range():!positive(pack.pack_format)))
    issue('PACK_METADATA','pack.mcmeta');
  if(![...files.keys()].some(p=>p.startsWith('assets/')))issue('EMPTY_ASSETS');
  try{
    for(const [path,data] of files){
      const match=/^assets\/([^/]+)\/(.+)$/.exec(path);
      if(!match)continue;
      const [,ns,rel]=match;
      if(!/^[a-z0-9_.\/-]+$/.test(path))issue('RESOURCE_PATH',path);
      if(rel.endsWith('.ogg')&&(data.length<27||data.toString('ascii',0,4)!=='OggS'))issue('OGG_HEADER',path);
      if(rel.endsWith('.png')){
        if(data.length<33||data.toString('hex',0,8)!=='89504e470d0a1a0a'||data.toString('ascii',12,16)!=='IHDR'||
           !data.readUInt32BE(16)||!data.readUInt32BE(20))issue('PNG_HEADER',path);
      }
      if(!/\.(json|mcmeta)$/.test(rel))continue;
      const v=read(path,data);
      if(rel.endsWith('.png.mcmeta')){
        const png=files.get(path.slice(0,-7)),a=v.animation;
        if(!png||png.length<33){issue('ORPHAN_METADATA',path);continue;}
        if(a===undefined)continue;
        if(!obj(a)){issue('BAD_ANIMATION',path);continue;}
        const w=png.readUInt32BE(16),h=png.readUInt32BE(20);
        const x=a.width??(a.height===undefined?Math.min(w,h):w),y=a.height??(a.width===undefined?Math.min(w,h):h);
        const n=(w/x)*(h/y);
        if(!positive(x)||!positive(y)||w%x||h%y||!positive(a.frametime??1)||
          (a.frames!==undefined&&(!Array.isArray(a.frames)||a.frames.some(f=>{
            const i=obj(f)?f.index:f;
            return !Number.isInteger(i)||i<0||i>=n||(obj(f)&&!positive(f.time??1));
          }))))issue('BAD_ANIMATION',path);
      }
      if(rel.startsWith('items/')&&rel.endsWith('.json'))item(v.model,path);
      if(rel.startsWith('models/')&&rel.endsWith('.json'))models.set(ns+':'+rel.slice(7,-5),{path,v});
      if(rel==='sounds.json')for(const [name,event] of Object.entries(v)){
        const key=id(ns+':'+name,path);
        if(key)events.set(key,{path,event});
      }
    }
    const parents=new Set();
    for(const {path,v} of models.values())if(v.parent!==undefined){
      const parent=id(v.parent,path);if(parent)parents.add(parent);
    }
    for(const [key,{path,v}] of models){
      const chain=new Set(),textures=new Map();
      let node=key,elements,external=false;
      while(node){
        consume();
        if(chain.has(node)||chain.size>=128){issue('MODEL_CYCLE_OR_DEPTH',path,node);break;}
        chain.add(node);
        const base=models.get(node);
        if(!base){external=node.startsWith('minecraft:');missing('MISSING_PARENT',path,node);break;}
        if(elements===undefined)elements=base.v.elements;
        if(base.v.textures!==undefined&&!obj(base.v.textures))issue('BAD_TEXTURE_MAP',path);
        for(const [k,r] of Object.entries(base.v.textures??{})){consume();if(!textures.has(k))textures.set(k,r);}
        node=base.v.parent===undefined?null:id(base.v.parent,path);
      }
      function texture(ref){
        const visited=new Set();
        while(typeof ref==='string'&&ref.startsWith('#')){
          consume();
          if(visited.has(ref))return issue('TEXTURE_CYCLE',path,ref);
          visited.add(ref);
          if(!textures.has(ref.slice(1)))return issue('MISSING_ALIAS',path,ref,parents.has(key));
          ref=textures.get(ref.slice(1));
        }
        requireFile(ref,path,'textures','.png');
      }
      for(const ref of textures.values())texture(ref);
      // Do not promote a missing local alias to a vanilla warning just because a parent is external.
      if(v.parent&&external&&textures.size===0&&!elements)issue('UNRESOLVED_BASE',path,v.parent,true);
      if(elements!==undefined&&!Array.isArray(elements))issue('BAD_ELEMENTS',path);
      if(Array.isArray(elements))for(const e of elements){
        if(!obj(e?.faces)){issue('BAD_FACES',path);continue;}
        for(const face of Object.values(e.faces))texture(face?.texture);
      }
      if(v.overrides!==undefined){
        if(Array.isArray(v.overrides))for(const o of v.overrides)requireFile(o?.model,path,'models','.json');
        else issue('BAD_OVERRIDES',path);
      }
    }
    const done=new Set(),active=new Set();
    function visit(key,path){
      consume();
      if(done.has(key))return;
      if(active.has(key)||active.size>=128)return issue('SOUND_CYCLE_OR_DEPTH',path,key);
      const next=events.get(key);
      if(!next)return missing('MISSING_EVENT',path,key);
      active.add(key);
      if(!Array.isArray(next.event?.sounds))issue('BAD_SOUNDS',next.path,key);
      else for(const sound of next.event.sounds){
        const name=obj(sound)?sound.name:sound;
        if(sound?.type==='event'){
          const child=id(name,next.path);if(child)visit(child,next.path);
        }else requireFile(name,next.path,'sounds','.ogg');
      }
      active.delete(key);done.add(key);
    }
    for(const [key,e] of events)visit(key,e.path);
    for(const ref of items){
      const key=id(ref,'items');
      if(key&&!files.has(asset(key,'items','.json')))issue('MISSING_ITEM','items',key);
    }
    for(const ref of sounds){
      const key=id(ref,'sounds');
      if(key&&!events.has(key))issue('MISSING_EVENT','sounds',key);
    }
  }catch(e){if(e.message!=='WORK_LIMIT')throw e;issue('PACK_LIMIT');}
  return result();
}
