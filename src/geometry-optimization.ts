type Obj=Record<string,any>;

// Only remove byte-equivalent siblings (apart from UUID) in an isolated copy.
// Count both string references and object keys: animator maps use UUID keys.
export function compactSiblings(model:Obj,limit:number){
  const elements=new Map<string,Obj>(),groups=new Map<string,Obj>();
  const references=new Map<string,number>();
  for(const e of model.elements)if(typeof e?.uuid==='string'&&e.uuid){
    elements.set(e.uuid,e);references.set(e.uuid,0);
  }
  for(const g of model.groups??[])if(g?.uuid)groups.set(g.uuid,g);
  function count(s:string){
    if(references.has(s))references.set(s,references.get(s)!+1);
  }
  function scan(value:unknown){
    if(typeof value==='string')count(value);
    else if(Array.isArray(value))for(const v of value)scan(v);
    else if(value&&typeof value==='object')for(const [key,v] of Object.entries(value)){count(key);scan(v);}
  }
  scan(model);
  const removed=new Set<string>(),examples:{keep:string,remove:string}[]=[];
  function walk(nodes:any[]){
    const kept=new Map<string,string>();
    for(const node of nodes){
      if(typeof node!=='string'){
        const group=groups.get(node?.uuid)??node;
        if(Array.isArray(node?.children)&&group.export!==false&&group.visibility!==false&&!group.locked&&
          !/^(hitbox$|shadow$|b_|ob_)/i.test(group.name??''))walk(node.children);
        continue;
      }
      // Exactly one definition and one outliner reference; no group, collection
      // or animation may refer to this ID elsewhere.
      const cube=elements.get(node);
      if(references.get(node)!==2||!cube||(cube.type??'cube')!=='cube'||cube.export===false||
        cube.visibility===false||cube.locked||!cube.faces)continue;
      const {uuid,...fields}=cube;
      const signature=JSON.stringify(fields),keep=kept.get(signature);
      if(!keep){kept.set(signature,uuid);continue;}
      removed.add(uuid);
      if(examples.length<limit)examples.push({keep,remove:uuid});
    }
    if(removed.size){
      let write=0;
      for(const node of nodes)if(!removed.has(node))nodes[write++]=node;
      nodes.length=write;
    }
  }
  walk(model.outliner);
  if(removed.size)model.elements=model.elements.filter((e:Obj)=>!removed.has(e.uuid));
  return {removed:removed.size,examples,omitted:removed.size-examples.length};
}

// Rectangle union via an X sweep and compressed Y intervals. Reused UV regions
// count once, independent of texture resolution and pixel buffer size.
type Rect=[number,number,number,number];
function unionArea(rects:Rect[]){
  if(!rects.length)return 0;
  const ys=[...new Set(rects.flatMap(r=>[r[1],r[3]]))].sort((a,b)=>a-b);
  const index=new Map(ys.map((v,i)=>[v,i]));
  const events=rects.flatMap(([x,y,u,v])=>[
    {x,lo:index.get(y)!,hi:index.get(v)!,delta:1},
    {x:u,lo:index.get(y)!,hi:index.get(v)!,delta:-1}
  ]).sort((a,b)=>a.x-b.x);
  const counts=new Int32Array(ys.length*4),lengths=new Float64Array(ys.length*4);
  function update(node:number,l:number,r:number,e:typeof events[number]){
    if(e.lo<=l&&e.hi>=r)counts[node]+=e.delta;
    else{
      const m=(l+r)>>1;
      if(e.lo<m)update(node*2,l,m,e);
      if(e.hi>m)update(node*2+1,m,r,e);
    }
    lengths[node]=counts[node]?ys[r]-ys[l]:r-l===1?0:lengths[node*2]+lengths[node*2+1];
  }
  let area=0,prev=events[0].x;
  for(const e of events){
    area+=(e.x-prev)*lengths[1];prev=e.x;
    update(1,0,ys.length-1,e);
  }
  return area;
}

export function atlasUsage(){
  const byTexture=new Map<Obj,Rect[]>();
  return {
    add(texture:Obj,uv:number[],w:number,h:number){
      if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)return;
      const [a,b,c,d]=uv;
      const rect:Rect=[Math.max(0,Math.min(a,c)/w),Math.max(0,Math.min(b,d)/h),
        Math.min(1,Math.max(a,c)/w),Math.min(1,Math.max(b,d)/h)];
      if(!byTexture.has(texture))byTexture.set(texture,[]);
      if(rect[0]<rect[2]&&rect[1]<rect[3])byTexture.get(texture)!.push(rect);
    },
    report(textures:Obj[],limit:number){
      const examples=[];
      for(const [slot,t] of textures.entries()){
        const rects=byTexture.get(t);
        if(!rects)continue;
        examples.push({slot,inBoundsFaces:rects.length,coverage:Math.min(1,unionArea(rects))});
        if(examples.length===limit)break;
      }
      return {textures:byTexture.size,examples,omitted:byTexture.size-examples.length};
    }
  };
}
