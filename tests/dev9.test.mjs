import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as uuid} from 'node:crypto';
import {runtime as r} from './helpers.mjs';
import {fixture} from '../scripts/editor-dev9.mjs';
import {compileFX} from '../relay/skill-effects.mjs';
import {fxHTML} from '../scripts/fx-export.mjs';

const rig={cube:'mantle_cape',prefix:'silk',segments:4,taper:.2,bend:1};
const fabric={animation:'salute',prefix:'silk',driver:'east'};
const cut=(m,o=rig,locks=new Set())=>r.articulate(m,[r.articulation.parse(o)],locks,uuid);
const bake=(m,bones,s=fabric)=>r.animateFabric(m,[r.fabric.parse(s)],bones,uuid);
test('Cropped cape retains parent, continuous UV and distinct pivots',()=>{
 const m=fixture(''),[c]=cut(m);
 assert.equal(c.parent,'body');assert.equal(c.type,'cape');
 assert.deepEqual(c.pivots.map(v=>v[1]),[17,13.5,10,6.5]);
 const parts=m.elements.filter(e=>e.name.startsWith('mantle_cape'));
 assert.equal(parts.length,4);
 assert.deepEqual(parts.map(e=>e.faces.north.uv[1]),[0,2,4,6]);
 assert.deepEqual(parts.map(e=>e.faces.north.uv[3]),[2,4,6,8]);
 assert.equal(new Set([...m.groups,...m.elements].map(x=>x.uuid)).size,m.groups.length+m.elements.length);
});
test('Reserved, protected, rotated and ambiguous geometry is rejected',()=>{
 const m=fixture(''),c=m.elements.find(x=>x.name===rig.cube);
 assert.throws(()=>cut(m,rig,new Set([c.uuid])));
 assert.throws(()=>cut(m,{...rig,cube:'bounds'}));
 assert.throws(()=>cut(m,{...rig,prefix:'ob_sensor'}));
 c.rotation=[0,45,0];assert.throws(()=>cut(m));delete c.rotation;
 m.elements.push({...c,uuid:uuid()});assert.throws(()=>cut(m));
});
test('Cloth enforces peak, settle, seam, and distinct delayed link response',()=>{
 const m=fixture(''),chains=cut(m);
 const [report]=bake(m,chains);
 assert.equal(report.keys,164);assert(report.peak>0&&report.peak<=22);
 const tracks=Object.values(m.animations[0].animators).filter(t=>t.name.startsWith('silk'));
 assert.equal(tracks.length,4);
 const values=tracks.map(t=>t.keyframes.map(k=>k.data_points[0].x));
 for(const row of values){assert.equal(row.at(-1),'0');assert.equal(row[0],'0')}
 assert.notDeepEqual(values[0],values[3]);
 assert.throws(()=>bake(m,chains),/replace/);
 const spec=r.fabric.parse(fabric),drive=[0,6,4,2,0];
 const frames=r.simulateFabric(spec,drive,4,true);
 assert.deepEqual(frames[0],frames.at(-1));
 assert.throws(()=>r.simulateFabric(spec,[0,1,3],4,true),/seam/);
});
test('No silent loss of dynamic driver expressions or pre-existing keys',()=>{
 const m=fixture(''),chains=cut(m);
 const t=Object.values(m.animations[0].animators).find(x=>x.name==='east');
 t.keyframes.find(k=>k.channel==='rotation').data_points[0].x='q.life_time';
 assert.throws(()=>bake(m,chains),/driver/);
 assert.throws(()=>bake(m,chains,{animation:'salute',chain:['east','west']}));
});
const recipe={id:'Spark',model:'jade',clip:'salute',tick:6,layers:[
 {id:'edge',shape:'ring',particle:'end_rod',start:0,end:6},
 {id:'core',shape:'burst',particle:'flame',start:2,end:4}
]};
function model(){
 return {name:'jade',animations:[{name:'salute',length:1,animators:{effects:{keyframes:[
   {channel:'timeline',time:.3,data_points:[{script:'mm:Other\nmm:Spark'}]}
 ]}}}]};
}
test('Layered FX uses one merged tick clock and a self-contained editor',()=>{
 const f=compileFX(recipe,model());
 assert.equal(f.points,48);assert.equal(f.peak,16);
 assert.deepEqual(f.timeline.map(x=>x.tick),[6,8,10,12]);
 assert.equal(f.yaml.match(/delay 2/g).length,3);
 const html=fxHTML(f);
 assert(!html.includes('http://'));assert(html.includes('canvas'));
 assert.doesNotThrow(()=>new Function(html.split('<script>')[1].split('</script>')[0]));
});
test('Reject unknown mechanics, over-budget layers, drift, duplicate cues and clip overruns',()=>{
 const bad=x=>assert.throws(()=>compileFX(x,model()));
 bad({...recipe,model:'wrong'});bad({...recipe,tick:7});bad({...recipe,id:'X\ncommand'});
 for(const extra of [{particle:'flame} @other'},{start:8},{end:15},{id:'core'},{enabled:false,damage:1}]){
   bad({...recipe,layers:[{...recipe.layers[0],...extra},recipe.layers[1]]});
 }
 bad({...recipe,layers:recipe.layers.map(l=>({...l,count:32}))});
 const m=model();m.animations[0].animators.effects.keyframes[0].data_points.push({script:'mm:spark'});
 assert.throws(()=>compileFX(recipe,m),/exactly one/);
});
