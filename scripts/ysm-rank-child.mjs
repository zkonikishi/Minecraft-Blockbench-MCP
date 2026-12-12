import {parse} from '../src/converters/ysm/parse.mjs';
import {inventory} from '../src/converters/ysm/metrics.mjs';
process.on('message',async bytes=>{
  try{process.send(inventory(await parse(bytes)));}
  catch(e){process.send({error:String(e.message).slice(0,200)});}
});
