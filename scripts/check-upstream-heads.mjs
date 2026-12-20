// Source checkout only. Check Git refs on demand; no checkout or plug-in execution.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const read=name=>JSON.parse(readFileSync(new URL('../'+name,import.meta.url),'utf8'));
const sources=[...read('upstream-lock.json'),read('vendor/ysmparser/provenance.json')];
const rows=[];
for(const {repository,commit} of sources){
  if(!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(repository)||!/^[a-f0-9]{40}$/.test(commit)) throw Error('Invalid source pin');
  const name=repository.slice('https://github.com/'.length);
  const head=execFileSync('gh',['api','repos/'+name+'/commits/HEAD','--jq','.sha'],
    {encoding:'utf8',timeout:30000,windowsHide:true}).trim();
  if(!/^[a-f0-9]{40}$/.test(head))throw Error('Invalid HEAD for '+name);
  rows.push({name,commit,head,changed:head!==commit});
}
console.log(JSON.stringify(rows,null,2));
if(rows.some(r=>r.changed))process.exitCode=2;
