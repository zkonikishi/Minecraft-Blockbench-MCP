import {z} from './schema.js';
import {zodTool} from './registry.js';
import {design,type Scaffold} from './design.js';
import {rigCopy} from './auto-rig.js';
import {qualityPass} from './quality-pass.js';
import {qualityBrief,engineVariants} from './brief-review.js';
import {loadModel} from './import-tools.js';

const input=z.object({
  prompt:z.string().trim().min(1).max(512),
  name:z.string().regex(/^[a-z][a-z0-9_]{0,63}$/).default('walker'),
  output:z.enum(['preview','open','export']).default('preview'),
  target:z.enum(['both','bettermodel','modelengine']).default('both')
}).strict();

// Explicit, finite vocabulary. No external requests or script evaluation.
export function recipe(prompt:string){
  function pick<T extends string>(rules:Record<T,RegExp>,fallback?:NoInfer<T>){
    const hits=(Object.keys(rules) as T[]).filter(k=>rules[k].test(prompt));
    if(hits.length>1)throw Error('Conflicting design cues: '+hits.join(', '));
    if(!hits.length&&!fallback)throw Error('Specify a biped / quadruped / dragon (双足、四足、龙)');
    return hits[0]??fallback!;
  }
  const archetype=pick({biped:/双足|人形|机器人|\b(?:robot|biped|humanoid)\b/i,
    quadruped:/四足|\bquadruped\b/i,dragon:/龙|龍|\bdragon\b/i});
  const palette=pick({copper:/铜|銅|\bcopper\b/i,moss:/苔|森林|\bmoss\b/i,frost:/冰|霜|\b(?:ice|frost)\b/i},'copper');
  const build=pick({regular:/标准|\bregular\b/i,stocky:/壮|厚重|\bstocky\b/i,slim:/瘦|纤细|\bslim\b/i},'regular');
  const size=pick({large:/大型|巨大|\blarge\b/i,small:/小型|迷你|\bsmall\b/i,normal:/标准大小|\bnormal\b/i},'normal');
  const pace=pick({quick:/快步|快速|\bfast\b/i,slow:/慢步|缓慢|\bslow\b/i,normal:/常速|\bnormal pace\b/i},'normal');
  return {archetype,build,palette,scale:{large:1.5,small:.75,normal:1}[size],
    detail:!/简约|极简|\bsimple\b/i.test(prompt),ticks:{quick:15,slow:30,normal:20}[pace]};
}

export function makeTool(scaffold:Scaffold){
  return zodTool('mc_make_creature','Preset prompt: biped/四足/dragon, copper/moss/frost, stocky/slim, small/large, fast/slow. Preview by default. open creates a NEW tab; export returns audited copies.',input,async args=>{
    const {prompt,name,output,target}=args as z.infer<typeof input>;
    const g=globalThis as any,previous=g.Project;
    const {ticks,...style}=recipe(prompt);
    const built=await design({name,...style,brief:false},scaffold);
    if(!built.model)throw Error('Missing geometry');
    const {model,rig}=await rigCopy(built.model,true,true,true,true,0,true,ticks);
    const pass=qualityPass(model,{target,remap_uv:true,limit:3,mirror_x:0,tolerance:.25,include_model:true,
      close_small_loops:true,optimize_geometry:true,deduplicate:true});
    const ready=pass.model!;
    const result=engineVariants(ready,true,output!=='export',3,undefined,target);
    const ok=pass.after.engine.ok&&result.variants.every(v=>v.report.ok);
    const header={recipe:{...built.summary,walkTicks:ticks},rig,quality:qualityBrief(pass),ok,runtimeVerified:false};
    if(output==='preview')return {...header,variants:result.variants};
    if(!ok)throw Error('Engine checks failed; run preview for details');
    if(output==='export')return {...header,variants:result.variants};
    if(g.Project!==previous)throw Error('Project changed before opening; retry');
    return {...header,opened:loadModel({model:ready,name})};
  },{projectChange:true});
}
