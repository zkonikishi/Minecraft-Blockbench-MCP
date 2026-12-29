import {engineVariants} from './brief-review.js';
import {profileSchema} from './engine-profile.js';
import {z} from './schema.js';

export const productionName=z.string().regex(/^(?!(?:con|prn|aux|nul|com\d|lpt\d)$)[a-z][a-z0-9_]{0,47}$/);
export function productionItem(input:Record<string,any>,name:string,options:unknown,brief:boolean){
  productionName.parse(name);
  if(input?.meta?.model_format!=='free'||!Array.isArray(input.elements)||!input.elements.length||
      !Array.isArray(input.outliner))throw Error('EXPECTED_GENERIC_MODEL');
  const profile=profileSchema.parse(options??{});
  if(profile.adapt?.model_id&&profile.adapt.model_id!==name)throw Error('MODEL_ID_MISMATCH');
  profile.adapt={...profile.adapt,model_id:name};
  return engineVariants(input,true,brief,3,undefined,'both',profile);
}
