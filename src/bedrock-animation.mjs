// Offline bone animation export. No project scripts or Molang expressions run.
import {readFileSync,statSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {upgradeToV5} from '../vendor/jason/headless/document/legacy.ts';
import {compileBedrockAnimations} from '../vendor/jason/headless/formats/bedrock-animation.ts';

const channels=new Set(['position','rotation','scale']);
export function exportBedrock(raw,requested=[]){
 if(!/^[45]\.\d+/.test(raw?.meta?.format_version)||!Array.isArray(raw.animations))
  throw Error('Expected an animated 4.x or 5.x BBModel');
 const wanted=new Set(requested);
 const selected=raw.animations.filter(a=>!wanted.size||wanted.has(a.uuid)||wanted.has(a.name));
 for(const ref of wanted)if(!selected.some(a=>a.name===ref||a.uuid===ref))throw Error('Animation not found: '+ref);
 if(!selected.length)throw Error('No animations');
 // Bedrock stores clips in a dictionary. Keep the first name and assign
 // deterministic, collision-free aliases to later clips on whole-file export.
 const reserved=new Set(selected.map(a=>a.name)),names=new Set(),renamed=[];
 const unique=selected.map(clip=>{
  const {name,uuid}=clip;
  if(typeof name!=='string'||!name)throw Error('Empty animation name');
  if(!names.has(name)){names.add(name);return clip;}
  if(wanted.size)throw Error('Ambiguous duplicate animation name; select one UUID');
  let suffix=2;
  while(reserved.has(name+'__'+suffix))suffix++;
  const alias=name+'__'+suffix;
  reserved.add(alias);
  renamed.push({uuid,from:name,to:alias});
  return {...clip,name:alias};
 });
 let omittedKeys=0,sourceKeys=0,globalRotations=0;
 for(const clip of unique){
  let hasBones=false;
  for(const a of Object.values(clip.animators)){
   if(a.rotation_global)globalRotations++;
   for(const key of a.keyframes){
    if(a.type!=='bone'||!channels.has(key.channel)){omittedKeys++;continue;}
    if(!Number.isFinite(key.time)||key.time<0||!key.data_points?.length)throw Error('Invalid keyframe in '+clip.name);
    if(key.interpolation&&!['linear','step','catmullrom'].includes(key.interpolation))throw Error('Unsupported interpolation: '+key.interpolation);
    hasBones=true;sourceKeys++;
   }
  }
  if(!hasBones)throw Error('No bone animation: '+clip.name);
 }
 // Files recovered by YSM use the legacy coordinate system. Convert only the
 // selected clips, and do not quantize sub-frame times to the editor grid.
 const {doc}=upgradeToV5({...raw,animations:unique.map(a=>({...a,snapping:undefined}))});
 const {animation}=compileBedrockAnimations({...doc,groups:doc.groups??[]});
 let written=0;
 for(const clip of Object.values(animation.animations))
  for(const bone of Object.values(clip.bones??{}))
   for(const track of Object.values(bone))written+=Object.keys(track).length;
 if(written!==sourceKeys)throw Error('Bone names or rounded times collide; refusing partial output');
 return {animation,summary:{clips:unique.length,renamed,keys:written,omittedKeys,globalRotations,boneTransformsOnly:true}};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const [input,output,...clips]=process.argv.slice(2);
  if(!/\.bbmodel$/i.test(input)||!/\.animation\.json$/i.test(output))throw Error('Usage: bedrock-animation.mjs INPUT.bbmodel NEW.animation.json [NAME_OR_UUID ...]');
  const stat=statSync(input);
  if(!stat.isFile()||stat.size>256*1024*1024)throw Error('Expected a file up to 256 MiB; try an EDIT or PLAY volume');
  const {animation,summary}=exportBedrock(JSON.parse(readFileSync(input,'utf8').replace(/^\uFEFF/,'')),clips);
  writeFileSync(output,JSON.stringify(animation),{flag:'wx'});
  console.log(JSON.stringify({output,...summary}));
 }catch(e){console.error(e.message);process.exitCode=1;}
}
