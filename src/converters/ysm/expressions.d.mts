export function resolveParticles(script:string,context?:{
 variables?:Map<string,number>;pivots?:{get(name:string):number[]|null|undefined}
},limit?:number):Array<{offset:number;absolute:boolean;motion?:number[];motionEstimated?:boolean;effect:string|null;position:number[]|null;kind?:'literal'|'computed'|'context'|'pivot';conditional:boolean}>;
export function previewDefaults(scripts:Iterable<string>):Map<string,number>;
export function physicsValue(text:unknown,vars:Map<string,number>,filter:(order:number,id:string,values:number[])=>number):number|null;
