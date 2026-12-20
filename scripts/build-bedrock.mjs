import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

// Staged full releases contain the compiled CLI, not TypeScript or esbuild.
export async function bedrockBundle(){
 const entry=new URL('../src/bedrock-animation.mjs',import.meta.url);
 try{await readFile(entry);}catch(e){
  if(e.code!=='ENOENT')throw e;
  return readFile(new URL('../dist/bedrock-animation.mjs',import.meta.url));
 }
 // The upstream spread hits the VM argument cap on a long clip. Keep its
 // exact maximum (including effect times), without allocating a flat array.
 const codec=new URL('../vendor/jason/headless/formats/bedrock-animation.ts',import.meta.url);
 const original='const maxLength = Math.max(animation.length, ...Object.values(animation.animators).flatMap((animator) => animator.keyframes.map((keyframe) => keyframe.time)), 0);';
 const replacement='let maxLength = Math.max(animation.length, 0); for (const animator of Object.values(animation.animators)) for (const key of animator.keyframes) maxLength = Math.max(maxLength, key.time);';
 const boundedLength={name:'bedrock-long-clips',setup(ctx){
  ctx.onLoad({filter:/[\\/]bedrock-animation\.ts$/},async args=>{
   if(args.path!==fileURLToPath(codec))return;
   const source=await readFile(codec,'utf8');
   if(source.split(original).length!==2)throw Error('Review upstream Bedrock clip length implementation');
   return {loader:'ts',contents:source.replace(original,replacement)};
  });
 }};
 const {build}=await import('esbuild');
 const result=await build({entryPoints:[fileURLToPath(entry)],bundle:true,format:'esm',platform:'node',target:'node22',write:false,plugins:[boundedLength],
  banner:{js:'/*! AGPL-3.0-only combined work | Modified build: Jason J. Gardner headless animation codec (GPL-3.0-only upstream) with local CLI. See THIRD_PARTY_NOTICES.md. */'}});
 return result.outputFiles[0].contents;
}
