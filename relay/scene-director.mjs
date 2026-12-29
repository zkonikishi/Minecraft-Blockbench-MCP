// No external resources, player commands, browser storage or executable model expressions.
export function cameraPose(scene,time){
  const p=scene.points,tick=Math.min(scene.duration,Math.max(0,time));
  const i=p.findLastIndex(k=>k.tick<=tick),a=p[i],b=p[i+1];
  if(!b)return {...a,tick};
  const easing=a.easing??scene.easing;
  const u=(tick-a.tick)/a.hold;
  function ease(x){
    if(easing==='STEP')return 0;
    if(easing==='SMOOTHSTEP')return x*x*(3-2*x);
    if(easing==='SMOOTHERSTEP')return x*x*x*(x*(x*6-15)+10);
    if(!easing.startsWith('EASE_'))return x;
    const power=v=>easing.endsWith('SINE')?1-Math.cos(v*Math.PI/2):v**(easing.endsWith('QUAD')?2:3);
    if(easing.includes('IN_OUT'))return easing.endsWith('SINE')?(1-Math.cos(x*Math.PI))/2:x<.5?power(2*x)/2:1-power(2-2*x)/2;
    return easing.includes('_OUT_')?1-power(1-x):power(x);
  }
  const f=ease(u);
  const position=a.position.map((v,j)=>{
    const w=b.position[j];
    if(easing!=='CATMULL_ROM')return v+(w-v)*f;
    const l=(p[i-1]??a).position[j],r=(p[i+2]??b).position[j];
    return v+((w-l)*u+(2*l-5*v+4*w-r)*u*u+(3*v-l-3*w+r)*u*u*u)/2;
  });
  const yaw=a.yaw+((b.yaw-a.yaw+540)%360-180)*f;
  return {tick,position,yaw:(yaw+540)%360-180,pitch:a.pitch+(b.pitch-a.pitch)*f};
}

// Actors are private to one scene instance. Never retarget the nearest mob or
// another viewer. A child listens only for its own role's signals.
export function castFor(s,lead,manifest,extras){
  const actors=s.actors??[{id:'lead',model:s.model,position:[0,0,0],eye:1.6}];
  if(actors[0].model!==s.model||actors[0].position.some(v=>v!==0))throw Error('SCENE_LEAD_ORIGIN');
  if(extras.has(s.model))throw Error("SCENE_CAST_LEAD_OVERRIDE");
  const models=new Map([[s.model,{model:lead,manifest}],...extras]);
  const cast=new Map();
  for(const a of actors){
    if(cast.has(a.id))throw Error('SCENE_DUPLICATE_ROLE: '+a.id);
    const entry=models.get(a.model);
    if(!entry||(entry.model.model_identifier||entry.model.name)!==a.model)
      throw Error('SCENE_CAST_MODEL: '+a.model);
    cast.set(a.id,{...a,modelSha256:entry.manifest.models.modelengine});
  }
  for(const id of models.keys())if(!actors.some(a=>a.model===id))throw Error('SCENE_UNUSED_MODEL: '+id);
  return {cast,models};
}

export function blocking(s,cast){
  const at=id=>{
    const a=cast.get(id);
    if(!a)throw Error('SCENE_FOCUS: '+id);
    return a.position.map((v,i)=>v+(s.origin?.[i]??0)+(i===1?a.eye:0));
  };
  if(s.origin&&s.world==='~')throw Error('SCENE_RELATIVE_ORIGIN');
  if(s.world!=='~'&&!s.origin&&(s.actors||s.orbit||s.points?.some(p=>p.focus)))throw Error('SCENE_ABSOLUTE_ORIGIN');
  if(s.orbit){
    if(s.points)throw Error('SCENE_CAMERA_CONFLICT');
    const {focus,start,sweep,radius,height,duration,steps}=s.orbit;
    if(duration<steps||!sweep)throw Error('SCENE_ORBIT');
    const [x,y,z]=at(focus);
    return Array.from({length:steps+1},(_,i)=>{
      const angle=(start+sweep*i/steps)*Math.PI/180;
      return {tick:Math.round(i*duration/steps),position:[x+Math.sin(angle)*radius,y+height,z+Math.cos(angle)*radius],
        lookAt:[x,y,z],...(i===steps?{}:{easing:'LINEAR'})};
    });
  }
  if(!s.points)throw Error('SCENE_POINTS');
  return s.points.map(p=>{
    if(!p.focus)return p;
    if(p.lookAt)throw Error('SCENE_DOUBLE_FOCUS');
    return {...p,lookAt:at(p.focus)};
  });
}

function cameraSegments(t){
  const world=t.world;
  if(world==='~')throw Error('TW_ABSOLUTE_WORLD_NAME_REQUIRED');
  const segments=[];
  // Bake eased keys to one-tick durations. Split hard cuts; never generate a
  // spline through a cut. End indices are exclusive and the terminal key is 0t.
  let startFrame=0,path=[];
  function key(p,d){
    const [x,y,z,yaw,pitch]=[...p.position,p.yaw,p.pitch].map(v=>Math.round(v*1e5)/1e5);
    if(Math.abs(x)>29999984||Math.abs(z)>29999984||Math.abs(y)>2048)throw Error('TW_CAMERA_BOUNDS');
    return {location:{world,x,y,z,yaw,pitch},duration:{enabled:true,value:d}};
  }
  for(const [i,a] of t.points.slice(0,-1).entries()){
    const cut=(a.easing??t.easing)==='STEP';
    if(cut)path.push(key(a,a.hold));
    else for(let tick=a.tick;tick<a.tick+a.hold;tick++)path.push(key(cameraPose(t,tick),1));
    const b=t.points[i+1];
    if(cut||b.tick===t.duration){
      path.push(key(cut?a:b,0));
      segments.push({startFrame,endFrame:b.tick,path});
      startFrame=b.tick;path=[];
    }
  }
  return segments;
}

const sound=(value='',volume=1,pitch=1)=>({soundId:{type:'default',value},
  soundSource:{type:'self'},track:'MASTER',volume,pitch});
const make=(id,type,props)=>({id,name:id,blueprintId:type,type,...props});

// Typewriter 0.9 beta / BasicExtension. All generated identifiers are local
// to this scene, even if two projects use the same story node names.
export function nativePages(s,t,story,files){
  const cfg=s.typewriter,id='bb_'+s.id,pages=[];
  const emit=(suffix,type,entries)=>{
    const name=id+suffix;
    if(!entries.length)throw Error('TW_EMPTY_PAGE: '+name);
    const file='Typewriter/pages/'+name+'.json';
    files[file]=JSON.stringify({id:name,name,type,priority:0,entries},null,2)+'\n';
    pages.push({file,type,entries:entries.length});
  };
  const entries=[];
  const add=(tag,type,segments,opts={})=>{
    if(segments.length)entries.push(make(id+'_'+tag,type,{criteria:[],segments,...opts}));
  };
  if(s.owner==='typewriter'){
    add('camera','camera_cinematic',cameraSegments(t),{advancedCameraSettings:{restoreVelocity:true}});
  }
  const text=t.tracks.filter(c=>c.kind==='dialogue');
  const titles=text.map((c,i)=>{
    const limit=text[i+1]?.tick??t.duration;
    const endFrame=c.end??Math.min(c.tick+60,limit);
    if(endFrame<=c.tick||endFrame>limit)throw Error('TW_CAPTION_RANGE @'+c.tick);
    c.end=endFrame;
    const fade=Math.min(3,Math.floor((c.end-c.tick)/3));
    return {startFrame:c.tick,endFrame,title:c.title??'',subtitle:c.text,fadeIn:fade,fadeOut:fade};
  });
  add('text','title_cinematic',titles);
  const audio=t.tracks.filter(c=>c.kind==='sound');
  // Sounds on independent lanes can ring together; no fake short segment
  // to inadvertently stop a sound after a single frame.
  audio.forEach((c,i)=>{
    const endFrame=c.end??t.duration;
    if(endFrame<=c.tick||endFrame>t.duration)throw Error('TW_SOUND_RANGE @'+c.tick);
    add('fx'+i,'sound_cinematic',[{startFrame:c.tick,endFrame,sound:sound(c.sound,c.volume,c.pitch)}]);
  });
  if(!entries.length)throw Error('TW_NO_TRACKS');
  if(!entries.some(e=>e.segments.some(a=>a.endFrame===t.duration)))
    throw Error('TW_SHORT_TRACKS: last caption or sound must reach the scene end');
  emit('','cinematic',entries);
  const controls={page:id,start:'/tw cinematic start '+id+' <player>',stop:'/tw cinematic stop '+id+' <player>'};
  if(story){
    const speaker=id+'_speaker';
    emit('_voices','static',[make(speaker,'simple_speaker',{displayName:cfg.speaker??'Narrator',sound:sound('minecraft:block.note_block.hat',0)})]);
    const ids=new Map(story.nodes.map((n,i)=>[n.entry,id+'_line'+i]));
    const base=()=>({criteria:[],modifiers:[],triggers:[]});
    emit('_story','sequence',story.nodes.map(n=>make(ids.get(n.entry),n.choices.length?'option':'spoken',
      {...base(),speaker,text:n.text,duration:3000,...(n.choices.length?{options:n.choices.map(c=>({
        ...base(),text:c.label,triggers:[ids.get(c.to)]}))}:{})})));
    for(const n of story.nodes)n.trigger='/tw trigger '+ids.get(n.entry)+' <player>';
    controls.afterSuccess=story.nodes.find(n=>n.entry===story.start).trigger;
  }
  return {profile:'0.9.0-beta-177/BasicExtension',nativeImport:true,pages,controls};
}
