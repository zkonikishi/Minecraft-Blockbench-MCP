// Local CLI only. ZIPs are decoded in memory, never extracted to disk.
import {inflateRawSync,crc32} from 'node:zlib';
import {lstat,readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {auditResourcePack,safeName} from '../relay/resource-audit.mjs';

const mb=1024*1024;
function check(ok){if(!ok)throw Error('Invalid, unsafe, unsupported or oversized pack');}
export function* zipEntries(data){
  const u=i=>data.readUInt16LE(i),l=i=>data.readUInt32LE(i);
  let end=data.length-22;
  for(;end>=Math.max(0,data.length-65557);end--){
    if(l(end)===0x06054b50&&end+22+u(end+20)===data.length)break;
  }
  check(end>=Math.max(0,data.length-65557)&&!l(end+4)&&u(end+8)===u(end+10));
  const n=u(end+10),dir=l(end+16);
  check(n<=30000&&dir+l(end+12)===end);
  let p=dir,total=0,compressed=0;
  for(let i=0;i<n;i++){
    check(l(p)===0x02014b50);
    const flags=u(p+8),method=u(p+10),crc=l(p+16),size=l(p+20),raw=l(p+24),offset=l(p+42);
    check(!(flags&~0x80e)&&!u(p+34)&&(method===0||method===8)&&
      raw<=16*mb&&(total+=raw)<=256*mb&&(compressed+=size)<=64*mb);
    check(l(offset)===0x04034b50&&u(offset+6)===flags&&u(offset+8)===method);
    const nameBytes=data.subarray(p+46,p+46+u(p+28));
    const name=new TextDecoder('utf-8',{fatal:true}).decode(nameBytes);
    check(safeName(name.replace(/\/$/,''))&&nameBytes.equals(data.subarray(offset+30,offset+30+u(offset+26))));
    const start=offset+30+u(offset+26)+u(offset+28);
    check(start+size<=dir);
    p+=46+u(p+28)+u(p+30)+u(p+32);
    const src=data.subarray(start,start+size);
    const bytes=method===0?src:inflateRawSync(src,{maxOutputLength:Math.max(raw,1)});
    check(bytes.length===raw&&crc32(bytes)===crc);
    if(!name.endsWith('/'))yield [name,bytes];
    else check(!raw);
  }
  check(p===end);
}
export async function checkPack(path,options){
  const root=await lstat(path);
  if(root.isFile()){
    check(root.size<=64*mb);
    return auditResourcePack(zipEntries(await readFile(path)),options);
  }
  check(root.isDirectory());
  const files=[];let total=0,count=0;
  async function walk(prefix,depth){
    check(depth<=48);
    for(const name of await readdir(join(path,prefix))){
      const file=prefix+name,full=join(path,file),st=await lstat(full);
      check(++count<=30000&&safeName(file)&&!st.isSymbolicLink());
      if(st.isDirectory())await walk(file+'/',depth+1);
      else{
        check(st.isFile()&&st.size<=16*mb&&(total+=st.size)<=256*mb);
        files.push([file,await readFile(full)]);
      }
    }
  }
  await walk('',0);
  return auditResourcePack(files,options);
}
