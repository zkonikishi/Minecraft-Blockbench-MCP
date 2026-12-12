import {qualityPass} from './quality-pass.js';
import {qualityBrief} from './brief-review.js';
type Obj=Record<string,any>;
export {separateCube,intersections} from './studio-collision.js';

export function repairCopy(model:Obj){
  const pass=qualityPass(model,{target:'both',remap_uv:true,limit:3,mirror_x:0,tolerance:.25,
    include_model:true,close_small_loops:true,optimize_geometry:true,deduplicate:true});
  return {model:pass.model!,report:qualityBrief(pass)};
}
