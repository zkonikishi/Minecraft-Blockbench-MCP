// Timing in an isolated native editor: warm-up, five previews, commit, readback.
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {sheet} from './editor-dev9.mjs';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');

export function shutters(source){
  let serial=0;
  const id=()=> '71230100-fe21-4cba-9ab1-'+(++serial).toString(16).padStart(12,'0');
  const clip={uuid:id(),name:'latch',loop:'once',length:1,snapping:20,animators:{}};
  const name='eight_gates',m={name,model_identifier:name,meta:{format_version:'5.0',model_format:'free',box_uv:false},
    resolution:{width:64,height:64},groups:[],elements:[],outliner:[],textures:[{name:'enamel',id:'0',uuid:id(),source,internal:true,width:64,height:64,uv_width:64,uv_height:64}],animations:[clip]};
  function bone(name,origin,channel,axis,values){
    const g={name,uuid:id(),origin,children:[]},node={uuid:g.uuid,children:[]};
    m.groups.push(g);m.outliner.push(node);
    if(values)clip.animators[g.uuid]={name,type:'bone',keyframes:values.map((v,i)=>({uuid:id(),time:i/(values.length-1),channel,interpolation:'linear',
      data_points:[{x:'0',y:'0',z:'0',[axis]:String(v)}]}))};
    return function(from,size,tile){
      const uuid=id();node.children.push(uuid);
      m.elements.push({type:'cube',name:name+'_'+node.children.length,from,to:from.map((x,i)=>x+size[i]),origin,uuid,box_uv:false,autouv:0,
        faces:Object.fromEntries(['north','east','south','west','up','down'].map(side=>[side,{texture:0,uv:[8*tile,0,8*tile+8,8]}]))});
    };
  }
  const repairs=[];
  for(let i=0;i<8;i++){
    const x=(i%4)*12-18,y=Math.floor(i/4)*23+2;
    const a=bone('slide_'+i,[x+1.4,y,0],'position','x',[0,-.6,-1.1-i/20,-.9,0]);
    const b=bone('stop_'+i,[x,y,0]);
    for(let j=0;j<16;j++){
      a([x+1.4,y+j,-1],[1.8,.75,2],j%2?2:3);
      b([x-2,y+j,-1],[3,.75,2],j%2?1:0);
    }
    for(let r=0;r<8;r++){
      const sign=r%2?1:-1,yo=y+Math.floor(r/2)*4;
      const c=bone('fin_'+i+'_'+r,[x+sign*3,yo+2,0],'rotation','y',[0,sign*9,sign*(18+i),sign*8,0]);
      for(let k=0;k<12;k++)c([x+sign*(3.5+(k%3)*.6)-.25,yo+Math.floor(k/3),-.55],[.5,.81,1.1],[3,4,7,1,2,6][k%6]);
    }
    repairs.push({animation:clip.name,moving:'slide_'+i,against:['stop_'+i],axis:'x',fps:20,max_shift:3});
  }
  return {model:m,repairs};
}

export async function exerciseComplex({evaluate,record,byId,out}){
  const input=shutters(await evaluate('('+sheet.toString()+')()'));
  const {model,repairs}=input;
  writeFileSync(join(out,'gates.bbmodel'),JSON.stringify(model));
  const call=async args=>(await record('mc_model_optimize',{action:'repair',args,detail:'full'})).data;
  const settle=()=>evaluate(`(async()=>{Modes.options.edit.select();await new Promise(r=>setTimeout(r,350));return {id:Project.uuid,bones:Group.all.length,cubes:Cube.all.length,texture:Texture.all[0].error}})()`);
  const t0=performance.now();
  await byId('mc_import_bbmodel',{model,name:model.name},{detail:'full'});
  const importMs=performance.now()-t0;
  const before=await settle();
  assert.equal(before.cubes,model.elements.length);assert.equal(before.bones,model.groups.length);
  const timings=[];let plan;
  for(let i=0;i<6;i++){
    const t=performance.now();
    plan=await call({refine:{repairs}});
    timings.push(+(performance.now()-t).toFixed(2));
    assert(plan.ticket,JSON.stringify(plan).slice(0,640));
    await new Promise(r=>setTimeout(r,200));
  }
  const t1=performance.now(),result=await call({commit:true,ticket:plan.ticket});
  const commitMs=performance.now()-t1;
  assert(result.editorVerified);assert.equal(result.repairs.length,repairs.length);
  assert(result.repairs.every(r=>r.collidingSamples>0&&!r.blocked));
  assert.equal(result.verifiedRepairs.length,repairs.length);
  assert(result.verifiedRepairs.every(r=>r.samples>=41&&!r.collidingSamples));
  const after=await settle();
  assert.notEqual(before.id,after.id);assert.equal(before.cubes,after.cubes);assert.equal(after.bones,before.bones);
  const keys=await evaluate(`Group.all.filter(g=>g.name.startsWith('slide_')).map(g=>[g.name,Animation.all[0].animators[g.uuid].keyframes.map(k=>[k.time,...['x','y','z'].map(a=>Number(k.data_points[0][a]))]).sort((a,b)=>a[0]-b[0])])`);
  assert.equal(keys.length,8);assert(keys.every(([,rows])=>rows.length>=5&&rows.flat().every(Number.isFinite)));
  writeFileSync(join(out,'complex-repair.json'),JSON.stringify({keys,repairs:result.repairs,verified:result.verifiedRepairs},null,2));
  return {fixture:sha(input),cubes:after.cubes,bones:after.bones,pairs:repairs.length,importMs,commitMs,
    warmupMs:timings[0],previewMs:timings.slice(1),medianMs:timings.slice(1).sort((a,b)=>a-b)[2],
    repaired:sha(keys),hits:result.repairs.map(r=>r.collidingSamples),remaining:result.verifiedRepairs.map(r=>r.collidingSamples),
    sampling:result.sampling,verification:result.verification};
}
