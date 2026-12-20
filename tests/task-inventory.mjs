import {availableActions,buildV2Tools,actionMeta} from '../relay/api-v2.mjs';
import {searchRank} from '../relay/locale.mjs';

export function inventory(handlers,query='',grants=['read','edit','advanced','admin','export','filesystem']){
  const ids=new Set(handlers.map(t=>t.name));
  return buildV2Tools(handlers,grants).flatMap(tool=>
    availableActions(tool.name,ids,grants).flatMap(({name})=>{
      const spec=actionMeta(tool.name,name);
      const targets=spec.targets.filter(t=>ids.has(t));
      if(query&&!searchRank(tool.name,name,targets,query))return [];
      return targets.map(id=>({id,tool,action:name}));
    }));
}
