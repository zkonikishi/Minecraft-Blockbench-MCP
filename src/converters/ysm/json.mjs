// Some YSM assets use JSONC, trailing commas or literal newlines in tips.
// Keep the original bytes in assets/. Never execute embedded expressions.
export function assetJson(data){
 const text=Buffer.from(data,'base64').toString('utf8').replace(/^\uFEFF/,'');
 try{return JSON.parse(text);}catch{
  const clean=text.replace(/"(?:[^"\\]|\\[\s\S])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
   m=>m.startsWith('"')?m.replace(/[\x00-\x1f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')):' ');
  return JSON.parse(clean.replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g,m=>m===','?'':m));
 }
}
