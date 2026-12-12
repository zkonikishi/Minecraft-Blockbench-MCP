import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,content} from './helpers.mjs';
function setup(){
  const calls=[],r=new runtime.ToolRegistry(),project={view_mode:'textured'};
  globalThis.Project=project;globalThis.Canvas={updateViewMode(){calls.push('render');}};
  for(const name of ['craft_capture_views','anim_get_texture','craft_get_uv_map','mc_preview_animation'])r.add({name,inputSchema:{},execute:args=>{
    calls.push({name,args});return {content:name==='mc_preview_animation'?[{type:'text',text:'{}'}]:Array.from({length:args.views?.length||1},()=>({type:'image',mimeType:'image/png',data:'test-image'}))};
  }});
  for(const tool of runtime.visualTools(r.definitions))r.add(tool);
  return {r,calls,project};
}
test('detail frame includes mesh vertices and resolves focus without changing geometry',()=>{
  const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  const make=(name,x)=>({name,uuid:name,mesh:{updateWorldMatrix(){},matrixWorld:{elements:identity},geometry:{attributes:{position:{count:2,getX:i=>x+i,getY:i=>i,getZ:i=>i}}}}});
  globalThis.Group={all:[]};const near=make('near',0),far=make('far',100);
  const frame=runtime.visualFrame([near,far],['near']);assert.deepEqual(frame.center,[.5,.5,.5]);
  assert.ok(runtime.visualFrame([near,far]).span>frame.span);
  assert.throws(()=>runtime.visualFrame([near],['missing']),/Missing/);
  assert.throws(()=>runtime.visualFrame([]),/No visible/);
});
test('universal capture returns images and restores wireframe state',async()=>{
  const {r,project}=setup();const out=await r.call('mc_visual_capture',{render:'wireframe',views:['north']});
  assert.equal(out.isError,undefined);assert.equal(out.content[0].type,'image');assert.equal(project.view_mode,'textured');
});
test('texture and UV use dedicated image backends',async()=>{
  const {r,calls}=setup();await r.call('mc_visual_texture',{kind:'texture',texture:'skin'});await r.call('mc_visual_texture',{kind:'uv',texture:'skin'});
  assert.ok(calls.some(c=>c.name==='anim_get_texture'));assert.ok(calls.some(c=>c.name==='craft_get_uv_map'));
});
test('comparison refuses overwrite and other projects; returns labelled images',async()=>{
  const {r}=setup();assert.equal((await r.call('mc_visual_compare',{operation:'save',key:'before'})).isError,undefined);
  assert.equal((await r.call('mc_visual_compare',{operation:'save',key:'before'})).isError,true);
  const out=await r.call('mc_visual_compare',{operation:'compare',key:'before'});assert.equal(out.content.filter(c=>c.type==='image').length,6);assert.equal(content(out).visualVerified,false);
  globalThis.Project={};assert.equal((await r.call('mc_visual_compare',{operation:'compare',key:'before'})).isError,true);
  assert.equal(content(await r.call('mc_visual_compare',{operation:'clear',key:'before'})).cleared,'before');
});
test('capture failures restore render state and reject missing images',async()=>{
  const {r,project}=setup();r.definitions.get('craft_capture_views').execute=()=>({content:[]});
  assert.equal((await r.call('mc_visual_capture',{render:'wireframe'})).isError,true);assert.equal(project.view_mode,'textured');
});
test('visual schemas bound memory and frame count before execution',async()=>{
  const {r,calls}=setup();assert.equal((await r.call('mc_visual_capture',{max_edge:99999})).isError,true);
  assert.equal((await r.call('mc_visual_animation',{animation:'walk',times:Array(9).fill(0)})).isError,true);assert.equal(calls.length,0);
});
test('detail rejects unavailable native API and contradictory invalid frames',async()=>{
  const {r}=setup();assert.equal((await r.call('mc_visual_detail',{})).isError,true);
  assert.equal((await r.call('mc_visual_detail',{frame:{center:[0,0,0],span:-1}})).isError,true);
});
test('animation sampling restores timeline selection and mode',async()=>{
  const {r}=setup();let restored=false;const previous={select(){restored=true;}};
  globalThis.Animation={all:[{uuid:'walk',length:1}],selected:previous};
  globalThis.Timeline={time:0.3,setTime(t){this.time=t;}};
  globalThis.Modes={id:'edit',options:{edit:{select(){}}}};
  const result=await r.call('mc_visual_animation',{animation:'walk',times:[0,0.5],views:['iso']});
  assert.equal(result.isError,undefined);assert.equal(result.content.filter(c=>c.type==='image').length,2);assert.equal(globalThis.Timeline.time,0.3);assert.ok(restored);
});

function motionFixture(){
  const {r}=setup();
  const leg={name:'leg',uuid:'L'};
  const part=(name,x,parent)=>({name,uuid:name+'-id',parent,mesh:{
    updateWorldMatrix(){},matrixWorld:{elements:[1,0,0,0,0,1,0,0,0,0,1,0,x,0,0,1]},
    geometry:{attributes:{position:{count:2,getX:i=>i,getY:i=>i,getZ:i=>i}}}
  }});
  const foot=part('foot',0,leg),wall=part('wall',1);
  const previous={select(){globalThis.Animation.selected=this;}};
  globalThis.Group={all:[leg]};globalThis.Outliner={elements:[foot,wall]};
  globalThis.Animation={all:[{uuid:'id',name:'walk',length:1}],selected:previous};
  globalThis.Timeline={time:.3,setTime(t){this.time=t;}};
  globalThis.Modes={id:'edit',options:{edit:{select(){}}}};
  r.definitions.get('mc_preview_animation').execute=({time})=>{
    globalThis.Animation.selected=globalThis.Animation.all[0];
    globalThis.Timeline.setTime(time);
    foot.mesh.matrixWorld.elements[12]=time===1?4:time;
  };
  const args={animation:'walk',times:[0,.25,.5,1],pairs:[['leg','wall']],feet:[{node:'foot-id',start:0,end:.5}]};
  return {r,foot,args,previous};
}
test('world bounds flag overlap and planted drift, not touching faces or swing',async()=>{
  const {r,args,previous}=motionFixture();
  const report=content(await r.call('mc_visual_motion_review',args));
  assert.deepEqual(report.pairs[0].samples.map(s=>s.overlap),[0,.25,.5,0]);
  assert.equal(report.pairs[0].flagged,true);
  assert.equal(report.feet[0].peak.drift,.5);
  assert.equal(report.feet[0].samples.length,3);
  assert.equal(report.visualVerified,false);
  const [next]=report.review;
  assert.deepEqual(next.arguments.times,[0,.5]);
  assert.ok(r.definitions.get(next.tool).validate(next.arguments).frame.span>5);
  assert.equal(globalThis.Animation.selected,previous);assert.equal(globalThis.Timeline.time,.3);
  const brief=content(await r.call('mc_visual_motion_review',{...args,brief:true}));
  assert(!brief.feet[0].samples&&!brief.pairs[0].samples);
  assert.deepEqual(brief.review,report.review);assert.deepEqual(brief.feet[0].peak,report.feet[0].peak);
  const quiet=content(await r.call('mc_visual_motion_review',{...args,overlap_tolerance:.5,slide_tolerance:.5}));
  assert.equal(quiet.feet[0].flagged,false);assert.equal(quiet.pairs[0].flagged,false);
});
test('motion review rejects ambiguous targets, invalid samples and self intersections',async()=>{
  const {r,args}=motionFixture();
  for(const override of [{pairs:[],feet:[]},{times:[0,0]},{times:[1,.25,0]},{times:[0,1]},{times:[0,.25,2]},
    {pairs:[['leg','foot']]},{pairs:[['missing','wall']]}]){
    assert.equal((await r.call('mc_visual_motion_review',{...args,...override})).isError,true);
  }
  globalThis.Group.all.push({name:'leg'});
  assert.match((await r.call('mc_visual_motion_review',args)).content[0].text,/ambiguous/);
});
test('motion review does not report hidden geometry as clear, restores after error',async()=>{
  const {r,args,foot,previous}=motionFixture();
  foot.mesh.visible=false;
  assert.match((await r.call('mc_visual_motion_review',args)).content[0].text,/No visible/);
  assert.equal(globalThis.Animation.selected,previous);assert.equal(globalThis.Timeline.time,.3);
  globalThis.Timeline.playing=true;
  assert.match((await r.call('mc_visual_motion_review',args)).content[0].text,/Pause/);
});
test('never visit a replacement project or restore the old timeline into it',async()=>{
  const {r,args}=motionFixture();
  r.definitions.get('mc_preview_animation').execute=()=>{globalThis.Project={};globalThis.Timeline.time=.8;};
  assert.match((await r.call('mc_visual_motion_review',args)).content[0].text,/Project changed/);
  assert.equal(globalThis.Timeline.time,.8);
});
const locked={frame:{center:[0,1,2],span:5},max_edge:64,views:['east']};
function pixelFixture(t){
  const {r}=setup(),frames=[];
  const a=new Uint8ClampedArray(64*64*4),b=a.slice();
  b[0]=255;b[7]=8;b[4*(64+2)+3]=255;
  const oldImage=globalThis.Image,oldDocument=globalThis.document;
  t.after(()=>{globalThis.Image=oldImage;globalThis.document=oldDocument;});
  globalThis.Image=class{naturalWidth=64;naturalHeight=64;async decode(){}};
  globalThis.document={createElement(){let data;return {getContext(){return {
    drawImage(image){data=image.src.endsWith('after')?b:a;},getImageData(){return {data};}
  };}};}};
  r.definitions.get('mc_visual_detail').execute=opts=>{
    frames.push(opts.frame);return {content:opts.views.map(()=>({type:'image',mimeType:'image/png',data:frames.length===1?'before':'after'}))};
  };
  return {r,frames};
}
test('locked comparison reuses framing, ignores hidden RGB and reports changed bounds',async t=>{
  const {r,frames}=pixelFixture(t);
  const call=opts=>r.call('mc_visual_compare',{key:'ref',...opts});
  await call({operation:'save',capture:{...locked,views:['east','iso']}});
  const out=content(await call({operation:'compare',pixel_diff:true}));
  assert.deepEqual(frames,[locked.frame,locked.frame]);
  assert.deepEqual(out.diffs.map(d=>d.view),['east','iso']);
  assert.equal(out.diffs[0].changed,1);assert.deepEqual(out.diffs[0].bounds,[2,1,2,1]);
  assert.equal(out.diffs[0].changedRatio,1/4096);
  assert.equal(out.framing,'locked');assert.equal(out.visualVerified,false);
});
test('reference requires inline PNG, matching size and one locked view',async t=>{
  const {r,frames}=pixelFixture(t);
  const ref=opts=>r.call('mc_visual_compare',{operation:'reference',capture:locked,...opts});
  const reference_png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABA';
  for(const invalid of [{reference_png:'https://invalid'},{reference_png,capture:{...locked,max_edge:128}},
    {reference_png,capture:{...locked,views:['east','iso']}},{reference_png,capture:{views:['iso']}}]){
    assert.equal((await ref(invalid)).isError,true);
  }
  assert.equal(frames.length,0);
  const result=content(await ref({reference_png}));
  assert.equal(result.diffs[0].changed,0);assert.equal(result.diffs[0].bounds,null);
});
test('auto-fit comparisons remain available but pixel metrics need a fixed camera',async()=>{
  const {r}=setup();
  await r.call('mc_visual_compare',{operation:'save',key:'old'});
  assert.match((await r.call('mc_visual_compare',{operation:'compare',key:'old',pixel_diff:true})).content[0].text,/capture.frame/);
});

test('economy capture caps requested dimensions, skips identical views and preserves ordering',async()=>{
  const {r}=setup(),sizes=[];let east='one';
  r.definitions.get('craft_capture_views').execute=args=>{
    sizes.push(args.max_edge);
    return {content:args.views.map(v=>({type:'image',mimeType:'image/png',data:v==='east'?east:v}))};
  };
  const call=opts=>r.call('mc_visual_capture',{views:['north','east'],...opts});
  const first=await call({economy:true}),since=content(first).revision;
  assert.deepEqual(content(first).sent,['north','east']);
  const same=await call({since});assert.equal(same.content.length,1);assert.equal(content(same).revision,since);
  east='two';const diff=await call({since});
  assert.deepEqual(content(diff).sent,['east']);assert.equal(diff.content[1].data,'two');
  assert((await call({since,views:['south']})).isError);
  assert.equal((await call({})).content.length,2);assert.deepEqual(sizes,[256,256,256,512]);
  globalThis.Project={};assert((await call({since})).isError);
});
test('animation economy keeps labels for identical frames and restores the timeline',async()=>{
  const {r}=motionFixture();
  const args={animation:'walk',times:[0,.5,1],max_edge:512,views:['iso','north']};
  const result=await r.call('mc_visual_animation',{...args,economy:true});
  assert.equal(result.content.filter(c=>c.type==='image').length,2);
  const frames=result.content.filter(c=>c.type==='text').map(c=>JSON.parse(c.text));
  assert.deepEqual(frames.map(f=>f.time),args.times);
  assert.deepEqual(frames.map(f=>f.sent),[args.views,[],[]]);assert.equal(frames[0].max_edge,256);
  assert.equal(globalThis.Timeline.time,.3);
  assert.equal((await r.call('mc_visual_animation',args)).content.filter(c=>c.type==='image').length,6);
});

test('motion review ignores empty gaps between parts, but still finds a real part overlap',async()=>{
  const {r,args,foot}=motionFixture();
  const other={...foot,name:'second',uuid:'second-id',mesh:{...foot.mesh,
    matrixWorld:{elements:[...foot.mesh.matrixWorld.elements]}}};
  other.mesh.matrixWorld.elements[12]=3;
  globalThis.Outliner.elements.push(other);
  const result=content(await r.call('mc_visual_motion_review',args));
  assert.deepEqual(result.pairs[0].samples.map(s=>s.overlap),[0,.25,.5,0]);
});
test('a lift resets the planted interval and reports a separate ground breach',async()=>{
  const {r,args,foot}=motionFixture();
  const preview=r.definitions.get('mc_preview_animation'),original=preview.execute;
  preview.execute=a=>{
    original(a);
    const mat=foot.mesh.matrixWorld.elements;
    mat[12]=a.time>=.5?6:0;
    mat[13]=a.time===.25?2:a.time===1?-.4:0;
  };
  const spec={...args,feet:[{node:'leg',start:0,end:1}],ground_y:0,ground_tolerance:.1,pairs:[]};
  const report=content(await r.call('mc_visual_motion_review',spec)),f=report.feet[0];
  assert.deepEqual(f.samples.map(s=>s.contact),[true,false,true,true]);
  assert.equal(f.compared,1);assert.equal(f.peak.drift,0);assert(!f.flagged);
  assert.equal(f.penetration,.4);assert(f.belowGround);assert(report.review[0].arguments.times.includes(1));
  const airborne=content(await r.call('mc_visual_motion_review',{...spec,ground_y:-3,brief:true})).feet[0];
  assert.equal(airborne.peak,null);assert.equal(airborne.compared,0);assert(!airborne.samples);
  assert((await r.call('mc_visual_motion_review',{...spec,ground_tolerance:-1})).isError);
});
test('motion review bounds pair work before sampling',async()=>{
  const {r,args,foot}=motionFixture(),wall=globalThis.Outliner.elements[1];
  globalThis.Group.all.push(wall.parent={name:'wall-group',uuid:'wg'});
  for(let i=0;i<510;i++)globalThis.Outliner.elements.push({...foot,name:'f'+i,uuid:'f'+i},{...wall,name:'w'+i,uuid:'w'+i});
  const result=await r.call('mc_visual_motion_review',{...args,pairs:[['leg','wg']]});
  assert.match(result.content[0].text,/split pairs/);
});
