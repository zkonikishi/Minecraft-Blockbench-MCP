// Bounded parser for the documented expression dialect. Never run model text as JS.
const me=new Set(('anim_time life_time delta_time health max_health ground_speed modified_distance_moved modified_move_speed vertical_speed invulnerable_ticks has_target is_alive is_baby is_enchanted is_fire_immune is_gliding is_in_lava is_in_love is_in_water is_in_water_or_rain is_invisible is_jumping is_leashed is_levitating is_moving is_on_fire is_onfire is_on_ground is_saddled is_silent is_sneaking is_sprinting is_standing is_swimming is_tamed').split(' '));
const bm=new Set('anim_time life_time position position_delta movement_direction ground_speed vertical_speed is_moving is_on_ground has_collision has_gravity is_in_water is_in_lava is_in_water_or_rain head_is_in_water is_swimming is_crawling is_sneaking is_sprinting is_jumping is_wall_climbing is_gliding is_levitating body_y_rotation head_x_rotation head_y_rotation is_riding has_rider has_player_rider ride_body_y_rotation rider_body_y_rotation rider_head_x_rotation rider_head_y_rotation is_alive is_invisible is_silent is_on_fire is_onfire is_fire_immune is_leashed is_baby is_in_love is_sleeping is_sitting is_tamed has_owner is_chested is_saddled has_target blocking is_using_item has_head_gear equipment_count health max_health death_ticks hurt_time item_in_use_duration model_scale is_charged is_ignited is_sheared is_carrying_block is_casting is_elder is_dancing is_playing_dead is_resting is_bribed is_eating is_rolling is_sneezing is_interested is_illager_captain is_stunned is_shield_powered is_transforming is_pregnant is_laying_egg is_croaking is_sniffing is_digging is_searching is_emerging is_roaring is_ram_attacking current_squish_value previous_squish_value swell_amount swelling_dir head_roll_angle tail_angle sit_amount lie_amount roll_counter is_spectator player_level cardinal_facing cardinal_player_facing cardinal_facing_2d'.split(' '));
const indexed=new Set('position position_delta movement_direction head_x_rotation head_y_rotation rider_body_y_rotation rider_head_x_rotation rider_head_y_rotation'.split(' '));
const d=Math.PI/180;
const math=new Map<string,(...a:number[])=>number>(Object.entries({
  sin:(a:number)=>Math.sin(a*d),cos:(a:number)=>Math.cos(a*d),
  asin:(a:number)=>Math.asin(a)/d,acos:(a:number)=>Math.acos(a)/d,atan:(a:number)=>Math.atan(a)/d,
  atan2:(a:number,b:number)=>Math.atan2(a,b)/d,abs:Math.abs,ceil:Math.ceil,floor:Math.floor,
  round:Math.round,trunc:Math.trunc,clamp:(x:number,l:number,h:number)=>Math.max(l,Math.min(x,h)),
  min:Math.min,max:Math.max,mod:(a:number,b:number)=>a%b,pow:Math.pow,sqrt:Math.sqrt,exp:Math.exp,ln:Math.log,
  lerp:(a:number,b:number,t:number)=>a+(b-a)*t,
  lerprotate:(a:number,b:number,t:number)=>{const lo=Math.min(a,b),gap=(Math.max(a,b)-lo)%360;
    return gap>180?lo+gap+(360-gap)*t:lo+gap*t;},
  hermite_blend:(t:number)=>t*t*(3-2*t)
}));
const precedence=new Map(['??','||','&&','== !=','< <= > >=','+ -','* /'].flatMap((s,i)=>s.split(' ').map(op=>[op,i+1] as const)));
type Scalar=number|string;
type State={time:number,values:Record<string,Scalar>,temp:Map<string,Scalar>,shared:Map<string,Scalar>};
type Expr=(ctx:State)=>Scalar|undefined;
function num(x:Scalar|undefined){
  if(typeof x!=='number'||!Number.isFinite(x))throw Error('Expected finite numeric value; supply all inputs');
  return x;
}
function binary(op:string,a:Expr,b:Expr):Expr{
  return c=>{
    const x=a(c);
    if(op==='??')return x??b(c);
    if(op==='&&')return Number(!!num(x)&&!!num(b(c)));
    if(op==='||')return Number(!!num(x)||!!num(b(c)));
    const y=b(c);
    if(op==='==')return +(x===y);
    if(op==='!=')return +(x!==y);
    const l=num(x),r=num(y);
    switch(op){
      case '+':return l+r;case '-':return l-r;case '*':return l*r;case '/':return num(l/r);
      case '<':return +(l<r);case '>':return +(l>r);case '<=':return +(l<=r);case '>=':return +(l>=r);
      default:throw Error('Invalid operator');
    }
  };
}
export function parseMotion(source:string){
  if(source.length>4096)throw Error('Expression too long');
  const lexer=/\s+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*|'[^'\r\n]*'|==|!=|<=|>=|&&|\|\||\?\?|[+\-*/()<>!?:=,;]/gy;
  const tokens:string[]=[];
  while(lexer.lastIndex<source.length){
    const m=lexer.exec(source);
    if(!m||tokens.length>=384)throw Error('Invalid or oversized expression');
    if(m[0].trim())tokens.push(m[0]);
  }
  let pos=0,depth=0,time=false,random=false,shared=false;
  const issues=new Set<string>(),inputs=new Set<string>(),variables=new Set<string>(),stats=new Set<string>();
  const peek=()=>tokens[pos]??'';
  const eat=(s:string)=>peek()===s&&!!(++pos);
  function expect(s:string){if(!eat(s))throw Error('Expected '+s);}
  function args(){
    const a:Expr[]=[];
    if(eat(')'))return a;
    do{a.push(expr());}while(eat(','));
    expect(')');return a;
  }
  function atom():Expr{
    if(eat('(')){const a=expr();expect(')');return a;}
    if(eat('-')){const a=expr(8);return c=>-num(a(c));}
    if(eat('+')){const a=expr(8);return c=>num(a(c));}
    if(eat('!')){const a=expr(8);return c=>+!num(a(c));}
    const token=tokens[pos++];
    if(!token)throw Error('Missing operand');
    if(/^[\d.]/.test(token)){const x=num(Number(token));return ()=>x;}
    if(token.startsWith("'"))return ()=>token.slice(1,-1);
    if(token==='math.pi')return ()=>Math.PI;
    if(token.startsWith('math.')){
      expect('(');const name=token.slice(5),a=args(),fn=math.get(name);
      if(/^(random|die_roll)(_integer)?$/.test(name)){
        if(a.length!==(name.startsWith('die')?3:2))throw Error('Wrong random arity');
        random=true;return ()=>{throw Error('Random values are not reproducible');};
      }
      if(!fn||a.length!==fn.length)throw Error('Unknown math function or wrong arity');
      return c=>num(fn(...a.map(f=>num(f(c)))));
    }
    if(/^(query|q)\.\w+$/.test(token)){
      const name=token.split('.')[1],called=eat('('),params=called?args():[];
      if(!me.has(name)||params.length)issues.add('ME_QUERY_UNKNOWN');
      if(!bm.has(name))issues.add('BM_QUERY_UNKNOWN');
      else if(params.length!==Number(indexed.has(name)))issues.add('BM_QUERY_ARITY');
      if(params.length>1)throw Error('Unexpected query arguments');
      if(name==='anim_time'||name==='life_time'){time=true;issues.add('BM_TIME_COMPILED');return c=>c.time;}
      if(name==='delta_time')return ()=>.05;
      const key='q.'+name;
      inputs.add(key);
      return c=>{
        const k=params.length?key+'.'+num(params[0](c)):key;
        if(!Object.hasOwn(c.values,k))throw Error('Missing query input: '+key);
        return num(c.values[k]);
      };
    }
    if(/^mythic\.(var\.\w+(?:\.(?:[bc]?[xyz]|yaw|pitch|world|biome))?|stat\.\w+)$/.test(token)){
      const [,kind,name]=token.split('.');
      (kind==='var'?variables:stats).add(name);
      inputs.add(token);issues.add('BM_MYTHIC_UNVERIFIED');
      return c=>Object.hasOwn(c.values,token)?c.values[token]:0;
    }
    if(/^(temp|t|variable|v)\.\w+$/.test(token)){
      const local=token.startsWith('t'),key=token.split('.')[1];
      if(!local)shared=true;
      return c=>(local?c.temp:c.shared).get(key);
    }
    throw Error('Unsupported expression identifier');
  }
  function expr(min=0):Expr{
    if(++depth>40)throw Error('Expression too deep');
    let left=atom();
    while((precedence.get(peek())??-1)>=min){
      const op=tokens[pos++];left=binary(op,left,expr(precedence.get(op)!+1));
    }
    if(!min&&eat('?')){
      const test=left,yes=expr();expect(':');const no=expr();
      left=c=>num(test(c))===1?yes(c):no(c);
    }
    depth--;return left;
  }
  const steps:Expr[]=[];
  do{
    if(tokens[pos+1]==='='){
      const dest=peek();
      if(!/^(temp|t|variable|v)\.\w+$/.test(dest))throw Error('Invalid assignment');
      const local=dest.startsWith('t');if(!local)shared=true;
      pos+=2;const value=expr();
      steps.push(c=>{const v=value(c);if(v===undefined)throw Error('Uninitialized variable');
        (local?c.temp:c.shared).set(dest.split('.')[1],v);return v;});
    }else steps.push(expr());
  }while(eat(';')&&peek());
  if(pos!==tokens.length)throw Error('Unexpected token');
  return {issues,inputs,variables,stats,time,random,shared,cost:tokens.length,
    bakeable:!random&&!shared&&!inputs.size&&!issues.has('ME_QUERY_UNKNOWN'),
    sample(time:number,values:Record<string,Scalar>={},memory=new Map<string,Scalar>()){
      const c:State={time,values,temp:new Map(),shared:memory};
      let v:Scalar|undefined;
      for(const step of steps)v=step(c);
      return num(v);
    }};
}
