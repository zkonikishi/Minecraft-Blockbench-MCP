import {mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {exportYsm} from './export.mjs';
process.once('message',async({file,parent,variables})=>{
 try{
  const item=await mkdtemp(join(parent,'item-'));
  const {sourceSHA256:hash,output,open,playback}=await exportYsm(file,item,variables);
  process.send({ok:true,item,output,open,play:playback?.file,drive:playback?.drive,catalog:playback?.catalog,hash});
 }catch(e){process.send({ok:false,error:String(e.message).slice(0,200)});}
 finally{process.disconnect();}
});
