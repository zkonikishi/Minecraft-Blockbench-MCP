import {realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

// On macOS argv can use /var while the ESM URL resolves to /private/var.
// Early Node 22 releases lack import.meta.main; stdin has no real entry.
export function isYsmEntry(meta){
 if(typeof meta.main==='boolean')return meta.main;
 const entry=process.argv[1];
 if(!entry||entry==='-')return false;
 try{return realpathSync(entry)===realpathSync(fileURLToPath(meta.url));}
 catch{return false;}
}
