import {isDeepStrictEqual} from 'node:util';
import {compileMotion,verifyMotion} from './motion-reference.mjs';

// Protocol evidence only. All observers must use a common host clock.
// Bind by bone name within each independently tracked display group, never by cross-client entity ID.
const check=(b,s)=>{if(!b)throw Error('SYNC_'+s)};
const vec=(v,n=3)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
function close(a,b,eps){
  return vec(a)&&vec(b)&&a.every((x,i)=>Math.abs(x-b[i])<=eps);
}
function summary(deltas){
  const d=deltas.slice().sort((a,b)=>a-b);
  return {samples:d.length,p50Ms:d[Math.ceil(.50*d.length)-1],p95Ms:d[Math.ceil(.95*d.length)-1],maxMs:d.at(-1)};
}
// Optional bundle: multiple independent windows, same actors, model and recipe.
// Keep the connection-local part assignment stable across the whole take.
export function compareViews(input,reference){
  check(input?.reference===undefined&&(!Array.isArray(input?.rounds)||input.rounds.every(r=>r?.reference===undefined)),'SOURCE_EXTERNAL');
  if(input?.requireMotion!==undefined)check(typeof input.requireMotion==='boolean','SOURCE_REQUIRED');
  if(input?.requireMotion||reference!==undefined)check(reference!=null,'SOURCE_REQUIRED');
  const plan=reference===undefined?null:compileMotion(reference);
  const result=comparePeers(input);
  const rounds=input.rounds??[input],windows=rounds.length*result.observers;
  const pairs=windows*(result.observers-1)/2;
  const motion=plan?verifyMotion(plan,{dynamic:input.dynamic,triggerTick:input.triggerTick,rounds}):null;
  return {...result,scope:motion?'reference-and-peers':'peers-only',windows,pairChecks:pairs,
    motionVerified:!!motion,...(motion?{motion}:{})};
}
function comparePeers(input){
  if(input?.rounds===undefined)return single(input);
  const {rounds,timeline,dynamic,triggerTick}=input;
  check(!input.views&&Array.isArray(rounds)&&rounds.length>=2&&rounds.length<=8,'ROUNDS');
  let previous=-Infinity,identity;
  const results=rounds.map(({views,windowStart,windowEnd,timeline:localTimeline,dynamic:localDynamic,triggerTick:localTick},index)=>{
    // Some callers include a copy of the plan per window. It cannot override
    // the shared inputs, or silently diverge from them.
    check((localTick===undefined||localTick===triggerTick)&&
      (localTimeline===undefined||isDeepStrictEqual(localTimeline,timeline))&&
      (localDynamic===undefined||isDeepStrictEqual(localDynamic,dynamic)),'PLAN_DRIFT');
    check(windowStart>=previous,'OVERLAP');
    previous=windowEnd;
    let report;
    try{report=single({views,windowStart,windowEnd,timeline,dynamic,triggerTick})}
    catch(e){if(e.sync)e.sync.round=index+1;throw e}
    const binding=new Map(views.map(v=>[v.slot,new Map(v.parts.map(p=>[p.bone,p]))]));
    if(identity){
      check(identity.size===binding.size,'REBIND');
      for(const [slot,parts] of identity){
        const now=binding.get(slot);
        check(now?.size===parts.size,'REBIND');
        for(const [bone,p] of parts){
          const part=now.get(bone);
          check(part?.id===p.id&&close(part.offset,p.offset,.001),'REBIND');
        }
      }
    }else identity=binding;
    return report;
  });
  return {ok:true,observers:identity.size,rounds:results.length,results,
    worstPairP95Ms:Math.max(...results.map(r=>r.worstPair.p95Ms)),
    maxMs:Math.max(...results.map(r=>r.skew.maxMs)),runtimeVerified:false,visualVerified:false};
}
function single({views,timeline,dynamic,triggerTick,windowStart,windowEnd}){
  const validId=s=>typeof s==='string'&&s.length>0&&s.length<=128;
  check(Array.isArray(views)&&views.length>=2&&views.length<=4&&new Set(views.map(v=>v.slot)).size===views.length,'VIEWERS');
  check(Number.isSafeInteger(windowStart)&&Number.isSafeInteger(windowEnd)&&windowEnd>windowStart&&windowEnd-windowStart<=60000,'CLOCK');
  check(Number.isInteger(triggerTick)&&triggerTick>=0&&Array.isArray(timeline)&&timeline.length>0&&timeline.length<=512,'TIMELINE');
  check(Array.isArray(dynamic)&&dynamic.length>0&&dynamic.length<=128&&dynamic.every(validId)&&new Set(dynamic).size===dynamic.length,'PARTS');
  const expected=[],ticks=new Set();
  for(const row of timeline){
    check(Number.isSafeInteger(row.tick)&&row.tick>=triggerTick&&!ticks.has(row.tick)&&Array.isArray(row.points)&&row.points.length>0&&row.points.length<=48,'TICK');
    ticks.add(row.tick);
    for(const p of row.points){
      check(validId(p.particle)&&vec([p.x,p.y,p.z])&&[p.x,p.y,p.z].every(x=>Math.abs(x)<=64)&&expected.length<512,'POINT');
      expected.push({name:p.particle,xyz:[p.x,p.y,p.z],ms:50*(row.tick-triggerTick)});
    }
  }
  expected.sort((a,b)=>a.ms-b.ms);
  // Group identical emitter positions in clock order. Consume repeated
  // points once each, without doing a splice + linear search per packet.
  const byPosition=new Map(),grid=new Map();
  const cell=(name,x,y,z)=>JSON.stringify([name,x,y,z]);
  expected.forEach((v,i)=>{
    const key=cell(v.name,...v.xyz);
    let group=byPosition.get(key);
    if(!group){
      group={xyz:v.xyz,rows:[]};
      byPosition.set(key,group);
      const bucket=cell(v.name,...v.xyz.map(x=>Math.round(x*1000)));
      if(!grid.has(bucket))grid.set(bucket,[]);
      grid.get(bucket).push(group);
    }
    group.rows.push({i,ms:v.ms});
  });
  const candidates=x=>{
    const n=Math.round(x*1000);
    const diff=x*1000-n;
    return Math.abs(diff)<.389?[n]:[n,n+Math.sign(diff)];
  };
  let maxTickErrorMs=0;
  const data=views.map(({slot,parts,events})=>{
    check(validId(slot)&&Array.isArray(parts)&&parts.length>0&&parts.length<=128,'BINDINGS');
    const ids=new Map(parts.map(p=>[p.bone,p.id]));
    check(ids.size===parts.length&&new Set(ids.values()).size===parts.length&&parts.every(p=>validId(p.bone)&&Number.isSafeInteger(p.id)&&vec(p.offset)),'AMBIGUOUS');
    check(dynamic.every(n=>ids.has(n)),'MISSING_PART');
    check(Array.isArray(events)&&events.length<=20000&&events.every(e=>Number.isSafeInteger(e.ts)&&e.ts>=windowStart&&e.ts<windowEnd),'EVENT_CLOCK');
    if(events.some(e=>e.seq!==undefined))check(events.every((e,i)=>Number.isSafeInteger(e.seq)&&e.seq>0&&(!i||e.seq===events[i-1].seq+1)),'SEQUENCE');
    const sounds=events.filter(e=>e.kind==='sound'),particles=events.filter(e=>e.kind==='particle');
    const origin=sounds[0];
    check(sounds.length===1&&vec(origin.offset)&&origin.name==='chime','SOUND');
    check(particles.length===expected.length,'COUNT');
    // A multiset per tick: repeated particles cannot be reused to satisfy a missing point.
    const used=new Map(),times=[];
    for(const p of particles){
      check(vec(p.offset),'POSITION');
      const xyz=p.offset.map((v,i)=>v-origin.offset[i]);
      const [xs,ys,zs]=xyz.map(candidates);
      let group;
      for(const x of xs)for(const y of ys)for(const z of zs){
        for(const g of grid.get(cell(p.name,x,y,z))??[]){
          if(!close(g.xyz,xyz,.00011))continue;
          check(!group,'AMBIGUOUS_POINT');
          group=g;
        }
      }
      const cursor=used.get(group)??0,v=group?.rows[cursor];
      check(v,'TRAJECTORY');
      used.set(group,cursor+1);
      maxTickErrorMs=Math.max(maxTickErrorMs,Math.abs(p.ts-origin.ts-v.ms));
      times[v.i]=p.ts;
    }
    const tracks=new Map(dynamic.map(name=>[name,[]]));
    for(const e of events){
      if(e.kind==='move'){
        check(ids.has(e.bone)&&ids.get(e.bone)===e.id&&Array.isArray(e.changes)&&e.changes.every(Number.isSafeInteger)&&new Set(e.changes).size===e.changes.length,'IDENTITY');
        const dst=tracks.get(e.bone);
        if(!dst)continue;
        const keys=e.changes.filter(k=>k>=11&&k<=14).sort();
        if(!keys.length)continue;
        const values=keys.map(k=>e.values?.[k]);
        check(values.every((v,i)=>vec(v,keys[i]>=13?4:3)),'TRANSFORM');
        dst.push({ts:e.ts,keys,values});
      }else check(!['removed','bind','end','disconnect','disconnected','reconnect','respawn','pack_failed','pack_unexpected','unsafe_health','death','STOP','stop','abort','abortReturn'].includes(e.kind),'CONTINUITY');
    }
    for(const rows of tracks.values()){
      check(rows.some(r=>r.keys.some(k=>k>=13)),'NO_ROTATION');
      check(rows.every((r,i)=>!i||r.ts>=rows[i-1].ts),'ORDER');
    }
    return {origin,times,tracks,parts,slot};
  });
  check(maxTickErrorMs<=200,'TICK_DRIFT');
  const deltas=[],pairs=[];
  for(let i=0;i<data.length;i++)for(const b of data.slice(i+1)){
    const a=data[i];
    check(a.parts.length===b.parts.length&&a.parts.every(p=>close(p.offset,b.parts.find(x=>x.bone===p.bone)?.offset,.001)),'FORMATION');
    check(close(a.origin.offset,b.origin.offset,.001),'ORIGIN');
    const soundMs=Math.abs(a.origin.ts-b.origin.ts);
    const particles=a.times.map((t,j)=>Math.abs(t-b.times[j])),motion=[];
    for(const [bone,rows] of a.tracks){
      const other=b.tracks.get(bone);
      check(rows.length===other.length,'TRACK_LENGTH');
      rows.forEach((r,j)=>{
        const s=other[j];
        check(r.keys.join()===s.keys.join()&&r.values.every((v,k)=>v.every((x,l)=>Math.abs(x-s.values[k][l])<=.00001)),'POSE');
        motion.push(Math.abs(r.ts-s.ts));
      });
    }
    const all=[soundMs,...particles,...motion];
    pairs.push({slots:[a.slot,b.slot],...summary(all),soundMs,particles:summary(particles),motion:summary(motion)});
    for(const ms of all)deltas.push(ms);
  }
  const skew=summary(deltas);
  const worstPair=pairs.reduce((x,y)=>y.p95Ms>x.p95Ms||(x.p95Ms===y.p95Ms&&x.maxMs<y.maxMs)?y:x);
  const outliers=pairs.filter(p=>p.p95Ms>100||p.maxMs>250);
  if(outliers.length||skew.p95Ms>100||skew.maxMs>250){
    // Index pairs only: never return untrusted observer labels in an error.
    throw Object.assign(Error('SYNC_SKEW'),{sync:{skew,pairs:pairs.map(({slots,...p},i)=>({pair:i+1,...p}))}});
  }
  return {ok:true,observers:views.length,parts:data[0].parts.length,dynamic:dynamic.length,
    particles:expected.length,transforms:[...data[0].tracks.values()].reduce((n,v)=>n+v.length,0),
    maxTickErrorMs,skew,pairs,worstPair,visualVerified:false,runtimeVerified:false};
}
