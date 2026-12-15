import {particleCalls} from './particles.mjs';

// Read a bounded arithmetic subset; never run a script or dispatch a model function.
const number=/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;
const variable=/^(?:v|variable|q|query|t|temp|ysm|ctrl)\.[a-z_]\w*(?:\.[a-z_]\w*)*/i;
const assignment=/^\s*((?:variable|v|temp|t)\.[a-z_][\w.]*)\s*=(?!=)\s*([^;]+)$/i;
const pivot=/^ysm\.bone_pivot_abs\(\s*(['"])([^'"\\]{1,128})\1\s*\)\.([xyz])/i;
const key=s=>s.toLowerCase().replace(/^variable\./,'v.').replace(/^query\./,'q.').replace(/^temp\./,'t.');
const lexical=/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g;
const clean=s=>s.replace(lexical,m=>m.startsWith('/')?' ':'#');
const bounded=n=>Number.isFinite(n)&&Math.abs(n)<=1e9;

// A preview can use literal assignments without treating a write as a
// rotation. Accept a whole list or none of it. No variable lookups here.
export function literalWrites(text){
 if(typeof text!=='string'||text.length>4096)return null;
 const parts=text.trim().replace(/;$/,'').split(';');
 if(parts.length>32)return null;
 const result=new Map();
 for(const part of parts){
  const match=assignment.exec(part);
  if(!match)return null;
  const id=key(match[1]),rhs=match[2].trim();
  if(!/^v\.[a-z_][\w.]{0,95}$/.test(id)||result.has(id)||
     !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(rhs)||Math.abs(Number(rhs))>1e6)return null;
  result.set(id,Number(rhs));
 }
 return result;
}

// Do not carry state from other clips, earlier runs, or a later write.
// A nonliteral or conflicting assignment invalidates that variable.
export function initialInputs(clip,forms){
 const values=new Map(forms),local=new Map();
 let budget=65536;
 function inspect(text,time){
  if(typeof text!=='string'||!text.includes('='))return;
  budget-=text.length;
  if(budget<0)return;
  const writes=time===0?literalWrites(text):null;
  for(const hit of text.matchAll(/\b((?:variable|v)\.[a-z_][\w.]*)\s*[-+*/]?=(?!=)/gi)){
   const name=key(hit[1]),n=writes?.get(name);
   values.delete(name);
   local.set(name,n!==undefined&&(!local.has(name)||local.get(name)===n)?n:null);
  }
 }
 for(const [id,track] of Object.entries(clip.animators)){
  for(const k of track.keyframes)for(const p of k.data_points){
   if(id==='effects'){if(k.channel==='timeline')inspect(p.script,k.time);}
   else {inspect(p.x,k.time);inspect(p.y,k.time);inspect(p.z,k.time);}
   if(budget<0)return new Map();
  }
 }
 for(const [name,n] of local)if(n!==null)values.set(name,n);
 return values.size<=96?values:new Map();
}

// A constant from another keyframe is only an optional preview assumption.
// Reject inconsistent or non-numeric definitions; never share across models.
export function previewDefaults(scripts){
 const seen=new Map();
 for(const script of scripts){
  if(typeof script!=='string')continue;
  const src=clean(script);
  for(const hit of src.matchAll(/\b((?:variable|v)\.[a-z_][\w.]*)\s*=(?!=)\s*([^;]*)/gi)){
   const id=key(hit[1]),value=hit[2].trim(),n=Number(value);
   if(!seen.has(id)&&seen.size>=1024)continue;
   const direct=!hit.index||/(?:^|;)\s*$/.test(src.slice(Math.max(0,hit.index-128),hit.index));
   const ok=direct&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)&&bounded(n);
   seen.set(id,ok&&(!seen.has(id)||seen.get(id)===n)?n:null);
  }
 }
 return new Map([...seen].filter(([,v])=>v!==null));
}

// Only scalar operations are supported. No property access, callback lookup or eval.
const priority={'||':1,'&&':2,'==':3,'!=':3,'<':4,'<=':4,'>':4,'>=':4,'+':5,'-':5,'*':6,'/':6};
function binary(op,a,b){
 switch(op){
  case '+':return a+b;
  case '-':return a-b;
  case '*':return a*b;
  case '/':return a/b;
  case '==':return +(a===b);
  case '!=':return +(a!==b);
  case '<':return +(a<b);
  case '<=':return +(a<=b);
  case '>':return +(a>b);
  case '>=':return +(a>=b);
  case '&&':return +!!(a&&b);
  case '||':return +!!(a||b);
 }
 throw Error();
}
export function scalar(text,variables){
 if(typeof text==='number')return bounded(text)?text:null;
 if(typeof text!=='string'||text.length>2048)return null;
 try{
  const p=parse(text.trim().replace(/;$/,""),new Map(),{variables});
  const value=p.read().value;
  return p.left()?null:value;
 }catch{return null;}
}

export function physicsValue(text,variables,filter,rotation,diagnostic){
 if(typeof text==='number')return bounded(text)?text:null;
 if(typeof text!=='string'||text.length>2048)return null;
 try{
  const p=parse(text.trim().replace(/;$/,""),new Map(),{variables,filter,rotation,diagnostic}),n=p.read().value;
  return p.left()?null:n;
 }catch{return null;}
}

function parse(source,local,context){
 let rest=source.trimStart(),budget=96,estimate=false,bone=false;
 function advance(len){rest=rest.slice(len).trimStart();}
 let muted=false;
 function skip(fn){
  const save=muted;muted=true;
  try{return fn();}finally{muted=save;}
 }
 function expr(min=0){
  if(--budget<0)throw Error();
  const op=rest[0];
  let n,m;
  if(op==='-'||op==='+'||op==='!'){advance(1);const v=expr(7);n=op==='!'?+!v:op==='-'?-v:v;}
  else if(context.filter&&(m=/^ysm\.(first|second)_order\(\s*(['"])([^'"\\]{1,128})\2\s*,/i.exec(rest))){
   advance(m[0].length);
   const values=[expr()],order=m[1].toLowerCase()==='first'?1:2;
   for(let i=0;i<(order===1?1:3);i++){
    if(rest[0]!==',')throw Error();
    advance(1);values.push(expr());
   }
   if(rest[0]!==')')throw Error();advance(1);
   n=muted?0:context.filter(order,m[3],values,budget);
  }
  else if((m=/^ysm\.bone_rot\(\s*(['"])([^'"\\]{1,128})\1\s*\)\.([xyz])/i.exec(rest))){
   advance(m[0].length);
   n=muted?0:context.rotation?.(m[2],m[3].toLowerCase());
  }
  else if((m=/^math\.(clamp|min|max|exp|ln|lerp)\s*\(/i.exec(rest))){
   advance(m[0].length);const fn=m[1].toLowerCase(),a=expr();
   if(fn==='exp'||fn==='ln')n=fn==='ln'?Math.log(a):Math.exp(a);
   else{
    if(rest[0]!==',')throw Error();advance(1);const b=expr();
    if(fn==='clamp'||fn==='lerp'){
     if(rest[0]!==',')throw Error();advance(1);const c=expr();
     if(fn==='lerp')n=a+(b-a)*c;else{if(!muted&&c<b)throw Error();n=Math.max(b,Math.min(c,a));}
    }else n=fn==='min'?Math.min(a,b):Math.max(a,b);
   }
   if(rest[0]!==')')throw Error();advance(1);
  }
  else if((m=/^math\.(sin|cos|abs|mod)\s*\(/i.exec(rest))){
   advance(m[0].length);
   const fn=m[1].toLowerCase(),a=expr();
   if(fn==='mod'){if(rest[0]!==',')throw Error();advance(1);n=a%expr();}
   else n=fn==='abs'?Math.abs(a):fn==='sin'?Math.sin(a*Math.PI/180):Math.cos(a*Math.PI/180);
   if(rest[0]!==')')throw Error();advance(1);
  }
  else if(op==='('){advance(1);n=expr();if(rest[0]!==')')throw Error();advance(1);}
  else if((m=number.exec(rest))){advance(m[0].length);n=Number(m[0]);}
  else if((m=variable.exec(rest))&&!/^ysm\.bone_pivot_abs$/i.test(m[0])){
   const id=key(m[0]);advance(m[0].length);
   if(local.has(id)){
    const v=local.get(id);if(!v)throw Error();
    n=v.value;estimate||=v.estimate;bone||=v.bone;
   }else{
    n=muted?0:context.variables?.get(id);estimate=true;
    if(n===undefined&&context.diagnostic)context.diagnostic('missing_input',id);
   }
  }else if((m=pivot.exec(rest))){
   const xyz=context.pivots?.get(m[2]);
   n=xyz?.['xyz'.indexOf(m[3].toLowerCase())];advance(m[0].length);
   estimate=bone=true;
  }else throw Error();
  if(muted)n=0;
  if(!bounded(n))throw Error();
  for(;;){
   const operator=/^(?:&&|\|\||==|!=|>=|<=|[<>+*/-])/.exec(rest)?.[0];
   if(!operator||priority[operator]<=min)break;
   advance(operator.length);
   const ignore=operator==='&&'&&!n||operator==='||'&&!!n;
   const rhs=ignore?skip(()=>expr(priority[operator])):expr(priority[operator]);
   n=muted?0:binary(operator,n,rhs);
   if(!bounded(n))throw Error();
  }
  if(!min&&rest[0]==='?'){
   advance(1);const yes=n?expr():skip(()=>expr());
   let no=0;
   if(rest[0]===':'){advance(1);no=n?skip(()=>expr()):expr();}
   return n?yes:no;
  }
  return n;
 }
 return {read:()=>({value:expr(),estimate,bone}),left:()=>rest,comma(){
  if(rest[0]!==',')throw Error();advance(1);
 }};
}

export function resolveParticles(script,context={},limit=Infinity){
 const calls=particleCalls(script,limit);
 if(!calls.length)return [];
 const local=new Map();
 let start=0;
 for(const call of calls){
  const prefix=clean(script.slice(start,call.offset));
  start=call.offset;
  const parts=prefix.split(';');
  call.conditional=!!parts.pop().trim();
  for(const statement of parts){
   const m=assignment.exec(statement);
   if(!m){
    // Invalidate possibly overwritten variables rather than reuse stale values.
    for(const hit of statement.matchAll(/\b((?:v|variable|t|temp)\.[\w.]+)\s*[-+*/]?=(?!=)/gi))local.set(key(hit[1]),null);
    continue;
   }
   const id=key(m[1]);let result=null;
   if(statement.length<=1024){
    try{
     const parser=parse(m[2],local,context),v=parser.read();
     if(!parser.left())result=v;
    }catch{/* missing or unsupported input */}
   }
   local.set(id,result);
  }
  if(call.position&&!call.position.every(bounded))call.position=null;
  if(call.position)call.kind='literal';
  if(!call.effect)continue;
  const args=script.slice(call.offset,call.offset+2048).replace(/^ysm\s*\.\s*(?:abs_)?particle\s*\(\s*(['"])[^'"]*\1\s*/i,'');
  const parser=parse(args,local,context);
  try{
   const xyz=[];
   for(let i=0;i<3;i++){parser.comma();xyz.push(parser.read());}
   if(!/^[,)]/.test(parser.left()))continue;
   call.kind??=xyz.some(p=>p.bone)?'pivot':xyz.some(p=>p.estimate)?'context':'computed';
   call.position=xyz.map(p=>p.value);
   // A missing motion parameter must not discard a valid emitter position.
   const fields=[];
   for(let i=0;i<6;i++){parser.comma();fields.push(parser.read());}
   const values=fields.map(p=>p.value);
   if(parser.left()[0]===')'&&values[3]>=0&&Number.isInteger(values[4])&&values[4]>=0&&values[5]>=0){
    call.motion=values;
    call.motionEstimated=fields.some(p=>p.bone||p.estimate);
   }
  }catch{/* unresolved; no zero substitution */}
 }
 return calls;
}

export function restPivots(outliner){
 const points=new Map(),stack=[...outliner];
 while(stack.length){
  const node=stack.pop();if(!node||typeof node!=='object')continue;
  if(node.origin?.length===3){
   const [x,y,z]=node.origin;
   points.set(node.name,points.has(node.name)?null:[-x,y,z]);
  }
  for(const child of node.children??[])stack.push(child);
 }
 return points;
}
