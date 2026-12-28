// A protocol observation is not proof of the exact model or a rendered frame.
export async function sampleGame(client,endpoint){
  async function get(name,args={}){
    const r=await client.callTool({name,arguments:args},undefined,{timeout:5000});
    if(r.isError)throw Error('Observation unavailable: '+name);
    return r.structuredContent??JSON.parse(r.content[0].text);
  }
  const start=await get('get-connection-status');
  if(start.state==='disconnected'&&!start.autoReconnect&&!start.pending)
    throw Object.assign(Error('Game disconnected'),{terminal:true});
  if(start.state!=='connected')throw Error('Waiting for game session');
  const caps=await get('get-capabilities'),state=await get('get-player-state');
  if(caps.source!=='observed'||caps.mode!=='native'||caps.clientVersion!==endpoint.version||
    caps.clientProtocol!==endpoint.protocol||state.connection?.clientVersion!==endpoint.version||
    state.connection?.endpoint?.host!==endpoint.host||state.connection?.endpoint?.port!==endpoint.port||
    !['x','y','z'].every(k=>Number.isFinite(state.position?.[k])))
    throw Error('Wrong or unavailable game session');
  const nearby=await get('list-nearby-entities',{type:'item_display',maxDistance:32});
  if(nearby.type!=='item_display'||!Array.isArray(nearby.entities))throw Error('Expected structured item displays');
  const ids=new Set(nearby.entities.filter(e=>Number.isSafeInteger(e.id)&&Number.isFinite(e.distance)&&
    e.distance>=0&&e.distance<=32).map(e=>e.id));
  const status=await get('get-connection-status');
  if(status.state!=='connected'||status.sessions!==1||status.autoReconnect!==false||status.pending!==false)
    throw Error('Game session changed');
  if(!ids.size)throw Error('No item displays observed near test player');
  return ids;
}

export async function observeCycle(client,endpoint,wait){
  const deadline=Date.now()+40000;
  let first,lastError;
  for(let attempt=0;attempt<40;attempt++){
    try{first=await sampleGame(client,endpoint);break;}
    catch(e){
      if(e.terminal||Date.now()>=deadline)throw e;
      lastError=e;await wait(1000);
    }
  }
  if(!first)throw lastError;
  let common=first;
  const samples=[first.size];
  for(let i=0;i<3;i++){
    await wait(7000);
    const next=await sampleGame(client,endpoint);
    common=new Set([...common].filter(id=>next.has(id)));
    if(!common.size)throw Error('No common item display across observation samples');
    samples.push(next.size);
  }
  return {samples,itemDisplayCount:common.size,protocolObserved:true,modelIdentityVerified:false,
    runtimeVerified:false,visualVerified:false};
}
