// Diagnose unmatched references without changing a single UUID or rig.
export function surveyBindings(models,repair){
 const index=new Map();
 for(const {filename,model} of models){
  const pending=[...model.outliner];
  while(pending.length){
   const node=pending.pop();
   if(typeof node!=='object'||!node)continue;
   const key=node.name.toLowerCase();
   if(!index.has(key))index.set(key,[]);
   index.get(key).push({filename,name:node.name,source:model.ysm_recovery.source});
   for(const c of node.children??[])pending.push(c);
  }
 }
 const counts={caseOnly:0,otherRig:0,absent:0,ambiguous:0};
 for(const group of repair.remainingByFile){
  for(const bone of group.bones){
   const matches=index.get(bone.name.toLowerCase())??[];
   const local=matches.filter(m=>m.source===group.model);
   const exact=matches.filter(m=>m.name===bone.name);
   const candidates=local.length?local:exact;
   const reason=candidates.length>1?'ambiguous':local.length?(local[0].name===bone.name?'ambiguous':'caseOnly'):exact.length?'otherRig':'absent';
   counts[reason]+=bone.count;
   bone.reason=reason;
   if(candidates.length)bone.candidates=candidates.slice(0,3).map(({filename,name})=>({filename,name}));
  }
 }
 return counts;
}
