import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';

const base=process.argv[2];
if(!/^[0-9a-f]{7,64}$/i.test(base??'')) throw Error('Pass a base commit SHA');
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'});
const version=JSON.parse(readFileSync('package.json','utf8')).version;
const before=JSON.parse(git('show',base+':package.json')).version;
if(before!==version){
  const changed=new Set(git('diff','--name-only','-z',base,'--').split('\0'));
  const paths=new Set(['README.md',...readdirSync('.'),...git('ls-tree','--name-only','-z',base).split('\0')]);
  for(const file of [...paths].filter(n=>/^README(?:\.[a-z]{2,3}(?:[-_][a-z0-9]+)*)?\.md$/i.test(n))){
    if(!changed.has(file)) throw Error('Version changed without updating '+file);
    const tokens=readFileSync(file,'utf8').match(/\bv?\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?\b/g)??[];
    if(!tokens.some(v=>v.replace(/^v/,'')===version)) throw Error(file+' does not document '+version);
  }
}
console.log('README version gate passed: '+before+' -> '+version);
