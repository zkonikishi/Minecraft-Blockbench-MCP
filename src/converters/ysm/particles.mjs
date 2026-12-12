// Parse literal YSM particle positions, never evaluate user-supplied code.
export function particleCalls(text,limit=Infinity){
 const calls=[];
 if(typeof text!=='string'||!text.toLowerCase().includes('particle'))return calls;
 const tokens=/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|\bysm\s*\.\s*(?:abs_)?particle\s*\(\s*/gi;
 const vec=/^\s*,\s*([+.\deE-]+)\s*,\s*([+.\deE-]+)\s*,\s*([+.\deE-]+)\s*(?=,|\))/;
 let hit;
 while(calls.length<limit&&(hit=tokens.exec(text))){
  if(!/^ysm/i.test(hit[0]))continue;
  const args=text.slice(tokens.lastIndex,tokens.lastIndex+1024);
  const arg=/^(?:'([^']*)'|"([^"]*)")/.exec(args);
  const pos=arg?vec.exec(args.slice(arg[0].length)):null;
  const position=pos?pos.slice(1).map(Number):null;
  calls.push({absolute:/abs_particle/i.test(hit[0]),effect:arg?(arg[1]??arg[2]):null,offset:hit.index,
    position:position?.every(Number.isFinite)?position:null});
 }
 return calls;
}
