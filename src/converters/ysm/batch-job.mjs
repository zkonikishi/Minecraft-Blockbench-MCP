import {mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {exportYsm} from './export.mjs';
process.once('message',async({file,parent,variables})=>{
 try{
  const item=await mkdtemp(join(parent,'item-'));
  const {sourceSHA256:hash,output,open}=await exportYsm(file,item,variables);
  process.send({ok:true,item,output,open,hash});
 }catch(e){process.send({ok:false,error:String(e.message).slice(0,200)});}
 finally{process.disconnect();}
});
