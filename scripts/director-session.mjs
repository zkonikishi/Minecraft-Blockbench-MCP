// Host-side orchestration. No timers, network or commands here: the owner
// supplies scoped, synchronous start/stop handles on its existing tick loop.
// Neither a page ending nor an interrupted camera counts as quest success.
export function directorSession(t,host){
  const {control:c,duration}=t;
  if(!c?.typewriter||t.tickRate!==20||!Number.isInteger(duration)||duration<=0)
    throw Error('DIRECTOR_TIMELINE_REQUIRED');
  const tracks=[{kind:'typewriter',start:c.typewriter.start,stop:c.typewriter.stop}];
  if(t.owner==='mythicmobs')tracks.push({kind:'mythicmobs',start:c.play,stop:c.cancel});
  else if(c.actorStart)tracks.push({kind:'actors',start:c.actorStart,stop:c.actorStop});
  let state='idle',reason,tick=-1,viewer,lease;
  const handles=[];
  function status(){
    return {state,tick,reason,...(state==='complete'&&c.typewriter.afterSuccess?
      {next:c.typewriter.afterSuccess}:{})};
  }
  function end(why){
    if(state==='ending'||(state!=='running'&&state!=='binding'))return status();
    state='ending';reason=why;
    for(const handle of handles.splice(0).reverse()){
      try{if(handle.close(why)===false)reason='cleanup-error';}
      catch{reason='cleanup-error';}
    }
    try{if(lease.release()===false)reason='cleanup-error';}catch{reason='cleanup-error';}
    state=reason==='completed'?'complete':'aborted';
    return status();
  }
  function abort(why){
    if(!['skip','death','disconnect','cancel','replaced'].includes(why))throw Error('DIRECTOR_ABORT_REASON');
    if(state==='binding'){reason??=why;return status();}
    return end(why);
  }
  function start(player){
    if(state!=='idle'||!player)throw Error('DIRECTOR_ALREADY_STARTED_OR_NO_VIEWER');
    viewer=player;
    lease=host.reserve({viewer,scene:t.id,actors:t.actors??[],world:t.world,origin:t.origin,duration});
    if(!lease||typeof lease.release!=='function')throw Error('DIRECTOR_OCCUPIED');
    state='binding';tick=0;
    try{
      for(const spec of tracks){
        const h=lease.open(spec);
        if(!h||typeof h.close!=='function'||typeof h.active!=='function')return end('binding-error');
        handles.push(h);
        if(reason)return end(reason);
      }
      state='running';return status();
    }catch{return end('binding-error');}
  }
  function advance(frame){
    if(state!=='running')return status();
    if(frame!==tick+1)return end('clock-gap');
    tick=frame;
    try{
      for(const h of handles){
        const ok=tick===duration?h.completed?.(frame):h.active(frame);
        if(state!=='running')return status();
        if(ok!==true)return end('track-interrupted');
      }
    }catch{return end('track-error');}
    return tick===duration?end('completed'):status();
  }
  return {start,abort,advance,status};
}
