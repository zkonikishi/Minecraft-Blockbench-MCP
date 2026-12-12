// Minimal native geometry fixture. Cancellation deliberately leaves new nodes
// in their registries to exercise the integration's defensive cleanup.
export function installBuildHost(g){
  let serial=0;
  const calls={start:0,finish:0,cancel:0,remove:0,compile:0,updates:0};
  class Node {
    constructor(data){
      this.uuid='id-'+(++serial);this.parent='root';this.origin=[0,0,0];this.rotation=[0,0,0];
      Object.assign(this,data);
    }
    init(){this.constructor.all.push(this);return this;}
    addTo(parent){this.parent=parent;return this;}
    remove(undo){
      if(undo!==false)throw Error('Unexpected nested undo');
      calls.remove++;
      const arr=this.constructor.all;
      arr.splice(arr.indexOf(this),1);
    }
    copy(){const {parent,...fields}=this;return structuredClone(fields);}
  }
  class Group extends Node {static all=[];}
  class Cube extends Node {
    static all=[];
    type='cube';
    faces=Object.fromEntries(['north','south','east','west','up','down'].map(d=>[d,{texture:false,uv:[0,0,1,1]}]));
    extend(data){Object.assign(this,structuredClone(data));}
    mapAutoUV(){}
  }
  const body=new Group({name:'body'}).init();
  const part=new Cube({autouv:1,name:'rim',from:[0,0,0],to:[3,2,3],origin:[1,1,1]}).init().addTo(body);
  const model=()=>{
    const tree=parent=>[...Group.all,...Cube.all].filter(n=>n.parent===parent).map(n=>
      n instanceof Group?{uuid:n.uuid,children:tree(n)}:n.uuid);
    return {name:'demo',meta:{model_format:'free'},resolution:{width:16,height:16},
      textures:[{uuid:'tex',name:'skin'}],elements:Cube.all.map(c=>c.copy()),groups:Group.all.map(c=>c.copy()),
      outliner:tree('root'),animations:[]};
  };
  const undo={
    current_save:null,
    initEdit(aspects){
      if(this.current_save)throw Error('Nested undo');
      calls.start++;
      this.current_save={before:aspects.elements.map(c=>[c,c.copy()])};
    },
    cancelEdit(revert){
      if(!revert||!this.current_save)throw Error('Bad cancellation');
      calls.cancel++;
      for(const [c,copy] of this.current_save.before)Object.assign(c,copy);
      this.current_save=null;
    },
    finishEdit(label,aspects){
      if(!this.current_save)throw Error('Missing undo');
      calls.finish++;calls.label=label;
      calls.elements=aspects.elements.map(n=>n.uuid);calls.groups=aspects.groups.map(n=>n.uuid);
      this.current_save=null;
    }
  };
  const values={Project:{name:'demo',uuid:'project'},Group,Cube,Texture:{all:[{uuid:'tex',name:'skin'}]},
    Format:{id:'free'},Modes:{id:'edit'},Timeline:{playing:false},Undo:undo,Canvas:{updateAll(){calls.updates++;}},
    Codecs:{project:{compile({bitmaps}){if(bitmaps)throw Error('Unexpected bitmap');calls.compile++;return model();}}}};
  const prev=new Map(Object.keys(values).map(k=>[k,Object.getOwnPropertyDescriptor(g,k)]));
  Object.assign(g,values);
  return {body,part,Group,Cube,undo,calls,model,restore(){
    for(const [k,desc] of prev)if(desc)Object.defineProperty(g,k,desc);else delete g[k];
  }};
}

export const example=[
  {kind:'group',name:'lid',parent:'body',origin:[0,2,0]},
  {kind:'cube',name:'panel',parent:'lid',from:[0,2,0],to:[3,3,3],texture:'skin'},
  {kind:'edit',name:'rim',by:[0,-1,0]}
];

// Native cancellation restores the PNG source but deliberately leaves the
// canvas stale, like the Web editor. This fixture never encodes real PNGs.
export function bitmapHost(g,size=16){
  const sheet=g.Texture.all[0],canvas={width:size,height:size};
  const pixels=new Uint8ClampedArray(size*size*4);
  const stats={writes:0,updates:0};
  const ctx={
    canvas,
    createImageData:(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
    getImageData(x,y,w,h){
      const image=this.createImageData(w,h);
      for(let j=0;j<h;j++){
        const at=4*((j+y)*size+x);
        image.data.set(pixels.subarray(at,at+w*4),4*j*w);
      }
      return image;
    },
    putImageData({width:w,height:h,data},x,y){
      stats.writes++;
      for(let j=0;j<h;j++)pixels.set(data.subarray(4*j*w,4*(j+1)*w),4*((j+y)*size+x));
    }
  };
  Object.assign(sheet,{canvas,ctx,width:size,height:size,mode:'bitmap',internal:true,
    source:'before',updateChangesAfterEdit(){this.source='png-'+(++stats.updates);}});
  const undo=g.Undo,init=undo.initEdit,cancel=undo.cancelEdit;
  undo.initEdit=function(aspects){
    init.call(this,aspects);
    if(aspects.bitmap&&aspects.textures?.includes(sheet))this.current_save.source=sheet.source;
  };
  undo.cancelEdit=function(revert){
    const source=this.current_save.source;
    cancel.call(this,revert);
    if(source!==undefined)sheet.source=source;
  };
  return {pixels,stats,sheet};
}
