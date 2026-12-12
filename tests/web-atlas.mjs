// After npm test: node tests/web-atlas.mjs <runtime.mjs> [playwright-core/index.mjs]
// Disposable browser context, no client settings, relay credentials or project files.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.argv[3]?pathToFileURL(resolve(process.argv[3])).href:'playwright-core');
const browser=await chromium.launch({channel:process.env.MCP_ACCEPTANCE_BROWSER||'msedge',headless:true});
try {
 const page=await browser.newPage();
 await page.goto('https://web.blockbench.net/',{waitUntil:'domcontentloaded',timeout:45000});
 await page.waitForFunction(()=>window.Blockbench?.setup_successful,null,{timeout:45000});
 const out=await page.evaluate(async source=>{
   const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
   const {createRuntime}=await import(url);
   URL.revokeObjectURL(url);
   const runtime=createRuntime();
   const run=async args=>{
     const res=await runtime.call('mc_build_batch',args);
     if(res.isError)throw Error(res.content[0].text);
     return JSON.parse(res.content[0].text);
   };
   function check(ok,reason){if(!ok)throw Error(reason);}
   newProject(Formats.free);
   Project.texture_width=128;Project.texture_height=128;Project.box_uv=false;
   const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;
   canvas.getContext('2d').fillRect(1,1,1,1);
   const tex=new Texture({name:'skin.png',uv_width:128,uv_height:128}).fromDataURL(canvas.toDataURL()).add(false);
   await new Promise(ok=>setTimeout(ok,350));
   const parent=new Group({name:'body'}).init();
   const cube=new Cube({name:'part',from:[0,0,0],to:[3,2,3],box_uv:false}).init().addTo(parent);
   cube.faces.north.texture=tex.uuid;
   const model=()=>Codecs.project.compile({raw:true,bitmaps:false,absolute_paths:false});
   const before=JSON.stringify(model().elements),history=Undo.history.length;
   const ops=[{kind:'edit',name:'part',map:true},
     {kind:'cube',name:'copy',parent:'body',from:[3,0,0],to:[6,2,3]}];
   const bitmap=()=>Codecs.project.compile({raw:true,bitmaps:true,absolute_paths:false}).textures[0].source;
   const original=bitmap();
   const pre=await run({atlas:{texture:tex.uuid,reuse:true,padding:1,paint:{material:'wood',seed:38}},ops});
   check(pre.paint.preserved===1&&pre.paint.painted===41&&bitmap()===original,'Paint preflight');
   check(!pre.committed&&Undo.history.length===history&&JSON.stringify(model().elements)===before,'Preview wrote data');
   const result=await run({ticket:pre.ticket,commit:true});
   check(result.atlas.reused===6&&Undo.history.length===history+1,'Incorrect reuse count or undo entries');
   const png=bitmap();
   check(png!==original&&png.startsWith('data:image/png;base64,'),'PNG not updated');
   const image=new Image();image.src=png;await image.decode();
   const verify=canvas.getContext('2d');verify.clearRect(0,0,128,128);verify.drawImage(image,0,0);
   const rgba=verify.getImageData(0,0,128,128).data;
   check(rgba.filter((v,i)=>i%4===3&&v>0).length===42&&rgba[(128+1)*4]===0,'Unexpected painted pixels');
   const applied=model().elements;
   check(applied.length===2&&applied.every(e=>Object.values(e.faces).every(f=>f.texture===0)),'Texture slot mismatch');
   check(Object.keys(applied[0].faces).every(d=>JSON.stringify(applied[0].faces[d].uv)===JSON.stringify(applied[1].faces[d].uv)),'UV mismatch');
   Undo.undo();await new Promise(ok=>setTimeout(ok,250));
   check(bitmap()===original,'Native undo did not restore PNG');
   check(JSON.stringify(model().elements)===before,'Native undo did not restore the original cube');
   Undo.redo();await new Promise(ok=>setTimeout(ok,250));
   check(bitmap()===png,'Native redo did not restore PNG');
   check(JSON.stringify(model().elements)===JSON.stringify(applied),'Native redo did not restore UVs');
   let reason='';
   const historyAfter=Undo.history.length;
   try{
     await run({commit:true,atlas:{texture:tex.uuid,density:0.0625},
       ops:[ops[0],{kind:'group',name:'hitbox'},
       {kind:'cube',name:'bounds',parent:'hitbox',from:[0,0,0],to:[1040,2,1]}]});
   }catch(e){reason=e.message;}
   check(/geometry restored.*HITBOX_SIZE/.test(reason),'Expected hitbox rollback: '+reason);
   check(Undo.history.length===historyAfter&&Group.all.length===1&&JSON.stringify(model().elements)===JSON.stringify(applied),'Rollback left partial edits');
   check(bitmap()===png,'Failed batch changed PNG');
   const update=tex.updateChangesAfterEdit;
   const pixels=()=>tex.ctx.getImageData(0,0,128,128).data;
   const savedPixels=pixels();
   reason='';
   try{
     tex.updateChangesAfterEdit=function(){update.call(this);throw Error('Injected bitmap fault');};
     await run({commit:true,atlas:{texture:tex.uuid,paint:{material:'metal'}},
       ops:[{kind:'cube',name:'extra',parent:'body',from:[0,1,0],to:[4,4,4]}]});
   }catch(e){reason=e.message;}
   finally{tex.updateChangesAfterEdit=update;}
   await new Promise(ok=>setTimeout(ok,250));
   check(/geometry restored.*Injected bitmap fault/.test(reason),'Expected bitmap rollback: '+reason);
   const restored=pixels();
   check(bitmap()===png&&savedPixels.every((n,i)=>restored[i]===n),'Failed paint changed pixels');
   check(JSON.stringify(model().elements)===JSON.stringify(applied)&&Undo.history.length===historyAfter,'Failed paint changed geometry or history');
   const clean=tex.ctx.getImageData(127,127,1,1);
   tex.ctx.fillStyle='#912241';tex.ctx.fillRect(127,127,1,1);
   reason='';
   try{
     await run({atlas:{texture:tex.uuid,paint:{material:'metal'}},
       ops:[{kind:'cube',name:'check',parent:'body',from:[0,0,0],to:[1,1,1]}]});
   }catch(e){reason=e.message;}
   finally{tex.ctx.putImageData(clean,127,127);}
   check(/image and canvas differ/.test(reason),'Expected stale canvas rejection: '+reason);
   return {staleCanvasRejected:true,bitmapRollback:true,paint:result.paint,pngUndoRedo:true,rollback:true,editor:Blockbench.version,mode:Format.id,faces:result.atlas.faces,reused:result.atlas.reused,preflight:true,undo:true,redo:true};
 },readFileSync(process.argv[2],'utf8'));
 console.log(JSON.stringify(out));
} finally {await browser.close();}
