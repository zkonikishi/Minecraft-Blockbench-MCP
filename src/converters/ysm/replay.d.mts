type Obj=Record<string,any>;
export function replay(controller:Obj,initial:Obj,clips:Obj[],options:Obj):{frames:Array<Obj>;changes:Obj[];blocked:Obj|null;runtimeVerified:false;approximate:true};
