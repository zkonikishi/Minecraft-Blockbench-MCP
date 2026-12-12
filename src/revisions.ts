// Short-lived, per-runtime revisions. Never hold an editor project alive.
export function revisions<T>(){
  const items=new Map<string,T>();
  let owner:WeakRef<object>|undefined;
  return (project:object)=>{
    if(!project)throw Error('Open a project first');
    if(owner?.deref()!==project){items.clear();owner=new WeakRef(project);}
    function check(){
      if((globalThis as any).Project!==project||owner?.deref()!==project)
        throw Error('Project changed during revision capture');
    }
    return {
      get(id:string){
        check();
        const item=items.get(id);
        if(!item)throw Error('Unknown or expired revision for this project; restart without since or at');
        return item;
      },
      put(value:T){
        check();
        const id=Array.from(crypto.getRandomValues(new Uint8Array(8)),hex).join('');
        if(items.size>=3)items.delete(items.keys().next().value!);
        items.set(id,value);
        return id;
      },
      touch(id:string){
        check();
        const item=items.get(id);
        if(item){items.delete(id);items.set(id,item);}
      }
    };
  };
}
const hex=(n:number)=>n.toString(16).padStart(2,'0');
const encoder=new TextEncoder();
export async function fingerprint(text:string){
  if(!globalThis.crypto?.subtle)throw Error('Web Crypto unavailable for incremental reads');
  const digest=await crypto.subtle.digest('SHA-256',encoder.encode(text));
  return Array.from(new Uint8Array(digest),hex).join('');
}
