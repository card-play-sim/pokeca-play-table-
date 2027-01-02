'use strict';

const id = card => card?.id || card?.cardId;
const hp = card => Math.max(0, (card?.hp || 0) - (card?.damage || 0));
const prizes = card => card?.prizeCount ?? 1;
const colorless = type => type === '無色' || type === 'C';
const field = side => [side.active, ...side.bench].filter(Boolean);

// Printed damage is a planning estimate only. Symbol notations ("70×",
// "200+", "250-") and text-only damage are converted to the damage a
// typical midgame board produces, so main-attacker routes are not silently
// dropped by numeric parsing (Number("70×") is NaN). Actual battle damage
// still comes from the reference runtime's exact preview. The estimate is
// derived from the notation and the plan's mechanic class, never from card
// names. Count-based damage uses a typical count. Random damage is
// kept separate from reliable attack power; no coin expectation is added
// to the power used for the opening, development or defensive KO checks.
// damage-estimate-block:start (tests slice this block together with publicWeightedBoard)
const TYPICAL_COUNTS={fieldBasic:3,bothActiveEnergy:4,teamEnergy:5,bothTeamEnergy:8,ownEnergy:3,opponentEnergy:3,
 bench:3,counters:3,hand:4,handSubset:2,prizesTaken:2,opponentEx:2,retreat:1.5,rare:1,field:4,discard:3,default:2};
function typicalCount(metric,overrides){
 const t={...TYPICAL_COUNTS,...(overrides||{})},m=String(metric||'');
 if(m==='fieldBasic')return t.fieldBasic;
 if(m==='bothActiveEnergy')return t.bothActiveEnergy;
 if(m==='bothTeamEnergy')return t.bothTeamEnergy;
 if(/NamedTeamEnergy$/.test(m))return 3;
 if(m==='opponentTeamEnergy')return 3;
 if(/TeamEnergy$/.test(m))return t.teamEnergy;
 if(m==='ownEnergy'||m==='ownAttachedBasicCards')return t.ownEnergy;
 if(m==='opponentEnergy')return t.opponentEnergy;
 if(m==='opponentRetreat')return t.retreat;
 if(/Counters?$/.test(m))return t.counters;
 if(/PrizesTaken$/.test(m))return t.prizesTaken;
 if(/^opponent.*Ex(V)?Count$/.test(m))return t.opponentEx;
 if(/Hand(Trainer|Energy)Count$/.test(m))return t.handSubset;
 if(/Hand$/.test(m))return t.hand;
 if(/Prism|Named|NameContains|TeamName|BenchMega|BenchNamed|BenchNameContains|AttachedSpecial|BenchMaxHp|DiscardNamed|DiscardPrism|DiscardSupporter|DamagedNameContains/.test(m))return t.rare;
 if(/Bench/.test(m))return /StageTwo/.test(m)?1:t.bench;
 if(/Discard/.test(m))return t.discard;
 if(m==='ownPokemon')return t.field;
 return t.default;
}
function subtractTypical(metric,overrides){
 if(metric==='ownCounters')return 2;
 if(metric==='opponentEnergy')return 2;
 return typicalCount(metric,overrides);
}
// Raw damage outcomes, independent of the live RNG. Only coin effects that
// change damage belong here; coins for status/discard do not lower fixed damage.
function coinDamageProfile(attack,counts={}){
 const p=attack?.plan||{},m=p.mechanic;
 const printed=Number.parseInt(attack?.damage,10)||0;
 let base=p.base??printed,unit=p.unit,n=p.flips,amount;
 if(m==='COMBO'||m==='COIN_UNTIL_TAILS_DAMAGE'){
  base=m==='COMBO'?printed:(p.base??0);
  unit=m==='COMBO'?Number(/数×(\d+)ダメージ/.exec(attack.text||'')?.[1]):p.unit;
  if(!(unit>0))return null;
  return {minimum:base,kind:'untilTails',unit,base};
 }
 if(m==='COIN_FAILURE_DAMAGE')return {minimum:0,kind:'finite',outcomes:[[0,.5],[printed,.5]]};
 if(m==='COIN_BONUS_DAMAGE'){n=1;amount=k=>base+(k?p.bonus:0);}
 else if(m==='FIXED_COIN_HITS'){base=p.base??0;amount=k=>base+unit*k;}
 else if(m==='MASS_COUNT_COIN_DAMAGE'){
  base=p.base??0;
  if(p.metric!=='fixed')n=counts[p.metric];
  if(!Number.isInteger(n))return {minimum:base+Math.min(0,...(p.bonuses||[])),kind:'unknownCount'};
  amount=k=>base+(p.bonuses?p.bonuses[k]:unit*k);
 }else if(m==='MASS_COIN_OUTCOME'){
  base=p.base??0;
  amount=k=>{const met=p.when==='all'?k===n:p.when==='none'?k===0:k>=p.threshold;
   return p.failOnTails&&!met?0:base+(p.unit||0)*k+(met?(p.bonus||0):0);};
 }else if(m==='ATTACK_ATTACHED_ENERGY_COINS'){
  base=0;n=counts.ownEnergy;
  if(!Number.isInteger(n))return {minimum:0,kind:'unknownCount'};
  amount=k=>unit*k;
 }else if(m==='ATTACK_COIN_PER_TARGET'){
  return {minimum:0,kind:'finite',outcomes:[[0,.5],[p.amount,.5]]};
 }else return null;
 if(!Number.isInteger(n)||n<0||n>120)return null;
 const outcomes=[];let probability=Math.pow(.5,n);
 for(let k=0;k<=n;k++){
  const d=amount(k);if(!Number.isFinite(d))return null;
  outcomes.push([Math.max(0,d),probability]);probability*= (n-k)/(k+1);
 }
 return {minimum:Math.min(...outcomes.map(x=>x[0])),kind:'finite',outcomes};
}
// Conditional coin chance is never a deterministic KO or development score.
// The optional transformation applies public weakness/resistance when relevant.
function coinDamageChance(profile,threshold,transform=x=>x){
 if(!profile||!Number.isFinite(threshold))return null;
 if(profile.kind==='finite')return Math.min(1,profile.outcomes.reduce((sum,[d,p])=>sum+(transform(d)>=threshold?p:0),0));
 if(profile.kind==='untilTails'){
  for(let k=0;k<=512;k++)if(transform(profile.base+k*profile.unit)>=threshold)return Math.pow(.5,k);
  return 0;
 }
 return null;
}
function chanceOnlyAttack(estimate){
 const coin=estimate?.coin;
 return Boolean(estimate?.chanceOnly||estimate?.damage===0&&coin&&
  (coin.kind==='unknownCount'||coin.kind==='untilTails'&&coin.unit>0||coin.outcomes?.some(([damage])=>damage>0)));
}
const estimateCache=new WeakMap();
function printedDamageEstimate(attack,options={}){
 if(!attack||typeof attack!=='object')return {damage:0,kind:'none',base:0};
 if(Number.isFinite(attack.damage)&&attack.damageKind)return {damage:attack.damage,kind:attack.damageKind,base:attack.damage};
 // Actual board counts (audit H6): a caller that knows the live board
 // passes options.counts (metric name -> actual count, built by
 // boardScaledCounts) and options.selfCounters (damage counters on the
 // attacker). A count that is present replaces the fixed typical for
 // that metric; anything absent keeps the typical exactly as before,
 // and with neither option the result is unchanged from the historical
 // typical-only estimate (and stays cacheable).
 const counts=options.counts&&typeof options.counts==='object'?options.counts:null;
 const actual=metric=>counts&&Number.isFinite(counts[metric])?counts[metric]:undefined;
 const selfCounters=Number.isFinite(options.selfCounters)?options.selfCounters:
  (counts&&Number.isFinite(counts.selfCounters)?counts.selfCounters:undefined);
 const cacheable=!options.typical&&!counts&&selfCounters===undefined;
 if(cacheable&&estimateCache.has(attack))return estimateCache.get(attack);
 const plan=attack.plan||{},text=String(attack.text||'');
 const raw=attack.damage==null?'':String(attack.damage).normalize('NFKC').replace(/[−－]/g,'-').trim();
 const parsed=/^(\d+)([×x+\-])?$/.exec(raw);
 const cap=v=>Math.max(0,Math.min(350,Math.round(v)));
 const typical=metric=>{const a=actual(metric);return a!==undefined?a:typicalCount(metric,options.typical);};
 const subTypical=metric=>{const a=actual(metric);return a!==undefined?a:subtractTypical(metric,options.typical);};
 const benchFor=side=>side==='opponent'?(actual('benchOpponent')??3):(actual('benchOwn')??3);
 const textScaled=()=>{
  const s=/数×(\d+)ダメージ/.exec(text);if(!s)return null;
  const unit=Number(s[1]);
  const count=/おたがいのベンチ/.test(text)?(actual('bothBench')??6):/ベンチ/.test(text)?(actual('benchOwn')??3):/ダメカン/.test(text)?3:/エネルギー/.test(text)?3:/ポケモンex/.test(text)?2:2;
  return unit*count;
 };
 const textFixed=()=>{const s=/(\d+)ダメージ/.exec(text);return s?Number(s[1]):null;};
 let result;
 if(!parsed||Number(parsed[1])===0){
  // Text-only damage (blank or printed 0): only when the plan deals damage.
  result={damage:0,kind:parsed?'fixed':'none',base:0};
  if(plan.commands?.includes('DAMAGE')){
   if(plan.mechanic==='ATTACK_ZONE_DISCARD_DAMAGE'&&Number.isFinite(plan.unit))
    result={damage:cap(plan.unit*Math.min(plan.limit??2,2)),kind:'null-fixed',base:0};
   const scaled=result.damage?null:textScaled();
   if(scaled!=null)result={damage:cap(scaled),kind:'null-fixed',base:0};
   else{const fixed=textFixed();if(fixed!=null)result={damage:cap(fixed),kind:'null-fixed',base:0};}
  }
 }else{
  const base=Number(parsed[1]),sign=parsed[2]||'',unit=Number.isFinite(plan.unit)?plan.unit:null,mech=plan.mechanic||'';
  if(!sign)result={damage:cap(base),kind:'fixed',base};
  else if(sign==='-'){
   const sub=unit!=null?unit*subTypical(plan.metric):base*0.3;
   result={damage:cap(base-sub),kind:'minus',base};
  }else if(sign==='+'){
   let add=0;
   if(Array.isArray(plan.bonuses)&&Number.isFinite(plan.flips)){
    const n=plan.flips;
    for(let k=0;k<=n;k++){let c=1;for(let i=0;i<k;i++)c=c*(n-i)/(i+1);add+=c*Math.pow(.5,n)*(plan.bonuses[k]||0);}
   }else if(Number.isFinite(plan.bonus))add=plan.bonus*0.5;
   else if(mech==='ATTACK_STATUS_BONUS_DAMAGE'&&Number.isFinite(plan.statusUnit))add=plan.statusUnit*0.5;
   else if(mech==='ATTACK_NAMED_SUPPORTER_REVEAL_BONUS'&&unit!=null)add=unit*0.3;
   else if(mech==='SELF_COUNTER_DAMAGE')add=(plan.perCounter??unit??0)*(selfCounters??2);
   else if(mech==='FIXED_COIN_HITS'&&unit!=null)add=unit*(plan.flips||1)*0.5;
   else if(mech==='COIN_UNTIL_TAILS_DAMAGE'&&unit!=null)add=unit;
   else if(mech==='BENCH_COUNT_DAMAGE'&&unit!=null)add=unit*benchFor(plan.side);
   else if(mech==='MASS_MILL_COUNT_DAMAGE'&&unit!=null)add=unit*0.75;
   else if(mech==='ATTACK_DISCARD_BENCH_ENERGY_BONUS'&&unit!=null)add=unit*Math.min(plan.maxDiscard??2,2)*0.75;
   else if(mech==='ATTACK_PREVIOUS_PRIZE_BONUS'&&unit!=null)add=unit*0.7;
   else if(mech==='ATTACK_PRIOR_DAMAGE_BONUS')add=60;
   else if(mech==='ATTACK_ZONE_DISCARD_DAMAGE'&&unit!=null)add=plan.mode==='optionalDeckTop'?unit*Math.min(plan.limit??10,10)*0.7:unit*Math.min(plan.limit??2,2);
   else if(unit!=null)add=unit*typical(plan.metric);
   else if(mech==='MOON_RONDO')add=textScaled()??0;
   else if(mech==='COMBO'){const s=/数×(\d+)ダメージ追加/.exec(text);add=s?Number(s[1]):0;}
   else{const s=textScaled();if(s!=null)add=s;else{const f=/(\d+)ダメージ追加/.exec(text);add=f?Number(f[1])*0.5:0;}}
   result={damage:cap(base+add),kind:'plus',base};
  }else{
   let value;
   if(mech==='FIXED_COIN_HITS'&&unit!=null)value=unit*(plan.flips||1)*0.5;
   else if(mech==='COIN_UNTIL_TAILS_DAMAGE'&&unit!=null)value=unit;
   else if(mech==='MASS_COIN_OUTCOME'&&unit!=null)value=unit*(plan.flips||1)*0.5;
   else if(mech==='MASS_COUNT_COIN_DAMAGE'&&unit!=null)value=unit*typical(plan.metric)*0.5;
   else if(mech==='ATTACK_ATTACHED_ENERGY_COINS'&&unit!=null)value=unit*((attack.cost?.length||0)+1)*0.5;
   else if(mech==='ATTACK_DISCARD_FIELD_BASIC'&&unit!=null)value=unit*typical('fieldBasic');
   else if(mech==='MASS_ENERGY_COUNT_DISCARD'&&unit!=null)value=unit*Math.min(plan.limit??3,3)*0.85;
   else if(mech==='SELF_COUNTER_DAMAGE')value=(plan.perCounter??unit??base)*(selfCounters??2);
   else if(mech==='ATTACK_STATUS_BONUS_DAMAGE'&&Number.isFinite(plan.statusUnit))value=plan.statusUnit*0.5;
   else if(mech==='ATTACK_ZONE_DISCARD_DAMAGE'&&unit!=null)value=unit*(plan.mode==='optionalNamedSupporterDamage'?1:Math.min(plan.limit??2,2));
   else if(mech==='ATTACK_TAKEN_PRIZES_DAMAGE'&&unit!=null)value=unit*2;
   else if(mech==='MASS_MILL_COUNT_DAMAGE'&&unit!=null)value=unit*0.75;
   else if(mech==='ATTACK_RECYCLE_BASIC_ENERGY'&&unit!=null)value=unit*3;
   else if((mech==='ATTACK_BOTTOM_REVEAL_COUNT'||mech==='ATTACK_PRISM_REVEAL_COUNT')&&unit!=null)value=unit;
   else if(mech==='EX_COUNT_DAMAGE')value=textScaled()??base*2;
   else if(mech==='SWITCH_SELF_ATTACK'&&unit!=null)value=unit*3;
   else if(mech==='BENCH_COUNT_DAMAGE'&&unit!=null)value=unit*(plan.side==='opponent'?(actual('benchOpponent')??2):(actual('benchOwn')??2));
   else if(unit!=null)value=unit*typical(plan.metric);
   else value=textScaled()??base*2;
   result={damage:cap(value),kind:'times',base};
  }
 }
 const coin=coinDamageProfile(attack,counts||{});
 if(coin){
  // Retain notation and the probability model, but never let the expected
  // bonus masquerade as reliable damage (including failure-on-tails moves).
  result={...result,damage:cap(coin.minimum),coin};
 }
 if(cacheable)estimateCache.set(attack,result);
 return result;
}
// Heavier attacks start later, so opening line value discounts by cost.
// The 120 main-attacker threshold itself is unchanged.
const estimateCostFactor=cost=>cost<=2?1:cost===3?0.95:cost===4?0.88:0.78;
const attackEstimate=a=>a?.damageKind&&Number.isFinite(a.damage)?{damage:a.damage,kind:a.damageKind,chanceOnly:a.chanceOnly}:printedDamageEstimate(a);
// damage-estimate-block:end

// Actual board counts for count-scaled damage estimates (audit H6).
// printedDamageEstimate otherwise prices count-scaled prints ("50x",
// "70x") from fixed midgame typicals, so an opening board with a
// single Bench Pokemon was priced like a developed one and a counter
// attack on an undamaged attacker like a damaged one. When a caller
// knows the live board, every count that is physically countable from
// the board and the public zones replaces the typical for that print:
// Bench sizes, attached Energy, damage counters, hand sizes (the
// count is public even when the contents are not), Prizes taken,
// field composition and discard contents. "own" is always the
// attacking side and "opponent" the defending side, matching the
// metric names the plan compiler emits. What stays on the typicals,
// deliberately: the contents of a hidden zone (the opponent's hand
// subsets — a full-information caller may pass options.fullInfo), the
// number of cards a player will choose to reveal or discard (a choice,
// not a board fact), name/type-filtered counts whose filter the
// metric alone does not carry, and print-level evaluation with no
// board at all (deck analysis, attackPotential).
function boardScaledCounts(own,opponent,attacker,attack,runtime,options={}){
 if(!own||!attack)return null;
 const plan=attack.plan||{};
 const countersOf=card=>Math.floor((card?.damage||0)/10);
 const unitsOf=card=>{
  if(!card)return null;
  if(runtime?.energyUnits){try{return runtime.energyUnits(card).length;}catch{/* fall through to the physical cards */}}
  return (card.energyCards||[]).length;
 };
 const typedUnitsOf=(card,types)=>{
  if(!card)return null;
  if(runtime?.energyUnits){try{return runtime.energyUnits(card).filter(u=>types.some(t=>u.includes(t))).length;}catch{/* fall through */}}
  return (card.energyCards||[]).filter(e=>!e.isSpecial&&types.includes(e.energyType)).length;
 };
 const handSize=side=>Array.isArray(side?.hand)?side.hand.length:
  (Number.isInteger(side?.handCount)?side.handCount:null);
 const prizesTaken=side=>Number.isFinite(side?.prizes)?Math.max(0,6-side.prizes):
  (Array.isArray(side?.prizeCards)?Math.max(0,6-side.prizeCards.length):null);
 const counts={};
 const put=(key,value)=>{if(Number.isFinite(value))counts[key]=value;};
 // Slots any scaled print may read, independent of its metric.
 if(Array.isArray(own.bench))put('benchOwn',own.bench.length);
 if(Array.isArray(opponent?.bench))put('benchOpponent',opponent.bench.length);
 if(counts.benchOwn!==undefined&&counts.benchOpponent!==undefined)put('bothBench',counts.benchOwn+counts.benchOpponent);
 if(attacker){put('selfCounters',countersOf(attacker));put('ownEnergy',unitsOf(attacker));}
 if(plan.mechanic==='MASS_COUNT_COIN_DAMAGE'){
  if(plan.metric==='opponentBench')put(plan.metric,opponent?.bench?.length);
  if(plan.metric==='ownNamedBoard')put(plan.metric,field(own).filter(c=>String(c.species||c.name||'').includes(plan.name)).length);
  if(plan.metric==='ownTypedEnergy')put(plan.metric,typedUnitsOf(attacker,[plan.type]));
 }
 const metric=plan.metric;
 if(metric){
  const ownField=field(own),oppField=opponent?field(opponent):[];
  const fieldUnits=cards=>cards.reduce((s,c)=>s+(unitsOf(c)??0),0);
  switch(metric){
   case 'ownHand':put(metric,handSize(own));break;
   case 'opponentHand':put(metric,opponent?handSize(opponent):null);break;
   case 'ownPrizesTaken':put(metric,prizesTaken(own));break;
   case 'opponentPrizesTaken':put(metric,opponent?prizesTaken(opponent):null);break;
   case 'ownPokemon':put(metric,ownField.length);break;
   case 'ownBasicCount':put(metric,ownField.filter(c=>!(c.stage>0)).length);break;
   case 'opponentBasicCount':put(metric,oppField.filter(c=>!(c.stage>0)).length);break;
   case 'ownStageOneCount':put(metric,ownField.filter(c=>c.stage===1).length);break;
   case 'ownEvolvedCount':put(metric,ownField.filter(c=>(c.stage||0)>=1).length);break;
   case 'opponentEvolvedCount':put(metric,oppField.filter(c=>(c.stage||0)>=1).length);break;
   case 'ownBenchStageTwoCount':put(metric,(own.bench||[]).filter(c=>c.stage===2).length);break;
   case 'ownDamagedBenchCount':put(metric,(own.bench||[]).filter(c=>(c.damage||0)>0).length);break;
   case 'ownDamagedCount':put(metric,ownField.filter(c=>(c.damage||0)>0).length);break;
   case 'opponentCounters':put(metric,opponent?.active?countersOf(opponent.active):null);break;
   case 'opponentTeamCounters':put(metric,oppField.reduce((s,c)=>s+countersOf(c),0));break;
   case 'ownCounters':put(metric,attacker?countersOf(attacker):null);break;
   case 'ownEnergy':put(metric,attacker?unitsOf(attacker):null);break;
   case 'ownAttachedBasicCards':put(metric,attacker?(attacker.energyCards||[]).filter(e=>!e.isSpecial&&e.energyType).length:null);break;
   case 'opponentEnergy':put(metric,opponent?.active?unitsOf(opponent.active):null);break;
   case 'ownTeamEnergy':{
    const types=[plan.type,plan.secondType].filter(Boolean);
    put(metric,types.length?ownField.reduce((s,c)=>s+(typedUnitsOf(c,types)??0),0):fieldUnits(ownField));
    break;}
   case 'opponentTeamEnergy':put(metric,fieldUnits(oppField));break;
   case 'bothActiveEnergy':{
    const a=unitsOf(own.active),b=opponent?.active?unitsOf(opponent.active):null;
    if(Number.isFinite(a)&&Number.isFinite(b))put(metric,a+b);
    break;}
   case 'bothTeamEnergy':if(opponent)put(metric,fieldUnits(ownField)+fieldUnits(oppField));break;
   case 'ownDiscardEnergy':put(metric,(own.discard||[]).filter(c=>c.kind==='energy').length);break;
   case 'opponentDiscardBasic':put(metric,opponent?(opponent.discard||[]).filter(c=>c.kind==='energy'&&!c.isSpecial&&!c.special&&c.cardType!=='SPECIAL_ENERGY').length:null);break;
   case 'opponentExVCount':put(metric,oppField.filter(c=>prizes(c)>=2).length);break;
   case 'opponentRetreat':put(metric,opponent?.active?retreatCostOf(opponent.active,runtime):null);break;
   case 'opponentHandEnergyCount':
   case 'opponentHandTrainerCount':{
    // The opponent's hand contents are not public information, so the
    // public estimate keeps the typical subset size. A caller with
    // full information (the Pro worker) passes options.fullInfo, and
    // the subset is counted only when every card's kind is known.
    if(options.fullInfo&&Array.isArray(opponent?.hand)&&opponent.hand.every(c=>c&&typeof c.kind==='string')){
     const kind=metric==='opponentHandEnergyCount'?'energy':'trainer';
     put(metric,opponent.hand.filter(c=>c.kind===kind).length);
    }
    break;}
  }
 }
 // ATTACK_DISCARD_FIELD_BASIC reads the 'fieldBasic' slot: basic
 // Energy attached to the attacking side's field. The print lets the
 // player discard any number of them, so the countable board value
 // is the total attached — the ceiling of what the attack converts.
 if(plan.mechanic==='ATTACK_DISCARD_FIELD_BASIC')
  put('fieldBasic',field(own).reduce((s,c)=>s+(c.energyCards||[]).filter(e=>!e.isSpecial&&e.energyType).length,0));
 return Object.keys(counts).length?counts:null;
}
// printedDamageEstimate priced with the live board's actual counts
// wherever they are countable; identical to printedDamageEstimate
// when no count can be determined.
function boardDamageEstimate(own,opponent,attacker,attack,runtime,options){
 const counts=boardScaledCounts(own,opponent,attacker,attack,runtime,options);
 if(!counts)return printedDamageEstimate(attack);
 return printedDamageEstimate(attack,{counts,selfCounters:counts.selfCounters});
}

// Describe the verified effect-command vocabulary independently of tactical
// ranking. A registered composite is not "unknown" merely because it emits
// multiple commands. Dynamic targets/costs are still resolved by the engine.
const PREBATTLE_COMMAND_LABELS=Object.freeze({
 ABILITY_TRIGGER:'特性の発動',ADD_STATE:'状態・継続効果',ADD_TO_HAND:'手札に加える',
 ATTACH_ENERGY:'エネルギー加速・装着',BENCH_FROM_ZONE:'ベンチ展開',COIN_FLIP:'コイントス',
 DAMAGE:'ダメージ',DEVOLVE:'退化',DISCARD:'トラッシュ',DRAW:'ドロー',EVOLVE:'進化',
 FORCE_SWITCH:'相手を呼び出す',HEAL:'回復',MODIFY_ATTACK_COST:'ワザのコスト変更',
 MODIFY_DAMAGE:'ダメージ変更',MODIFY_MAX_HP:'HP変更',MODIFY_RETREAT_COST:'にげるコスト変更',
 MOVE_DAMAGE_COUNTERS:'ダメカン移動',MOVE_ENERGY:'エネルギー移動',PLACE_DAMAGE_COUNTERS:'ダメカン配置',
 PREVENT_DAMAGE:'ダメージ防止',RETURN_TO_DECK:'山札にもどす',RETURN_TO_HAND:'手札にもどす',
 REVEAL:'公開',SEARCH_DECK:'山札検索',SHUFFLE_DECK:'山札を切る',STATUS_CONDITION:'特殊状態',
 SWITCH:'入れ替え',TAKE_PRIZE:'サイド取得'
});
const PREBATTLE_STATE_COMMANDS=new Set(['ABILITY_TRIGGER','ADD_STATE','COIN_FLIP','MODIFY_ATTACK_COST','MODIFY_DAMAGE','MODIFY_MAX_HP','MODIFY_RETREAT_COST','PREVENT_DAMAGE','TAKE_PRIZE']);
function classifyPrebattleEffect(label,e,record,runtime,registrationIssue){
 const note=(category,code,reason,commands=[])=>({label,category,code,reason,commands});
 if(registrationIssue||!record)return note('unknown','unregistered',registrationIssue||'公式印刷版が未登録');
 const p=e.plan;
 if(!p?.mechanic)return note('unknown','unparsed_text','登録済みだが効果文に対応する解析プランがない');
 if(!runtime.connected(p))return note('unknown','unconnected','効果プランはあるが実行処理が未接続');
 const commands=Array.isArray(p.commands)?p.commands:[];
 const unsupported=commands.filter(x=>!Object.hasOwn(PREBATTLE_COMMAND_LABELS,x));
 const known=commands.filter(x=>Object.hasOwn(PREBATTLE_COMMAND_LABELS,x)).map(x=>PREBATTLE_COMMAND_LABELS[x]);
 if(!commands.length||unsupported.length)return note('unknown',commands.length>1?'unknown_composite':'unknown_pattern',
  unsupported.length?(commands.length>1?'複合効果の一部が未解析: ':'未対応の効果パターン: ')+unsupported.join('・'):'効果パターンの定義なし',known);
 const text=String(e.text??record.text??'');
 // Distinguish unknown semantics from registered effects whose condition or
 // amount depends on the live board. Text is verified, not guessed.
 const conditional=commands.some(x=>PREBATTLE_STATE_COMMANDS.has(x))||
  Object.keys(p).some(k=>/^(requires|condition|when|costOverride|selfKnockout|knockout|origin|scope|metric|flips|bonus|unit)/.test(k)&&p[k]!=null&&p[k]!==false)||
  /(?:なら|場合|とき|たび|なければ使えない|使っていた|できない|使えない|コイン|数[×x]|まで選び|までつけ|次の相手の番)/.test(text.replace(/(?:グッズ|サポート|スタジアム|ポケモンのどうぐ)は、自分の番に[^。]*。/g,''));
 return note(conditional?'conditional':'parsed',conditional?'board_condition':commands.length>1?'composite_pattern':'basic_pattern',
  conditional?'効果の種類は解析済み。条件・対象・数量は対戦中に判定':commands.length>1?'基本効果の組み合わせとして解析済み':'基本効果として解析済み',known);
}

// Work exclusively from registered counts. No physical IDs or zone ordering.
// Unregistered print IDs are reported, not silently substituted by name.
function previewDeck(entries) {
 const runtime=require('./pokeca_reference_effect_runtime');
 const cards=entries.flatMap(e=>{
  if(!Number.isInteger(e.count)||e.count<1||e.count>60)throw Error('カード枚数が不正です');
  const key=String(e.referenceOfficialCardId||runtime.catalog.defaultValidationReferences[e.name]||'');
  const r=runtime.referenceRecord(key);
  if(!r||r.deckName!==e.name||r.category!==e.category)return Array(e.count).fill({
   kind:'unregistered',name:e.name,validationReference:{officialCardId:'unregistered:'+key+':'+e.name+':'+e.category},
   registrationIssue:r?'登録された印刷版とカード名・種類が不一致':'公式印刷版が未登録'});
  return Array(e.count).fill({...r.facts,kind:r.category,name:e.name,validationReference:{officialCardId:key,officialName:r.name,set:r.set,cardNumber:r.cardNumber,sourceSha256:r.source.sha256,imageSourceUrl:r.imageSourceUrl,adopted:false},
   attacks:r.attacks,abilities:r.abilities,energyType:r.facts.basicEnergyType||e.name.match(/^基本(.)エネルギー$/)?.[1],isSpecial:r.category==='energy'&&r.mainPlan?.mechanic!=='BASIC_ENERGY'});
 });
 if(cards.length!==60)throw Error('60枚必要です');
 return analyzeDeck(cards,runtime,true);
}

function analyzeDeck(cards,runtime,diagnostics=false){
 const key=c=>String(c.validationReference?.officialCardId??c.officialCardId??c.name);
 const grouped=new Map(),effectAnalysis=[],routeConditions=[],links=new Set(),routes=[],excluded=[];
 for(const c of cards){
  const k=key(c);
  if(!grouped.has(k))grouped.set(k,{card:c,name:c.species||c.name,count:0,roles:new Set()});
  grouped.get(k).count++;
 }
 const rows=[...grouped.values()].sort((a,b)=>key(a.card).localeCompare(key(b.card)));
 const mons=rows.filter(x=>x.card.kind==='pokemon'),energy=cards.filter(c=>c.kind==='energy');
 const flags=[['ドロー',/DRAW/],['検索',/SEARCH_DECK/],['加速',/ATTACH_ENERGY/],['妨害',/LOCK|PREVENT|DISRUPT|OPPONENT|CONFUSION|PARALY|DENY/],['補助',/MOVE_|MODIFY_|BENCH_|COUNTER|SWITCH|EVOLVE|RECOVER/]];
 for(const x of rows){
  const c=x.card,r=runtime.referenceRecord(key(c));
  const effects=c.kind==='pokemon'?[...c.abilities||[],...c.attacks||[]]:[{plan:r?.mainPlan}];
  if(c.registrationIssue){if(diagnostics)effectAnalysis.push(classifyPrebattleEffect(x.name,{},r,runtime,c.registrationIssue));continue;}
  for(const e of effects){
   const p=e.plan,label=x.name+(e.name?'・'+e.name:'');
   const commands=(p?.commands||[]).join(' ');
   const tags=c.kind==='energy'?[]:flags.filter(([,re])=>re.test(commands+' '+(p?.mechanic||''))).map(([role])=>role);
   if(c.abilities?.includes(e)||!['pokemon','energy'].includes(c.kind))tags.push('補助');
   if(/相手の(?:手札|ポケモン|バトルポケモン)[^。]*(?:使えない|トラッシュさせる|特殊状態)/.test(e.text||'')||
      /FORCE_SWITCH|HAND_LOCK|ITEM_LOCK|RETREAT_LOCK/.test(commands+' '+p?.mechanic))tags.push('妨害');
   if(c.kind!=='pokemon'&&/相手の手札|おたがいのプレイヤーは、それぞれ.*手札/.test(r?.text||r?.mainText||''))tags.push('妨害');
   for(const tag of tags)x.roles.add(tag);
   if(diagnostics)effectAnalysis.push(classifyPrebattleEffect(label,e,r,runtime));
  }
 }
 function path(x,seen=[]){
  if(!x||seen.includes(x))return null;
  if(x.card.basic)return [x.name];
  const dive=x.card.abilities?.find(a=>a.plan?.mechanic==='EXCITE_DIVE');
  if(dive&&dive.plan.requiresOpponentStage===undefined){
   const origin=mons.find(y=>y.card.basic&&y.card.prizeCount===3&&y.card.types?.includes('無色'));
   if(origin){links.add(origin.name+' → 特性で'+x.name+'を展開');return [origin.name,x.name];}
  }
  for(const y of mons.filter(y=>y.name===x.card.evolvesFrom)){
   const start=path(y,[...seen,x]);if(start)return [...start,x.name];
  }
  return null;
 }
 const accelerators=mons.filter(x=>path(x)&&x.card.abilities?.some(a=>a.plan?.commands?.includes('ATTACH_ENERGY')&&
  (!a.plan.type||energy.some(e=>e.energyType===a.plan.type))));
 for(const x of mons){
  const c=x.card,line=path(x);
  const units=runtime.energyUnits({...c,energyCards:energy});
  if(line?.length>1&&c.evolvesFrom===line.at(-2))links.add(line.join(' → '));
  for(const a of c.attacks||[]){
   const p=a.plan||{},label=x.name+'・'+a.name;
   if(!line||!Array.isArray(a.cost)||p.costOverride||attackMissing(a.cost,units)){
    excluded.push(label+'（'+(!line?'場に出す経路未確認':p.costOverride?'特殊コスト未確認':'エネ不足 '+(a.cost||[]).join(''))+'）');continue;
   }
   const estimated=printedDamageEstimate(a);
   const chanceOnly=chanceOnlyAttack(estimated);
   let damage=estimated.damage,bonus=0,condition=chanceOnly?'コインの結果次第（確定ダメージなし）':'';
   if(/COPY/.test(p.mechanic)){
    if(p.scope==='publicCopy'&&p.publicScope?.startsWith('own')&&p.publicScope.endsWith('Bench')){
     // Take the required group label from the verified move text.
     const group=a.text?.match(/「([^」]+)」/)?.[1];
     const pool=mons.filter(y=>group&&y.name.startsWith(group)&&path(y)&&(y!==x||y.count>1))
       .flatMap(y=>(y.card.attacks||[]).filter(b=>b.plan&&!/COPY/.test(b.plan.mechanic)).map(b=>({y,b,d:printedDamageEstimate(b).damage})));
     const best=pool.sort((u,v)=>v.d-u.d)[0];
     if(!best){if(diagnostics)routeConditions.push({label,reason:'登録デッキ内のコピー先を特定できない'});continue;}
     condition='ベンチの'+best.y.name+'から '+best.b.name;
     damage=best.d;
     links.add(label+' → '+condition);
    }else if(p.scope==='ownTopPokemon'){
     const pool=mons.flatMap(y=>(y.card.attacks||[]).filter(b=>b.plan&&!/COPY/.test(b.plan.mechanic)).map(b=>({y,b,d:printedDamageEstimate(b).damage})));
     const best=pool.sort((u,v)=>v.d-u.d)[0];
     if(!best){excluded.push(label+'（コピー先なし）');continue;}
     condition='山札上が'+best.y.name+'なら '+best.b.name;
     const expected=new Map();
     for(const v of pool)if(!expected.has(v.y))expected.set(v.y,v.d*v.y.count);
     damage=[...expected.values()].reduce((n,v)=>n+v,0)/60;
     links.add(label+' → '+condition);
    }else{if(diagnostics)routeConditions.push({label,reason:'コピー先は対戦中に判定'});continue;}
   }
   if(p.mechanic==='ATTACK_DISCARD_FIELD_BASIC'){
    const basics=energy.filter(e=>e.energyType&&!e.isSpecial).length;
    if(!basics){excluded.push(label+'（基本エネなし）');continue;}
    for(const y of accelerators)links.add(y.name+'で加速 → '+label+'のトラッシュに使用');
    bonus+=accelerators.length?95:0;
    condition='場の基本エネを消費';
   }
   if(x.roles.has('加速')&&accelerators.includes(x))bonus+=34;
   if(p.commands?.includes('PLACE_DAMAGE_COUNTERS'))bonus+=40;
   if(p.commands?.includes('SEARCH_DECK'))bonus+=35;
   if(p.mechanic==='NO_NEXT_ATTACK')bonus-=45;
   if(x.roles.has('妨害')&&!damage)bonus+=24;
   const score=Math.round(damage*.62+bonus+Math.min(4,x.count)*17-12*a.cost.length-10*(c.prizeCount||1)-6*(line.length-1));
   routes.push({name:x.name,print:key(c),move:a.name,cost:a.cost,line,damage,condition,score,...(chanceOnly?{chanceOnly:true}:{})});
  }
 }
 routes.sort((a,b)=>b.score-a.score);
 const axes=routes.filter(r=>r.damage>0).concat(routes.filter(r=>r.chanceOnly)).filter((r,i,a)=>a.findIndex(t=>t.line[0]===r.line[0])===i);
 const primary=axes[0],second=axes[1];
 const goals=primary?['展開 '+primary.line.join(' → '),'準備 '+(primary.cost.join('・')||'エネ不要')]:['攻撃経路未確認'];
 const draw=rows.filter(x=>x.roles.has('ドロー')||x.roles.has('検索')).sort((a,b)=>b.count-a.count)[0];
 if(draw)goals.push('手札を整える '+draw.name);
 return {primary,second,goals,alternatives:axes.slice(1,4),routes,excluded,links:[...links],unknown:effectAnalysis.filter(x=>x.category==='unknown').map(x=>x.label+'（'+x.reason+'）'),effectAnalysis,routeConditions,
  roles:rows.map(x=>({name:x.name,count:x.count,roles:[...x.roles],energy:x.card.kind==='energy'}))};
}

function planForPlay(input){
 const g=input.observation,own=g?.players?.find(p=>p.id===g.turnPlayer);
 const plan=own?.strategyDeckProfile?.prebattle;
 if(!plan?.noAttack?.length||g.pendingPrizeSelection||g.pendingReferenceChoice)return input;
 const legalActions=input.legalActions.filter(a=>{
  if(a.type!=='attach_energy')return true;
  const target=a.target==='active'?own.active:own.bench[a.target];
  if(!target)return true;
  if(target===own.active&&own.bench.length&&target.retreatCost>0&&
     !input.legalActions.some(m=>m.type==='retreat')&&
     (target.energyCards||[]).length<target.retreatCost)return true;
  return !plan.noAttack.includes(String(target.validationReference?.officialCardId??target.officialCardId));
 });
 return legalActions.length&&legalActions.length!==input.legalActions.length?{...input,legalActions}:input;
}


function deckProfile(cards) {
  let analysis;
  if(cards.length===60&&cards.every(c=>c.validationReference?.officialCardId)){
    analysis=analyzeDeck(cards,require('./pokeca_reference_effect_runtime'));
    cards=cards.map(c=>c.kind!=='pokemon'?c:{...c,attacks:(c.attacks||[]).filter(a=>analysis.routes.some(r=>r.print===String(c.validationReference.officialCardId)&&r.move===a.name))});
  }

  const profile = { size: cards.length, basics: 0, evolutions: 0, fastBasics: 0, energyCount: 0, energy: {}, evolutionLines: {}, attackRoutes: [], planningRoutes: [], pokemonCopies: {}, openingRoles: {counter:0,checkup:0,control:0} };
  for (const card of cards) {
    if (card.kind === 'energy') {
      profile.energyCount++;
      if (card.energyType) profile.energy[card.energyType] = (profile.energy[card.energyType] || 0) + 1;
    }
    if (card.kind !== 'pokemon') continue;
    const species=card.species||card.name;
    if(species)profile.pokemonCopies[species]=(profile.pokemonCopies[species]||0)+1;
    if(card.abilities?.some(a=>a.plan?.mechanic==='ADRENA_BRAIN'&&!a.plan.ownRocket))profile.openingRoles.counter++;
    if(card.abilities?.some(a=>a.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'))profile.openingRoles.checkup++;
    if(card.attacks?.some(a=>a.plan?.mechanic==='RETREAT_LOCK_ATTACK'&&a.cost?.length===1))profile.openingRoles.control++;
    const route={name:card.species||card.name,from:card.evolvesFrom||null,stage:card.stage??(card.basic?0:1),
      tera:card.teraBenchProtection===true,attacks:(card.attacks||[]).filter(a=>Array.isArray(a.cost)&&a.cost.length<=5&&printedDamageEstimate(a).damage>=120&&!a.plan?.costOverride).map(a=>{const e=printedDamageEstimate(a);return {cost:[...a.cost],damage:e.damage,damageKind:e.kind};})};
    if(route.name&&!profile.attackRoutes.some(x=>JSON.stringify(x)===JSON.stringify(route)))profile.attackRoutes.push(route);
    const planning={name:route.name,from:route.from,stage:route.stage,attacks:(card.attacks||[]).filter(a=>Array.isArray(a.cost)&&a.cost.length<=5&&(printedDamageEstimate(a).damage>0||chanceOnlyAttack(printedDamageEstimate(a)))&&!a.plan?.costOverride).map(a=>{const e=printedDamageEstimate(a);return {cost:[...a.cost],damage:e.damage,damageKind:e.kind,...(chanceOnlyAttack(e)?{chanceOnly:true}:{}),...(a.plan?.mechanic?{plan:{mechanic:a.plan.mechanic}}:{})};})};
    if(planning.name&&!profile.planningRoutes.some(x=>JSON.stringify(x)===JSON.stringify(planning)))profile.planningRoutes.push(planning);
    if (card.basic) {
      profile.basics++;
      if (card.attacks?.some(a => Array.isArray(a.cost) && a.cost.length <= 1 && printedDamageEstimate(a).damage > 0)) profile.fastBasics++;
    } else if (card.evolvesFrom) {
      profile.evolutions++;
      profile.evolutionLines[card.evolvesFrom] = (profile.evolutionLines[card.evolvesFrom] || 0) + 1;
    }
  }
  const counts=new Map();
  for(const c of cards){
    const print=String(c.validationReference?.officialCardId??c.officialCardId??'');
    if(!print)continue;
    if(!counts.has(print))counts.set(print,{print,kind:c.kind,name:c.species||c.name,basic:!!c.basic,
      from:c.evolvesFrom,energyType:c.energyType,hp:c.hp,power:Math.max(0,...(c.attacks||[]).map(a=>printedDamageEstimate(a).damage)),count:0});
    counts.get(print).count++;
  }
  if(cards.length===60&&[...counts.values()].reduce((n,c)=>n+c.count,0)===60)
    profile.inventory=[...counts.values()].sort((a,b)=>a.print.localeCompare(b.print));
  if(analysis){
    const noAttack=[],blocked=[];
    for(const c of cards.filter(c=>c.kind==='pokemon')){
      const k=String(c.validationReference.officialCardId);
      if(c.attacks.length||blocked.includes(k))continue;
      blocked.push(k);
      if(!profile.evolutionLines[c.species||c.name]&&!(c.abilities||[]).some(a=>
        /ENERGY|COUNTER|ATTACH|ADRENA/.test(a.plan?.mechanic||'')||/このポケモンに.{0,14}エネルギー/.test(a.text||'')))noAttack.push(k);
    }
    const moves={};
    for(const c of cards){
      if(c.kind!=='pokemon')continue;
      const k=String(c.validationReference.officialCardId);
      if(!c.attacks.length||c.attacks.length!==require('./pokeca_reference_effect_runtime').referenceRecord(k).attacks.length)moves[k]=c.attacks.map(a=>a.name);
    }
    profile.prebattle={primary:analysis.primary?.name,second:analysis.second?.name,noAttack,moves};
  }
  return profile;
}

// An ability whose verified text fires when the card is played from
// hand to the Bench (the runtime's abilityOrigin entry rule) is a
// hand-entry trigger: it is spent by setup placement and is never a
// Bench job. Detection reads the ability text and plan signals only.
function entryAbility(a){
 return String(a?.text||'').replace(/\s+/g,'').includes('このカードを手札からベンチに出したとき')
  ||String(a?.plan?.mechanic||'').startsWith('ABILITY_ENTRY')||/_ENTRY$/.test(String(a?.plan?.mechanic||''))
  ||a?.plan?.fromHand===true||a?.plan?.trigger==='PLAY_FROM_HAND';
}

// Opening roles are derived from card data and the registered deck profile,
// never from card names. An ability whose verified text fires when the card
// is played from hand to the Bench (the runtime's abilityOrigin entry rule)
// loses that trigger if the card is placed during setup, so such basics stay
// in hand unless no other Basic can start.
function openingRole(c,profile){
 const name=c.species||c.name;
 const abilities=c.abilities||[];
 const entry=abilities.some(entryAbility);
 const activeEntry=abilities.some(a=>a.plan?.origin==='activeEntry'||a.plan?.origin==='namedActiveEntry');
 const plans=abilities.map(a=>a.plan).filter(Boolean);
 const support=abilities.some(a=>benchAbilityPlan(a));
 // Best attack damage reachable from this Basic through its evolution line
 // (itself plus up to two evolution steps) in the registered deck.
 const routes=[...(profile.planningRoutes||[]),...(profile.attackRoutes||[])];
 // Line value uses the damage estimate discounted by attack cost, so a
 // conditional or heavy attack does not outrank a reliable main line.
 const factored=a=>Math.round(attackEstimate(a).damage*estimateCostFactor(a.cost?.length??0));
 const damageOf=n=>Math.max(0,...routes.filter(r=>r.name===n).flatMap(r=>(r.attacks||[]).map(factored)));
 let lineDamage=damageOf(name);
 const next=[...new Set(routes.filter(r=>r.from===name).map(r=>r.name))];
 for(const n of next)lineDamage=Math.max(lineDamage,damageOf(n));
 for(const n of next)for(const m of routes.filter(r=>r.from===n))lineDamage=Math.max(lineDamage,damageOf(m.name));
 // Rank the line against the deck's strongest line and its copy investment,
 // so a draw-engine line does not outrank the main attacker line as starter.
 const deckBest=Math.max(0,...routes.flatMap(r=>(r.attacks||[]).map(factored)));
 const evolutions=profile.evolutionLines?.[name]||0;
 const lineScore=lineDamage>=120?18+(deckBest?12*lineDamage/deckBest:0)+2*Math.min(6,evolutions)
  :lineDamage>0?14*lineDamage/120+2*Math.min(6,evolutions):0;
 const reactive=plans.some(reactiveAbilityPlan);
 const reachable=new Set([name,...next,...next.flatMap(n=>routes.filter(r=>r.from===n).map(r=>r.name))]);
 const primaryLine=!!profile.prebattle?.primary&&reachable.has(profile.prebattle.primary);
 const secondaryLine=!!profile.prebattle?.second&&reachable.has(profile.prebattle.second);
 const planAttacker=profile.prebattle?.primary===name||profile.prebattle?.second===name;
 return {entry,activeEntry,support,reactive,planAttacker,primaryLine,secondaryLine,lineDamage,lineScore,strongLine:lineDamage>=120,anyLine:lineDamage>0,
  evolutions,prize:c.prizeCount??1};
}

function chooseOpeningPlacement(hand,profile,goingFirst,activeAllowed=c=>c.kind==='pokemon'&&c.basic===true){
 const name=c=>c.species||c.name;
 const plans=c=>(c.abilities||[]).map(a=>a.plan).filter(Boolean);
 const supply=profile.energy||{};
 const roles=new Map(hand.map(c=>[c,openingRole(c,profile)]));
 const role=c=>roles.get(c);
 const copies=c=>role(c).evolutions;
 const leads=c=>role(c).strongLine;
 const lock=c=>(c.attacks||[]).some(a=>a.plan?.mechanic==='ITEM_LOCK'&&a.cost?.length===0);
 const quick=c=>Math.max(0,...(c.attacks||[]).filter(a=>Array.isArray(a.cost)&&a.cost.length<=1&&a.cost.every(t=>t==='C'||t==='無色'||hand.some(e=>e.kind==='energy'&&!e.isSpecial&&e.energyType===t))).map(a=>printedDamageEstimate(a).damage));
 const counter=c=>plans(c).some(p=>p.mechanic==='ADRENA_BRAIN'&&!p.ownRocket);
 // An activated Ability whose work is moving damage counters has no
 // job at setup: no Pokemon on either side carries damage counters
 // yet, and the holder must still receive its Energy before it can
 // act at all. The role is deferred and situational — it starts once
 // damage and Energy exist, and the card can still be benched from
 // hand on the first turn, before any attack can land — so setup
 // placement neither scores it as a job nor spends it as the reserve
 // body. (During a turn the counter paths price it once its
 // preconditions can actually be met.)
 const deferredCounter=c=>plans(c).some(p=>(p.commands||[]).includes('MOVE_DAMAGE_COUNTERS')&&!p.ownRocket);
 const control=c=>(c.attacks||[]).some(a=>a.plan?.mechanic==='RETREAT_LOCK_ATTACK'&&a.cost?.length===1);
 const counterEngine=(profile.openingRoles?.counter||0)>0&&((profile.openingRoles?.checkup||0)>0||(profile.openingRoles?.control||0)>0);
 const repeat=c=>plans(c).some(p=>['RECON','DASH','HAND_LIMIT_DRAW_ABILITY','ABILITY_DRAW_CARDS'].includes(p.mechanic));
 const shield=c=>plans(c).some(p=>p.mechanic==='BENCH_NON_RULE_PROTECTION');
 const entry=c=>role(c).entry;
 const usefulEvolution=c=>hand.some(x=>x.kind==='pokemon'&&x.evolvesFrom===name(c));
 const prize=c=>role(c).prize;
 // The Active spot goes to a one-prize main-line Basic that can evolve and
 // attack early. Two-prize Basics, support engines, and hand-entry triggers
 // are worth more alive on the Bench or still in hand than exposed first.
 const activeScore=c=>{
  const r=role(c);
  let s=Math.min(c.hp||0,220)*0.10-(r.prize-1)*55;
  s+=r.lineScore+(r.primaryLine?14:0);
  if(usefulEvolution(c))s+=5;
  if(r.entry)s-=70;
  if(r.activeEntry)s-=45;
  if(r.support)s-=25;
  s-=(c.retreatCost||0)*5;
  // A free item-lock attacker wants the Active spot going second (it locks
  // on the first turn) and still leads going first, where the lock lands on
  // the second turn before the opponent's setup completes; the going-first
  // bonus is smaller because the lock cannot fire on turn one.
  if(lock(c))s+=goingFirst?44:90;
  else if(!goingFirst)s+=Math.min(40,quick(c)*0.5);
  return s;
 };
 const active=hand.filter(activeAllowed).sort((a,b)=>activeScore(b)-activeScore(a)||role(b).lineDamage-role(a).lineDamage||role(a).prize-role(b).prize||(b.hp||0)-(a.hp||0))[0];
 if(!active)return null;
 const remaining=hand.filter(c=>c!==active&&c.kind==='pokemon'&&c.basic===true);
 const selected=[], count=c=>[active,...selected].filter(x=>name(x)===name(c)).length;
 function score(c){
  const r=role(c),n=count(c),evolution=copies(c),main=leads(c);
  // Setup placement never triggers a hand-entry ability, and the Basic can
  // still be benched from hand on the first turn before the opponent's first
  // attack, so entry Basics are never placed during setup.
  if(r.entry)return -1000;
  // A Basic earns a placement score only when it has a job in the opening:
  // an evolution line to develop, the deck plan's attacker, a Bench
  // ability that works now, or a disruption / quick attack to threaten
  // with. A reactive ability whose condition cannot be met yet is not a
  // job, and neither is a deferred counter-transfer ability: no damage
  // counters exist at setup for it to move. A jobless Basic keeps only
  // the fixed prize liability of being benched at all, so it stays in
  // hand; the reserve fallback below still keeps a plain body when
  // nothing with a job is available.
  // (The plan's second-axis label does not rescue a reactive card: the
  // deck analysis names the strongest remaining route, which can be a
  // support print whose real role is its currently dead ability.)
  const job=evolution>0||hand.some(h=>h.kind==='pokemon'&&h.evolvesFrom===name(c))||main||(r.planAttacker&&!r.reactive)||repeat(c)||control(c)||lock(c)||shield(c)||quick(c)>=50;
  if(!job)return -(prize(c)-1)*JOBLESS_BENCH_LIABILITY;
  let s=0;
  if(evolution){
   const primaryCovered=[active,...selected].some(x=>role(x).primaryLine);
   // Distinct win lines come before a surplus second-axis Basic. A
   // ready place for the main line and one reserve are still preserved.
   const surplusSecondary=r.secondaryLine&&!r.primaryLine&&primaryCovered&&n>0&&!usefulEvolution(c);
   s=Math.max(s,n===0?(main?85:64)+(r.primaryLine?12:0)+(usefulEvolution(c)?12:0):
    n===1&&evolution>=2&&!surplusSecondary?(main?72:48):0);
  }
  if(!evolution&&main)s=Math.max(s,n===0?72:n===1?54:0);
  if(!evolution&&!main&&r.lineDamage>=60)s=Math.max(s,n===0?66:n===1?40:0);
  if(counter(c))s=Math.max(s,n===0?(counterEngine?76:68):n===1&&(supply['悪']||0)>=2?(counterEngine?74:57):0);
  if(control(c)&&counterEngine&&!n)s=Math.max(s,74);
  // An uncovered necessary line in the opening hand is exposed to future
  // hand disruption. Secure it without treating all duplicate basics as useful.
  if(!n&&(evolution||repeat(c)||counter(c)&&counterEngine)&&hand.filter(x=>name(x)===name(c)).length===1)s+=6;
  if(repeat(c))s=Math.max(s,n===0?76:0);
  if(lock(c)&&!n)s=Math.max(s,goingFirst?40:33);
  if(quick(c)>=50&&!n)s=Math.max(s,50);
   if(shield(c)&&!main&&!evolution)s-=85;
  if(prize(c)>1&&!main&&!evolution&&!repeat(c))s-=18;
  return s;
 }
 while(selected.length<5&&remaining.length){
  const ranked=remaining.map(c=>({c,s:score(c)})).sort((a,b)=>b.s-a.s);
  const best=ranked[0];
  if(best.s<45&&selected.length)break;
  // An unused hand-entry effect may require a slot next turn. Only an
  // especially valuable development line may displace that reservation.
  const reservedEntry=remaining.some(c=>entry(c)&&c!==best.c);
  if(selected.length===4&&best.s<(reservedEntry?86:72))break;
  if(best.s<45&&!selected.length){
   // Keep a reserve against an opening knockout, even without a mature role.
   // The reserve is a plain body only. Entry Basics stay in hand (they can
   // be benched with their trigger on the first turn), and so do reactive
   // Basics and deferred counter-transfer Basics: their value is their
   // timing, they can equally be benched from hand on the first turn —
   // before the opponent's first attack can land — and spending one as
   // the reserve body throws that timing away for no extra safety.
   const reserves=ranked.filter(x=>!entry(x.c)&&!role(x.c).reactive&&!deferredCounter(x.c));
   if(!reserves.length)break;
   reserves.sort((a,b)=>(prize(a.c)-prize(b.c))||(b.c.hp||0)-(a.c.hp||0));
   const chosen=reserves[0].c;selected.push(chosen);remaining.splice(remaining.indexOf(chosen),1);
   continue;
  }
  const chosen=ranked[0].c;selected.push(chosen);remaining.splice(remaining.indexOf(chosen),1);
 }
 return {activeId:active.id||active.cardId,benchIds:selected.map(c=>c.id||c.cardId)};
}

// Apply the role-based opening choice to a freshly created side whose Bench
// is still empty (Active plus six hand cards). Used by match adapters that
// create games through the generic setup helper instead of the reference
// adapter. Returns false and leaves the side untouched when the choice
// cannot be validated.
function applyOpeningPlacement(side,deckCards,goingFirst,drawnCardIds=[]){
 if(!side?.active||side.bench?.length||!Array.isArray(side.hand)||!Array.isArray(deckCards))return false;
 // A side that went first already holds its first turn-start draw; placement
 // is decided from the original seven opening cards only.
 const drawn=new Set(drawnCardIds);
 const openingHand=side.hand.filter(c=>!drawn.has(c.id));
 if(openingHand.length!==6)return false;
 const flat=c=>c.kind==='pokemon'&&c.facts?{...c,...c.facts}:c;
 const seven=[side.active,...openingHand].map(flat);
 const activeAllowed=c=>c.kind==='pokemon'&&(c.basic===true||(c.abilities||[]).some(a=>a.plan?.mechanic==='PASSIVE_OPENING_ACTIVE_EXCEPTION'));
 const choice=chooseOpeningPlacement(seven,deckProfile(deckCards.map(flat)),goingFirst,activeAllowed);
 if(!choice)return false;
 const byId=new Map(seven.map(c=>[c.id,c]));
 const active=byId.get(choice.activeId),bench=choice.benchIds.map(id=>byId.get(id));
 if(!active||!activeAllowed(active)||bench.length>5||bench.some(c=>!c||c.kind!=='pokemon'||c.basic!==true))return false;
 const ids=new Set([active.id,...bench.map(c=>c.id)]);
 if(ids.size!==bench.length+1)return false;
 const original=new Map([side.active,...side.hand].map(c=>[c.id,c]));
 const asPokemon=c=>({...original.get(c.id),cardId:c.id,damage:0,enteredTurn:0,energyCards:[],energies:[]});
 side.active=asPokemon(active);side.bench=bench.map(asPokemon);
 side.hand=[...seven.filter(c=>!ids.has(c.id)).map(c=>original.get(c.id)),...side.hand.filter(c=>drawn.has(c.id))];
 return true;
}

// Rank concrete own-board routes rather than assigning a fixed role to a
// species. Committed stages and energy make a route more valuable; a KO
// removes it automatically. Unseen stages are possibilities, not draws.
// A passive mobility/draw role can attack too. Require a credible typed
// payment before reserving the colourless slot on a support Pokemon.
function passiveSupport(c,runtime){
 return cardPlans(c,runtime).some(p=>p.commands?.includes('MODIFY_RETREAT_COST')||
   /DRAW|SEARCH/.test(p.mechanic||''));
}
function typedShortfall(cost,units,own){
 return attackMissing(cost.filter(t=>!colorless(t)),units.concat(
   own.hand.filter(e=>e.kind==='energy'&&!e.isSpecial&&e.energyType).map(e=>[e.energyType])));
}
function attachmentPlan(own,action,runtime,plan){
 const active=action.target==='active',c=active?own.active:own.bench[action.target];
 const e=own.hand[action.cardIndex];
 if(!c||e?.kind!=='energy')return null;
 const before=resolvedUnits(c,runtime),after=resolvedUnits({...c,energyCards:[...(c.energyCards||[]),e]},runtime);
 const attacks=cardAttacks(c,runtime).filter(a=>Array.isArray(a.cost));
 const passive=passiveSupport(c,runtime);
 const route=[plan?.primary,plan?.backup].find(r=>r&&r.targetId===id(c));
 const evolving=own.strategyDeckProfile?.evolutionLines?.[c.species||c.name]>0||
   own.hand.some(h=>h.evolvesFrom&&h.evolvesFrom===(c.species||c.name));
 // What the attachment adds on this holder, by type: for a basic
 // Energy that is its printed type; for a Special Energy it is the
 // holder-dependent units attachedEnergyGain counts. An Ability gated
 // on a type the attachment does not actually add here is not
 // activated by it.
 const gainUnits=attachedEnergyGain(c,e,runtime);
 const gainTypes=[...new Set(gainUnits.flat())];
 const ability=gainTypes.some(t=>cardPlans(c,runtime).some(p=>p.type===t||p.mechanic==='ADRENA_BRAIN'&&t==='悪')
   &&!before.some(u=>u.includes(t)));
 const noGain=!!runtime?.energyUnits&&gainUnits.length===0;
 const retreat=active&&retreatCostOf(c,runtime)>before.length&&retreatCostOf(c,runtime)<=after.length&&
   own.bench.some(b=>cardAttacks(b,runtime).some(a=>Array.isArray(a.cost)&&!attackMissing(a.cost,resolvedUnits(b,runtime))&&
   (printedDamageEstimate(a).damage>=80||DISRUPTION_BASE[a.plan?.mechanic])));
 const moves=attacks.filter(a=>attackMissing(a.cost,after)<attackMissing(a.cost,before));
 const viable=moves.filter(a=>!passive||!typedShortfall(a.cost,before,own)||
   attackMissing(a.cost.filter(t=>!colorless(t)),after)<attackMissing(a.cost.filter(t=>!colorless(t)),before));
 const best=viable.sort((a,b)=>attackMissing(a.cost,after)-attackMissing(b.cost,after)||
   printedDamageEstimate(b).damage-printedDamageEstimate(a).damage)[0];
 const role=ability?'ability':evolving?'evolution':passive?'support':route&&route===plan.primary?'primary':'reserve';
 const excess=attacks.length&&attacks.every(a=>!attackMissing(a.cost,before)&&!a.plan?.costOverride&&
   !conditionalDamageAttack(a)&&!/[+＋×]|エネルギー/.test(String(a.damage)+(a.text||'')));
 // An attachment whose attack stays unpayable but which makes the
 // retreat payable is retreat payment, not attack development: the
 // Pokemon is about to leave, so crediting the Energy to its attack
 // contradicts the retreat that follows. Playtest 2026-12-28.
 const reason=noGain?'no_energy_gain':ability?'activate_ability':retreat&&(!best||attackMissing(best.cost,after)>0)?'enable_retreat':best?
   (attackMissing(best.cost,after)?'develop_attack':'complete_attack'):evolving?'develop_evolution':
   moves.length?'reserve_for_typed_cost':excess?'excess':'other_effect';
 return {target:c.species||c.name,slot:action.target,energy:e.energyType||(gainTypes.length?gainTypes.join('/'):e.energyType),role,reason,
   ...(best?{attack:best.name,cost:best.cost,missingBefore:attackMissing(best.cost,before),missingAfter:attackMissing(best.cost,after)}:{})};
}
// Command classes that only shape the Energy supply itself (extra
// units, a guard state, a damage/HP/retreat modifier, a self-recycle).
// A Special Energy whose plan carries anything beyond these pays off
// in a way unit accounting cannot see (drawing or searching when
// attached from hand, a coin effect, ...), so the reason filter below
// is not applied to it.
const SPECIAL_SUPPLY_COMMANDS=['ATTACH_ENERGY','DISCARD','ADD_STATE','MODIFY_DAMAGE','MODIFY_MAX_HP',
 'STATUS_CONDITION','PREVENT_DAMAGE','MODIFY_RETREAT_COST','RETURN_TO_HAND'];
// Do not pay a colorless-only part of an attack on a Pokemon whose
// expendable Ability is its current role when that does not create a
// credible attack, evolution, or promotion route. Preserve actual typed
// development, known main/backup attackers and real retreat access.
function pointlessSacrificeAttachment(input,own,a,runtime,p){
 const g=input.observation,target=a.target==='active'?own.active:own.bench[a.target],energy=own.hand[a.cardIndex];
 if(!target||!energy||energy.isSpecial||!p||!cardPlans(target,runtime).some(plan=>plan.selfKnockout===true))return false;
 if(['complete_attack','enable_retreat','activate_ability'].includes(p.reason))return false;
 const profile=own.strategyDeckProfile;
 const name=target.species||target.name;
 if(profile.evolutionLines?.[name]>0||own.hand.some(c=>c.evolvesFrom===name))return false;
 const before=resolvedUnits(target,runtime),after=resolvedUnits({...target,energyCards:[...(target.energyCards||[]),energy]},runtime);
 if(cardAttacks(target,runtime).some(m=>Array.isArray(m.cost)&&(
    attackMissing(m.cost.filter(t=>!colorless(t)),after)<attackMissing(m.cost.filter(t=>!colorless(t)),before)||
    (profile.prebattle?.primary===name||profile.prebattle?.second===name)&&typedShortfall(m.cost,before,own)===0&&
    attackMissing(m.cost,after)<attackMissing(m.cost,before))))return false;
 // A visible transfer card or usable energy-gated ability may give the
 // attached unit independent value; avoid suppressing a genuine combo.
 if([...field(own),...own.hand].some(c=>{
  const r=runtime.record(c);
  return [r?.mainPlan,...(r?.abilities||[]).map(x=>x.plan),...(r?.attacks||[]).map(x=>x.plan)].some(x=>x?.commands?.includes('MOVE_ENERGY'));
 }))return false;
 const enemy=g.players.find(p=>p.id!==own.id);
 if(a.target==='active'&&enemy?.active&&after.length>=retreatCostOf(target,runtime)&&retreatAccessShortage(g,own,enemy,runtime,input.legalActions)>0&&after.length>before.length)return false;
 return true;
}
// A complete evolution route does not need another basic Energy merely
// because the current Pokemon can evolve. Preserve actual cost progress,
// energy-sensitive attacks, visible transfer effects and unknown routes.
function redundantEvolutionAttachment(own,a,runtime,p){
 if(p?.reason!=='develop_evolution'||a.target==='active')return false;
 const target=own.bench[a.target],energy=own.hand[a.cardIndex],profile=own.strategyDeckProfile||{};
 if(!target||!energy||energy.isSpecial)return false;
 const routes=profile.planningRoutes||profile.attackRoutes||[];
 const name=target.species||target.name,before=resolvedUnits(target,runtime),after=resolvedUnits({...target,energyCards:[...(target.energyCards||[]),energy]},runtime);
 const current=cardAttacks(target,runtime).filter(x=>Array.isArray(x.cost));
 if(!current.length||!current.some(x=>attackMissing(x.cost,before)===0))return false;
 let names=[name],future=[],seen=new Set(names);
 for(let depth=0;depth<2;depth++){
  const next=routes.filter(r=>names.includes(r.from)&&r.name&&!seen.has(r.name));
  future.push(...next.flatMap(r=>r.attacks||[]));names=[...new Set(next.map(r=>r.name))];names.forEach(n=>seen.add(n));
 }
 if(!future.length)return false;
 const energyDependent=x=>!Array.isArray(x.cost)||x.plan?.costOverride||/energy/i.test(x.plan?.metric||'')||
  /ENERGY_(?:DAMAGE|DISCARD|COINS)|ATTACHED_ENERGY|RETURN_ENERGY|ENERGY_MOVE/.test(x.plan?.mechanic||'')||
  /エネルギー.*(?:数×|枚×|個×|追加ダメージ)/.test(x.text||'');
 if([...current,...future].some(energyDependent)||current.some(x=>attackMissing(x.cost,after)<attackMissing(x.cost,before)))return false;
 const progressed=future.filter(x=>attackMissing(x.cost,after)<attackMissing(x.cost,before));
 if(progressed.length){
  // An already-payable high-power evolution attack is the route to
  // deploy. Do not pour extra units into its lower-power optional
  // second attack while another main/backup evolution still needs
  // the same typed unit. Keep lock routes and stronger alternatives.
  const ready=Math.max(0,...future.filter(x=>attackMissing(x.cost,before)===0).map(x=>printedDamageEstimate(x).damage||0));
  if(ready<100||progressed.some(x=>(printedDamageEstimate(x).damage||0)>ready||DISRUPTION_BASE[x.plan?.mechanic]))return false;
  const competing=own.bench.some(c=>{
   if(c===target)return false;
   const b=resolvedUnits(c,runtime),n=resolvedUnits({...c,energyCards:[...(c.energyCards||[]),energy]},runtime);
   return futureTypedEnergyValue(own,c,b,n)>0;
  });
  if(!competing)return false;
 }
 if([...field(own),...own.hand].some(c=>{
  const r=runtime.record(c);
  return [r?.mainPlan,...(r?.abilities||[]).map(x=>x.plan),...(r?.attacks||[]).map(x=>x.plan)].some(x=>x?.commands?.includes('MOVE_ENERGY'));
 }))return false;
 return true;
}
// A typed unit can be fuel for a hand-to-field acceleration/draw
// effect, not just a colourless payment. Preserve that last hand unit
// only when a reachable Basic and a legal way to deploy it are known,
// and a different basic unit gives the same attack/evolution progress
// on this very attachment target. Never change the target or invent a
// search result from the hidden deck.
function conserveSearchableTypedFuel(input,own,menu,runtime){
 const g=input.observation,enemy=g.players.find(p=>p.id!==own.id),profile=own.strategyDeckProfile||{};
 if(own.prizes<=2||enemy?.prizes<=2||own.bench.length>=5||!profile.inventory?.length||
   !menu.some(a=>a.type==='attach_energy'))return menu;
 const searchPlans=new Set(menu.filter(a=>['play_supporter','play_item'].includes(a.type)&&
   effectPlan(own,a,runtime)?.commands?.includes('SEARCH_DECK')).map(a=>effectPlan(own,a,runtime)?.mechanic));
 const visible=[...field(own),...own.hand,...(own.discard||[])];
 const known=new Set();
 const addFuel=record=>{for(const a of record?.abilities||[])if(a.plan?.mechanic==='ABILITY_ATTACH_SELF_DRAW'&&a.plan.type)known.add(a.plan.type);};
 for(const c of own.hand.filter(c=>menu.some(a=>a.type==='bench_basic'&&a.cardId===id(c))))addFuel(runtime.record(c));
 for(const c of field(own).filter(c=>menu.some(a=>a.type==='use_ability'&&a.sourceInstanceId===id(c))))addFuel(runtime.record(c));
 for(const row of profile.inventory){
  if(row.kind!=='pokemon'||!row.basic)continue;
  if(visible.filter(c=>String(c.validationReference?.officialCardId??c.officialCardId)===row.print).length>=row.count)continue;
  const record=runtime.referenceRecord?.(row.print);if(!record)continue;
  // Search effect scopes mirror their canonical runtime predicates.
  // A Stage-only or Energy-only search cannot fetch a Basic engine.
  const searchable=searchPlans.has('ULTRA_BALL')||searchPlans.has('BROCK')||searchPlans.has('NEST_BALL')||
   searchPlans.has('CYRANO')&&record.name?.endsWith('ex')||
   searchPlans.has('POKEPAD')&&!record.facts?.rulePokemon||searchPlans.has('POFFIN')&&row.hp<=70;
  if(searchable)addFuel(record);
 }
 if(!known.size)return menu;
 for(const a of menu.filter(a=>a.type==='attach_energy')){
  const e=own.hand[a.cardIndex];if(!e||e.isSpecial||!known.has(e.energyType)||own.hand.filter(x=>x.kind==='energy'&&x.energyType===e.energyType).length!==1)continue;
  const target=a.target==='active'?own.active:own.bench[a.target];if(!target)continue;
  const before=resolvedUnits(target,runtime),after=resolvedUnits({...target,energyCards:[...(target.energyCards||[]),e]},runtime);
  const plan=attachmentPlan(own,a,runtime);if(!plan||plan.reason==='activate_ability'||!['develop_attack','complete_attack'].includes(plan.reason)||!plan.cost?.every(colorless))continue;
  const attacks=cardAttacks(target,runtime).filter(m=>Array.isArray(m.cost));
  const alternative=menu.find(b=>{
   if(b.type!=='attach_energy'||b.target!==a.target||b.cardIndex===a.cardIndex)return false;
   const other=own.hand[b.cardIndex];if(!other||other.isSpecial||known.has(other.energyType))return false;
   // Do not trade the final unit demanded by another visible typed
   // attacker for a merely potential support search.
   if(own.hand.filter(x=>x.kind==='energy'&&x.energyType===other.energyType).length===1&&field(own).some(c=>c!==target&&cardAttacks(c,runtime).some(m=>Array.isArray(m.cost)&&missingTyped(m.cost,resolvedUnits(c,runtime)).includes(other.energyType)&&(printedDamageEstimate(m).damage>=80||conditionalDamageAttack(m)))))return false;
   const next=resolvedUnits({...target,energyCards:[...(target.energyCards||[]),other]},runtime);
   if(next.length!==after.length||!attacks.every(m=>attackMissing(m.cost,after)===attackMissing(m.cost,next)))return false;
   return futureTypedEnergyValue(own,target,before,next)>=futureTypedEnergyValue(own,target,before,after);
  });
  if(alternative)menu=menu.filter(b=>b!==a);
 }
 return menu;
}
function filterAttachments(input,runtime){
 const g=input.observation;
 if(!g?.referenceEffectValidation||!input.legalActions.some(a=>a.type==='end_turn')||
   !input.legalActions.some(a=>a.type==='attach_energy'))return input;
 const own=g.players.find(p=>p.id===g.turnPlayer);
 if(!own?.strategyDeckProfile||!own.active)return input;
 let legalActions=input.legalActions.filter(a=>{
   if(a.type!=='attach_energy')return true;
   const energyCard=own.hand[a.cardIndex];
   if(!energyCard?.isSpecial){
    const p=attachmentPlan(own,a,runtime);
    return !pointlessSacrificeAttachment(input,own,a,runtime,p)&&!redundantEvolutionAttachment(own,a,runtime,p)&&(!p||!['reserve_for_typed_cost','excess'].includes(p.reason));
   }
   // A Special Energy attachment is judged by what it adds on this
   // holder: nothing added (a team Energy off its team) is filtered
   // outright, and a supply-only Special Energy is held to the same
   // reserve/excess reasons as a basic Energy. A Special Energy with
   // a payoff beyond supply keeps the legacy unconditional pass.
   const target=a.target==='active'?own.active:own.bench[a.target];
   if(!target)return true;
   if(!attachedEnergyGain(target,energyCard,runtime).length)return false;
   const commands=runtime?.record?.(energyCard)?.mainPlan?.commands||[];
   if(!commands.length||!commands.every(c=>SPECIAL_SUPPLY_COMMANDS.includes(c)))return true;
   const p=attachmentPlan(own,a,runtime);
   return !p||!['reserve_for_typed_cost','excess','no_energy_gain'].includes(p.reason);
 });
 legalActions=conserveSearchableTypedFuel(input,own,legalActions,runtime);
 return legalActions.length===input.legalActions.length?input:{...input,legalActions};
}
// Per-individual route rows: for every roster card, its best route
// (destination stage, evolution steps still to go, Energy still
// missing, estimated damage). strategicRoutePlan keeps only the top
// two rows as the plan; other judgments (the post-knockout promotion)
// read the full table to compare individuals inside one evolution
// line, so the most advanced individual of a line is recognised
// wherever the decision is made.
function routePlanRows(own,profile,runtime,prior){
 const roster=field(own).filter(c=>hp(c)>0),name=c=>c.species||c.name||id(c);
 const visible=[...roster,...own.hand.filter(c=>c.kind==='pokemon')];
 const all=(profile.prebattle?[]:visible).map(c=>({name:name(c),from:c.evolvesFrom||null,
   attacks:c.attacks||[]})).concat(profile.planningRoutes||profile.attackRoutes||[]);
 const descriptors=[...new Map(all.map(d=>[JSON.stringify([d.name,d.from,(d.attacks||[]).map(a=>[a.cost,a.damage,a.plan?.mechanic,Boolean(a.plan?.costOverride)])]),d])).values()];
 const supply=profile.energy||{};
 const missing=(cost,units)=>{
   const typed=cost.filter(t=>!colorless(t)),assigned=Array(units.length).fill(-1);
   const place=(i,seen)=>units.some((u,j)=>{
      if(seen.has(j)||!u.includes(typed[i]))return false;seen.add(j);
      if(assigned[j]>=0&&!place(assigned[j],seen))return false;
      assigned[j]=i;return true;
   });
   let matches=0;for(let i=0;i<typed.length;i++)if(place(i,new Set()))matches++;
   return typed.length-matches+Math.max(0,cost.length-typed.length-units.length+matches);
 };
 const rows=[];
 for(const c of roster){
   let units;
   try{units=runtime?.energyUnits?runtime.energyUnits(c):(c.energyCards||[]).filter(e=>!e.isSpecial&&e.energyType).map(e=>[e.energyType]);}catch{continue;}
   if(!Array.isArray(units)||units.some(u=>!Array.isArray(u)))continue;
   const current=c.evolutionCards?.at(-1)||c;
   const registered=profile.prebattle?.moves?.[String(current.validationReference?.officialCardId)];
   const paths=[{name:name(c),attacks:registered?(c.attacks||[]).filter(a=>registered.includes(a.name)):c.attacks||[],steps:0,held:true}];
   for(let steps=1;steps<=2;steps++){
     for(const prev of paths.filter(r=>r.steps===steps-1)){
       for(const d of descriptors.filter(r=>r.from===prev.name&&r.name!==prev.name)){
         if(paths.some(r=>r.name===d.name&&r.steps===steps&&r.attacks===d.attacks))continue;
         paths.push({...d,steps,held:prev.held&&own.hand.some(h=>name(h)===d.name&&h.evolvesFrom===prev.name)});
       }
     }
   }
   let best=null;
   for(const route of paths)for(const attack of route.attacks||[]){
     const estimate=attackEstimate(attack),chanceOnly=chanceOnlyAttack(estimate);
     if(!Array.isArray(attack.cost)||attack.cost.length>5||attack.plan?.costOverride||estimate.damage<=0&&!chanceOnly||
       ['ITEM_LOCK','RETREAT_LOCK_ATTACK'].includes(attack.plan?.mechanic))continue;
     if(!route.steps&&passiveSupport(c,runtime)&&typedShortfall(attack.cost,units,own))continue;
     const need=missing(attack.cost,units);
     const unavailable=attack.cost.filter(t=>!colorless(t)&&!supply[t]&&!units.some(u=>u.includes(t))).length;
     const delay=Math.max(route.steps,need);
     // Symbol-notation estimates are discounted slightly so an equally
     // strong fixed attack is preferred as the development target.
     const score=chanceOnly?1/(1+delay+unavailable):(profile.prebattle?.primary===route.name?8:profile.prebattle?.second===route.name?3:0)+Math.min(350,estimate.damage)*(estimate.kind==='fixed'?1:0.9)/(1+.45*delay+.22*route.steps+.25*Number(!route.held)+.7*unavailable)
       *(0.7+0.3*hp(c)/Math.max(1,c.hp)) + Math.min(12,units.length*3);
     // Prior intent only breaks close comparisons. It is validated against
     // a current own-board route; it cannot introduce any legal action.
     const retained=typeof prior?.destination==='string'&&prior.destination.length<=100&&prior.destination===route.name;
     const row={targetId:id(c),species:name(c),destination:route.name,steps:route.steps,missingEnergy:need,damage:estimate.damage,knownStages:route.held,...(chanceOnly?{chanceOnly:true}:{}),score:score*(retained?1+.05*(prior.line?lineWeight():1):1)};
     if(!best||Number(Boolean(best.chanceOnly))>Number(Boolean(row.chanceOnly))||Boolean(row.chanceOnly)===Boolean(best.chanceOnly)&&row.score>best.score)best=row;
   }
   if(best)rows.push(best);
 }
 rows.sort((a,b)=>Number(Boolean(a.chanceOnly))-Number(Boolean(b.chanceOnly))||b.score-a.score);
 return rows;
}
// A searched Energy can develop a known deck attack route even when
// its current Basic's printed attack is weak. Only typed progress on a
// real evolution path earns this extra value; a random colourless
// payment must not outrank the deck's identified primary route.
function futureTypedEnergyValue(own,target,before,after,profile=own.strategyDeckProfile||{}){
 const name=speciesOf(target),routes=profile.planningRoutes||profile.attackRoutes||[];
 if(!name||!routes.length)return 0;
 let current=[name],best=0;const seen=new Set(current);
 for(let steps=1;steps<=2;steps++){
  const next=routes.filter(r=>current.includes(r.from)&&r.name&&!seen.has(r.name));
  for(const r of next){
   const role=r.name===profile.prebattle?.primary?1.35:r.name===profile.prebattle?.second?1.1:1;
   for(const move of r.attacks||[]){
    const damage=printedDamageEstimate(move).damage||0;
    if(damage<120||!Array.isArray(move.cost)||move.plan?.costOverride)continue;
    const typed=move.cost.filter(t=>!colorless(t));
    const gain=attackMissing(typed,before)-attackMissing(typed,after);
    if(gain<=0)continue;
    // Do not develop a route whose required type was absent from the
    // deck's known composition. Current attached units count too.
    if(typed.some(t=>!(profile.energy?.[t]>0)&&!after.some(u=>u.includes(t))))continue;
    best=Math.max(best,Math.min(300,damage)*0.6*role*gain/(steps+1));
   }
  }
  current=[...new Set(next.map(r=>r.name))];current.forEach(n=>seen.add(n));
 }
 return best;
}
function strategicRoutePlan(own,profile,runtime,prior){
 const roster=field(own).filter(c=>hp(c)>0),name=c=>c.species||c.name||id(c);
 const rows=routePlanRows(own,profile,runtime,prior);
 // Preserve a ready attack and develop a distinct reserve when possible.
 const primary=rows[0]||null,backup=rows.find(r=>r.targetId!==primary?.targetId)||null;
 const control=roster.filter(c=>(c.attacks||[]).some(a=>['ITEM_LOCK','RETREAT_LOCK_ATTACK'].includes(a.plan?.mechanic))).map(c=>name(c));
 const draw=roster.filter(c=>(c.abilities||[]).some(a=>['RECON','DASH','ABILITY_DRAW_CARDS','HAND_LIMIT_DRAW_ABILITY'].includes(a.plan?.mechanic))).map(c=>name(c));
 return {primary,backup,control,draw,continuity:typeof prior?.destination!=='string'?'new':primary?.destination===prior.destination?'maintained':primary?'changed':'unavailable'};
}

// The commitment is serializable and travels with the standard player's
// receipt. Only the status and progress cursor change on ordinary moves.
const speciesOf=c=>c?.species||c?.name;
function lineProgress(axis,own,runtime){
 const board=field(own);
 let best=null;
 for(const c of board){
  const index=axis.path.indexOf(speciesOf(c));
  if(index<0||!hp(c))continue;
  const units=resolvedUnits(c,runtime);
  const need=attackMissing(axis.cost,units);
  const steps=axis.path.length-index-1;
  const gap=steps+need;
  if(!best||gap<best.gap||gap===best.gap&&index>best.index)
    best={card:c,index,need,steps,gap,units};
 }
 return best||{card:null,index:-1,need:axis.cost.length,steps:axis.path.length,
   gap:axis.path.length+axis.cost.length,units:[]};
}

function lineBlocked(axis,progress,own,profile){
 // Unseen cards are not treated as known prizes. Only public exhaustion
 // or a board that cannot accommodate a replacement forces a pivot.
 if(!progress.card&&own.bench.length>=5&&!own.bench.some(c=>c.teraBenchProtection))return true;
 const missing=axis.path.slice(progress.index+1);
 for(const name of missing){
  if(own.hand.some(c=>speciesOf(c)===name))continue;
  const total=profile.pokemonCopies?.[name];
  if(own.deckCount===0||total&&own.discard.filter(c=>speciesOf(c)===name).length>=total)return true;
 }
 if(progress.need&&own.deckCount===0){
  const available=own.hand.filter(c=>c.kind==='energy').map(c=>[c.energyType]);
  if(attackMissing(axis.cost,progress.units.concat(available))>0)return true;
 }
 return false;
}

function prizeRoute(enemy,left,style,damage){
 const visible=field(enemy).map(c=>({count:prizes(c),hp:hp(c)}));
 visible.sort((a,b)=>{
  const priority=x=>(x.hp<=damage?4:0)+(style==='control'?-x.hp/200:x.count);
  return priority(b)-priority(a);
 });
 const route=[];
 while(left>0){
  const count=Math.min(left,Math.max(1,visible.shift()?.count||(style==='control'?1:2)));
  route.push(count);left-=count;
 }
 return route;
}

function lineResources(own){
 return JSON.stringify([field(own).map(speciesOf),own.discard.length,own.deckCount,own.hand.length]);
}
function buildWinLine(g,own,enemy,profile,deck,runtime,previous){
 const routes=profile.planningRoutes||profile.attackRoutes||[];
 if(!routes.length)return null;
 const style=profile.openingRoles?.control||profile.openingRoles?.counter&&profile.openingRoles?.checkup?
   'control':deck==='pressure'?'aggro':deck;
 const prior=previous?.version===1&&previous.actor===own.id&&
   Array.isArray(previous.path)&&Array.isArray(previous.cost)&&Array.isArray(previous.prizeOrder)&&
   routes.some(r=>r.name===previous.main&&r.attacks?.some(a=>a.damage===previous.damage&&
     JSON.stringify(a.cost)===JSON.stringify(previous.cost)))?previous:null;
 let line=prior,progress=prior&&lineProgress(prior,own,runtime);
 const blocked=prior&&lineBlocked(prior,progress,own,profile);
 // Losing the primary with a short opposing prize clock can leave no
 // time for multiple evolutions. Prefer a real, ready alternative then.
 const urgent=prior&&!progress.card&&prior.onBoard&&enemy.prizes<=2;
 if(prior?.status==='stranded'&&blocked&&prior.resources===lineResources(own))return prior;
 if(!prior||blocked||urgent||prior.status==='stranded'){
  const options=[];
  for(const route of routes){
   if(!route.name)continue;
   const path=[route.name];
   for(let from=route.from;from&&path.length<3&&!path.includes(from);){
    path.unshift(from);from=routes.find(r=>r.name===from)?.from;
   }
   for(const attack of route.attacks||[]){
    if(!Array.isArray(attack.cost)||!(attack.damage>0))continue;
    const axis={main:route.name,path,cost:attack.cost,damage:attack.damage};
    const p=lineProgress(axis,own,runtime);
    if(lineBlocked(axis,p,own,profile))continue;
    const absent=attack.cost.some(t=>!colorless(t)&&!profile.energy?.[t]&&!p.units.some(u=>u.includes(t)));
    const copies=Math.min(4,profile.pokemonCopies?.[axis.main]||1);
    const score=(profile.prebattle?.primary===axis.main?14:profile.prebattle?.second===axis.main?5:0)+axis.damage*(absent ? .25 : 1)/(1+p.need*(style==='aggro' ? .26 : .11)+p.steps*.1)
      +copies*8+(p.card?26:0)+(p.gap===0?35:0)+(urgent&&p.gap===0?200:0);
    options.push({axis,p,score});
   }
  }
  options.sort((a,b)=>b.score-a.score);
  const first=options[0];
  if(!first)return prior?{...prior,status:'stranded',resources:lineResources(own)}:null;
  if(!prior||blocked||urgent&&!first.p.gap||prior.status==='stranded'){
   const second=options.find(o=>!o.axis.path.some(n=>first.axis.path.includes(n)));
   const screen=field(own).find(c=>!first.axis.path.includes(speciesOf(c))&&prizes(c)===1&&
      c.attacks?.some(a=>DISRUPTION_BASE[a.plan?.mechanic]));
   progress=first.p;
   const lead=Math.max(progress.steps,Math.max(0,progress.need-Number(!own.normalEnergyAttached)));
   line={version:1,actor:own.id,revision:(prior?.revision||0)+1,style,...first.axis,
     backup:screen?speciesOf(screen):second?.axis.main||null,
     secondary:screen?'decoy':second?'switch':'reserve',
     secondaryPath:screen?[speciesOf(screen)]:second?.axis.path||[],
     created:g.turnNumber,deadline:g.turnNumber+2*lead,
     startPrizes:own.prizes,prizeOrder:prizeRoute(enemy,own.prizes,style,first.axis.damage),
     cause:blocked?'exhausted':urgent?'race':prior?'available':'opening'};
  }
 }
 let taken=Math.max(0,line.startPrizes-own.prizes),cursor=0;
 while(cursor<line.prizeOrder.length&&taken>=line.prizeOrder[cursor])taken-=line.prizeOrder[cursor++];
 const nextPrize=Math.min(own.prizes,Math.max(1,(line.prizeOrder[cursor]||1)-taken));
 const lostGround=line===prior&&progress.gap>prior.gap;
 const nextStage=line.path[progress.index+1];
 const canImprove=own.hand.some(c=>nextStage&&speciesOf(c)===nextStage||
    progress.need&&c.kind==='energy'&&attackMissing(line.cost,progress.units.concat([[c.energyType]]))<progress.need);
 const stalled=!canImprove&&progress.gap>0;
 const recovering=lostGround||line===prior&&prior.status==='recover'&&progress.gap>prior.bestGap||
    stalled&&(own.hand.length<=3||g.turnNumber>=line.deadline);
 return {...line,cursor,nextPrize,onBoard:!!progress.card,gap:progress.gap,
   bestGap:Math.min(line.bestGap??Infinity,progress.gap),need:progress.need,steps:progress.steps,
   status:!progress.gap?'ready':recovering?'recover':'build'};
}

function lineAdjustment(line,own,enemy,a,runtime){
 const weight=lineWeight();
 return weight?weight*rawLineAdjustment(line,own,enemy,a,runtime):0;
}
function rawLineAdjustment(line,own,enemy,a,runtime){
 if(!line||line.status==='stranded')return 0;
 const restore=line.status==='recover',ready=line.status==='ready';
 const boost=restore?42:24;
 if(a.type==='bench_basic'||a.type==='evolve'){
  const c=own.hand.find(h=>id(h)===a.cardId);
  if(!c)return 0;
  const name=speciesOf(c);
  if(line.path.includes(name))return ready?7:boost;
  if(line.secondaryPath.includes(name))return ready||line.secondary==='decoy'?16:4;
  return !ready&&a.type==='bench_basic'&&own.bench.length>=3?-16:0;
 }
 if(a.type==='attach_energy'){
  const target=a.target==='active'?own.active:own.bench[a.target],energy=own.hand[a.cardIndex];
  if(!target||energy?.kind!=='energy')return 0;
  // The units the attachment adds on this holder: a basic Energy adds
  // its printed type; a Special Energy adds its holder-dependent
  // units (none at all off its team/Stage), so a no-gain attachment
  // earns no line credit either.
  const gain=attachedEnergyGain(target,energy,runtime);
  if(!gain.length)return 0;
  const units=resolvedUnits(target,runtime),after=units.concat(gain);
  if(line.path.includes(speciesOf(target))&&attackMissing(line.cost,after)<attackMissing(line.cost,units))
    return boost;
  if(ready)return line.secondary==='switch'&&line.secondaryPath.includes(speciesOf(target))?16:0;
  // Keep immediate attacks and enabling retreats available.
  if(target===own.active)return 0;
  return -14;
 }
 if(['play_item','play_supporter','use_ability'].includes(a.type)){
  const commands=effectPlan(own,a,runtime)?.commands||[];
  if(restore&&(commands.includes('SEARCH_DECK')||commands.includes('DRAW'))&&own.deckCount>4)return 22;
  if(commands.includes('FORCE_SWITCH')){
   const target=enemy.bench.find(c=>id(c)===a.selections?.bench?.[0]);
   if(ready&&target&&hp(target)<=line.damage)return prizes(target)>=line.nextPrize?24:4;
   // Removing the opponent's developing main threat also serves the
   // line when this turn's attack cannot finish it: partial credit,
   // below the knockout case above. The credit is withheld when
   // the line's damage could knock out another opposing Pokemon
   // instead — gusting the one target it cannot finish forfeits
   // that certain knockout (playtest 2026-12-29).
   if(target&&gustTargetProfile(target,enemy,runtime).grown>=120){
    const knockoutElsewhere=[enemy.active,...enemy.bench].some(c=>
     c&&c!==target&&hp(c)>0&&hp(c)<=line.damage);
    if(!knockoutElsewhere)return 10;
   }
  }
 }
 if(a.type==='retreat'){
  const to=own.bench.find(c=>id(c)===a.benchInstanceId);
  if(ready&&speciesOf(to)===line.main)return 18;
  if(!ready&&line.secondary==='decoy'&&speciesOf(to)===line.backup)return 14;
 }
 return 0;
}

// Reuse deterministic public previews between route ranking and the
// tactical guards. The wrapper is discarded at the end of this decision.
let standardRuntime;
function previewScope(base){
 const local=Object.create(base);
 for(const key of ['previewAITransition','previewAIAttack','previewAIOptions','previewAITerminal']){
  if(typeof base[key]!=='function')continue;
  const positions=new WeakMap();
  local[key]=(state,...args)=>{
   if(!state)return base[key](state,...args);
   let entries=positions.get(state);
   if(!entries){entries=new Map();positions.set(state,entries);}
   const keyArgs=JSON.stringify(args);
   if(!entries.has(keyArgs))entries.set(keyArgs,base[key](state,...args));
   return entries.get(keyArgs);
  };
 }
 local.exchanges=new WeakMap();
 return local;
}
// Single tuning point. Safety applies to the whole comparison so a bonus
// for a competing move cannot indirectly discount an urgent action.
const WIN_LINE_WEIGHT = 1.5;
let decisionStrategies;
function lineWeight(){
 return decisionStrategies?.urgent ? 0 : WIN_LINE_WEIGHT;
}
function strategyFor(g, own, opponent, runtime, prior) {
  if(decisionStrategies?.root===g)prior=decisionStrategies.prior;
  const cached = decisionStrategies?.get(g);
  if (cached && cached.own === own && cached.prior === prior) return cached.result;
  const result = computeStrategy(g,own,opponent,runtime,prior);
  decisionStrategies?.set(g,{own,prior,result});
  return result;
}
function computeStrategy(g, own, opponent, runtime, prior) {
  const profile = own.strategyDeckProfile?.size === 60 && own.strategyDeckProfile.energy && own.strategyDeckProfile.evolutionLines
    ? own.strategyDeckProfile : deckProfile([...field(own), ...own.hand, ...own.discard]);
  const resolveUnits=runtime?.energyUnits?card=>{
    try{return {units:runtime.energyUnits(card),complete:true};}catch{return null;}
  }:undefined;
  const objective = publicWeightedBoard.objectiveFor(own, {profile,resolveUnits,opponent});
  const phase = objective.phase;
  const deck = profile.evolutions >= 3 && profile.evolutions * 2 >= profile.basics ? 'evolution' :
    profile.fastBasics >= 3 && profile.fastBasics * 2 >= profile.basics ? 'pressure' : 'balanced';
  const line=decisionStrategies?.root===g&&profile.size===60?
    buildWinLine(g,own,opponent,profile,deck,runtime,prior?.line):null;
  if(decisionStrategies?.root===g)decisionStrategies.line=line;
  return { phase, objective, line, plan:strategicRoutePlan(own,profile,runtime,prior), deck, profile, behind: own.prizes > opponent.prizes };
}

// Attack potential depends only on the print, attached units, hypothetical
// additions and the deck energy supply; it is evaluated for many candidates
// per decision, so cache it.
const attackPotentialCache = new Map();
function attackPotential(card, added = [], energySupply = {}, resolvedUnits) {
  if (!card) return 0;
  const ordinary = (card.energyCards || []).filter(e => !e.isSpecial && e.energyType).map(e => [e.energyType]);
  const units = [...(resolvedUnits || ordinary), ...added.map(type => [type])];
  const pk = printKey(card);
  const cacheKey = pk ? `${pk}|${units.map(u => u.join('+')).sort().join(',')}|${Object.entries(energySupply).sort().map(([k, v]) => `${k}:${v}`).join(',')}` : null;
  if (cacheKey) {
    const cached = attackPotentialCache.get(cacheKey);
    if (cached !== undefined) return cached;
  }
  let best = 0;
  for (const move of card.attacks || []) {
    if (!Array.isArray(move.cost)) continue;
    const typed = move.cost.filter(type => !colorless(type));
    const assigned = Array(units.length).fill(-1);
    // A flexible unit can pay only one cost. Reassign it if a later typed
    // requirement has no other source.
    const place = (index, visited) => units.some((unit, slot) => {
      if (visited.has(slot) || !unit.includes(typed[index])) return false;
      visited.add(slot);
      if (assigned[slot] >= 0 && !place(assigned[slot], visited)) return false;
      assigned[slot] = index;
      return true;
    });
    let matched = 0;
    let scarcity = 0;
    for (const [index, type] of typed.entries()) {
      if (place(index, new Set())) matched++;
      else scarcity += energySupply[type] ? 2 / Math.sqrt(energySupply[type]) : 1.5;
    }
    const missing = typed.length - matched + Math.max(0, move.cost.length - typed.length - (units.length - matched));
    const damage = printedDamageEstimate(move).damage || (move.plan ? 20 : 0);
    best = Math.max(best, Math.min(damage, 300) / (1 + missing * 0.7 + scarcity * 0.1));
  }
  if (cacheKey) {
    if (attackPotentialCache.size > 1024) attackPotentialCache.clear();
    attackPotentialCache.set(cacheKey, best);
  }
  return best;
}

// Value of an opposing Bench Pokemon as a gust (FORCE_SWITCH) target.
// Remaining HP alone cannot price a target: a healthy body can be the
// opponent's whole future (a developing main line one Energy or one
// evolution from its real attack, an Energy-loaded attacker, a Bench
// engine Ability that produces resources every turn), while a nearly
// dead one-Prize Basic is worth only the Prize it yields. The profile
// is built from public print/field data only, never from card names:
//   now   = attack potential with the Energy actually attached;
//   grown = the same potential once its best attack's cost is fully
//           paid, or carrying its attached Energy into a publicly
//           revealed evolution (the opponent's field and discard are
//           public zones, so an evolution seen there is known to be
//           in the deck);
//   value = extra Prizes beyond the first, the grown potential, the
//           attached Energy lost with it, a Bench engine Ability and
//           a discounted lock-attack threat.
const GUST_ENGINE_COMMANDS = ['DRAW', 'SEARCH_DECK', 'ATTACH_ENERGY', 'MOVE_DAMAGE_COUNTERS', 'PLACE_DAMAGE_COUNTERS'];
function gustTargetProfile(target, opponent, runtime) {
  if (!target) return { now: 0, grown: 0, value: 0 };
  const units = resolvedUnits(target, runtime);
  const now = attackPotential(target, [], {}, units);
  let grown = now;
  for (const attack of cardAttacks(target, runtime)) {
    if (!Array.isArray(attack.cost) || attackMissing(attack.cost, units) === 0) continue;
    const added = attack.cost.filter(t => !colorless(t));
    if (added.length) grown = Math.max(grown, attackPotential(target, added, {}, units));
  }
  const species = target.species || target.name;
  for (const revealed of [...field(opponent), ...(opponent.discard || [])]) {
    if (!revealed || revealed === target || revealed.evolvesFrom !== species) continue;
    const evo = { ...revealed, energyCards: target.energyCards || [] };
    grown = Math.max(grown, attackPotential(evo, [], {}, resolvedUnits(evo, runtime)));
  }
  const engine = cardPlans(target, runtime).some(p =>
    (p.commands || []).some(c => GUST_ENGINE_COMMANDS.includes(c))) || supportRole(target, runtime) ? 26 : 0;
  const lock = Math.min(18, disruptionBase(target, runtime) * 0.3);
  const value = (prizes(target) - 1) * 22 + Math.min(54, grown * 0.3) +
    (target.energyCards || []).length * 6 + engine + lock;
  return { now, grown, value };
}

// Best damage the Active's attacks that are payable this turn can
// deal to one opposing Pokemon, estimated the same way the attack
// scoring estimates it (the board-scaled printed estimate with
// weakness/resistance applied). Zero when the Active has no payable
// attack or every payable attack estimates to no damage against that
// defender — the state in which an attack-dependent play (a gust, a
// damage boost) cannot convert this turn at all.
function payableDamageAgainst(g, own, opponent, defender, runtime) {
  if (!own.active || !defender) return 0;
  const units = resolvedUnits(own.active, runtime);
  let best = 0;
  for (const attack of cardAttacks(own.active, runtime)) {
    if (!Array.isArray(attack.cost) || attackMissing(attack.cost, units) !== 0) continue;
    const damage = estimateDamageAgainst(g, own.active, defender, attack,
      boardDamageEstimate(own, opponent, own.active, attack, runtime).damage || 0, runtime);
    if (damage > best) best = damage;
  }
  return best;
}

// Disruption attacks (item/supporter/action locks and retreat locks) deny
// the opponent a class of plays for a turn. Their value is not their printed
// damage: an early lock can remove several opponent plays, so the value is
// derived from the attack's verified plan mechanic and discounted when the
// attack already carries heavy damage (counted by damage value instead).
// Roles come from card data only, never from card names.
const DISRUPTION_BASE = { ITEM_LOCK: 68, ATTACK_SUPPORTER_LOCK: 52, ATTACK_HAND_ACTION_LOCK: 44, ATTACK_LOCK_UNTIL_SWITCH: 36, RETREAT_LOCK_ATTACK: 30 };
// Conditional/scaling damage (damage-counter-proportional, Bench snipes,
// count-scaled prints) is undervalued by the fixed printed estimate: such
// a role is a real attacker, not a wall, however weak its fixed swing is.
function conditionalDamageAttack(attack) {
  const mechanic = attack?.plan?.mechanic || '';
  return /^BENCH_.*DAMAGE$/.test(mechanic) || /COUNTER_DAMAGE|COUNT_DAMAGE/.test(mechanic)
    || String(attack?.damage ?? '').includes('×')
    || /数×\d+ダメージ/.test(attack?.text || '');
}
// Whether an Ability is a job that functions from the Bench is derived
// from its verified plan — the commands it executes and the scope flags
// it carries — never from a fixed list of mechanic names and never from
// card names. Two shapes do work while the holder sits on the Bench:
//   - an activated Ability the player can use from the Bench whose
//     commands produce resources or board effects (draw, search,
//     attach/move Energy, move/place damage counters, heal, switch,
//     force a switch, devolve, evolve);
//   - a passive Ability whose commands keep modifying the game for the
//     team while the holder is in play: retreat-cost modifiers, Bench
//     or team damage boosts and damage prevention, team max-HP boosts,
//     and checkup counter engines (target 'bothWithAbility').
// Not Bench jobs: hand-entry triggers (they fire once when played),
// reactive Abilities gated on the opponent's last turn (priced by the
// reactive path below), Active-spot-only Abilities, evolve- and
// hand-triggered Abilities, self-knockout Abilities (their dedicated
// paths price them), on-own-knockout triggers, and purely passive
// prints whose effect only ever concerns the holder itself.
const BENCH_WORK_COMMANDS = ['DRAW', 'SEARCH_DECK', 'ATTACH_ENERGY', 'MOVE_ENERGY', 'MOVE_DAMAGE_COUNTERS', 'PLACE_DAMAGE_COUNTERS', 'HEAL', 'SWITCH', 'FORCE_SWITCH', 'DEVOLVE', 'EVOLVE', 'STATUS_CONDITION'];
function benchAbilityPlan(ability) {
  const plan = ability?.plan;
  if (!plan || plan.ownRocket) return false;
  if (entryAbility(ability)) return false;
  if (reactiveAbilityPlan(plan)) return false;
  if (plan.activeOnly === true || plan.selfKnockout === true) return false;
  if (plan.origin === 'evolve' || plan.origin === 'hand') return false;
  const mechanic = String(plan.mechanic || '');
  if (mechanic.startsWith('ACTIVE_') || mechanic.startsWith('PASSIVE_KO_')) return false;
  const commands = plan.commands || [];
  if (commands.includes('MODIFY_RETREAT_COST')) return true;
  if (commands.includes('MODIFY_DAMAGE') && (Object.hasOwn(plan, 'team') || mechanic.includes('TEAM_') || mechanic.includes('BENCH_'))) return true;
  if (commands.includes('MODIFY_MAX_HP') && mechanic.includes('TEAM_')) return true;
  if (commands.includes('PREVENT_DAMAGE') && (mechanic.includes('BENCH_') || mechanic.includes('TEAM_'))) return true;
  if (commands.includes('PLACE_DAMAGE_COUNTERS') && plan.target === 'bothWithAbility') return true;
  if (mechanic.startsWith('PASSIVE_')) return false;
  return commands.some(c => BENCH_WORK_COMMANDS.includes(c));
}
function cardAbilities(card, runtime) {
  if (!card) return [];
  if (card?.abilities?.length) return card.abilities;
  return runtime?.record?.(card)?.abilities || [];
}
// The scene-aware form of the Bench job: the Ability class qualifies,
// and what it needs is actually present now. An attach-from-hand engine
// has no job on a turn with none of its Energy in hand; a retreat-cost
// passive has no job while no Basic in play pays a retreat cost (a
// second copy is no job once the first has already zeroed them); a
// draw/search engine has no job with an empty deck.
function benchJobNow(card, g, own, runtime) {
  if (!own) return false;
  const deckLeft = Number.isInteger(own.deckCount) ? own.deckCount : 20;
  return cardAbilities(card, runtime).some(ability => {
    if (!benchAbilityPlan(ability)) return false;
    const plan = ability.plan, commands = plan.commands || [];
    if (commands.includes('ATTACH_ENERGY') && plan.type) {
      const zone = plan.zone || 'hand';
      const hasType = list => (list || []).some(c => c.kind === 'energy' && !c.isSpecial && c.energyType === plan.type);
      if (zone === 'discard' ? !hasType(own.discard) : zone === 'deck' ? deckLeft <= 0 : !hasType(own.hand)) return false;
    }
    if ((commands.includes('DRAW') || commands.includes('SEARCH_DECK')) && deckLeft <= 0) return false;
    if (commands.includes('MODIFY_RETREAT_COST') && !String(plan.mechanic || '').includes('OPPONENT')
      && !field(own).some(c => c.basic && retreatCostOf(c, runtime) > 0)) return false;
    return true;
  });
}
// Reactive abilities are gated on an event from the opponent's previous
// turn (one of the player's own Pokemon knocked out). Until that
// condition holds, the ability does nothing from the Bench: the card is
// not bench support, and benching it is pure prize exposure. The
// classification reads plan mechanics and condition flags only, never
// card names.
const REACTIVE_ABILITY_MECHANICS = ['REVERSAL_DRAW'];
function reactiveAbilityPlan(plan) {
  return !!plan && (REACTIVE_ABILITY_MECHANICS.includes(plan.mechanic)
    || plan.previousKnockout === true || !!plan.previousKnockoutType);
}
// The runtime's own gate for reactive abilities: one of the player's
// Pokemon was knocked out during the opponent's previous turn. Pokemon
// Checkup knockouts belong to neither player's turn and do not count.
function reactiveConditionMet(g, own) {
  if (!Array.isArray(g?.history) || !own?.id) return false;
  const turn = (g.turnNumber || 0) - 1;
  return g.history.some(e => e?.turnNumber === turn && e?.type === 'knockout'
    && e?.details?.targetPlayerId === own.id && e?.details?.knockoutPhase !== 'pokemon_checkup');
}
// Fixed prize liability of benching a Pokemon with no job to do. It is
// subtracted directly, not scaled by the public bench threat, so it
// does not vanish in the opening while the threat sits at its floor.
const JOBLESS_BENCH_LIABILITY = 24;
function attackMissing(cost, units) {
  const typed = cost.filter(type => !colorless(type));
  const assigned = Array(units.length).fill(-1);
  const place = (index, visited) => units.some((unit, slot) => {
    if (visited.has(slot) || !unit.includes(typed[index])) return false;
    visited.add(slot);
    if (assigned[slot] >= 0 && !place(assigned[slot], visited)) return false;
    assigned[slot] = index;
    return true;
  });
  let matched = 0;
  for (const [index] of typed.entries()) if (place(index, new Set())) matched++;
  return typed.length - matched + Math.max(0, cost.length - typed.length - (units.length - matched));
}
// Typed energy types still missing for a cost, plus a colorless shortfall
// marker ('*') when only total units are lacking.
function missingTyped(cost, units) {
  const typed = cost.filter(type => !colorless(type));
  const pool = units.map(unit => [...unit]);
  const missing = [];
  for (const type of typed) {
    const slot = pool.findIndex(unit => unit.includes(type));
    if (slot >= 0) pool.splice(slot, 1);
    else missing.push(type);
  }
  const colorlessShort = cost.length - typed.length - pool.length;
  for (let i = 0; i < colorlessShort; i++) missing.push('*');
  return missing;
}
// The Energy units an attachment itself adds on a given holder: the
// multiset difference between the holder's resolved units before and
// after the Energy is attached, counted by the shared runtime exactly
// as in battle. Holder-conditional Special Energy (a team Energy off
// its team, a Stage-rainbow Energy off its Stage) therefore reads as
// the units it really provides there, instead of every Special Energy
// being treated as an undifferentiated colourless unit — or as
// nothing at all. Used wherever an attachment is valued by holder.
function attachedEnergyGain(target, energy, runtime) {
  if (!target || energy?.kind !== 'energy') return [];
  const before = resolvedUnits(target, runtime);
  const after = resolvedUnits({ ...target, energyCards: [...(target.energyCards || []), energy] }, runtime);
  const gain = after.map(unit => [...unit]);
  for (const unit of before) {
    const at = gain.findIndex(u => u.length === unit.length && u.every((t, i) => t === unit[i]));
    if (at >= 0) gain.splice(at, 1);
  }
  return gain;
}
const resolvedUnitsCache = new Map();
function resolvedUnits(card, runtime) {
  const pk = card ? printKey(card) : null;
  const key = pk ? `${pk}|${(card.energyCards || []).map(e => e.id || e.energyType || '').join(',')}|${(card.referenceDoubleBasicEnergyTypes || []).join(',')}` : null;
  if (key) {
    const cached = resolvedUnitsCache.get(key);
    if (cached !== undefined) return cached;
  }
  let units;
  try {
    if (runtime?.energyUnits) units = runtime.energyUnits(card);
  } catch { /* fall through to ordinary units */ }
  if (!units) units = (card?.energyCards || []).filter(e => !e.isSpecial && e.energyType).map(e => [e.energyType]);
  if (key) {
    if (resolvedUnitsCache.size > 1024) resolvedUnitsCache.clear();
    resolvedUnitsCache.set(key, units);
  }
  return units;
}
// Record lookups are comparatively expensive and the printed attacks and
// ability plans of a print never change, so cache them per print identity
// (name included because an evolved Pokemon keeps its instance id).
const cardAttacksCache = new Map();
const cardPlansCache = new Map();
function printKey(card) {
  if (card?.printId) return card.printId;
  if (card?.id) return `${card.id}|${card?.name || ''}`;
  return null;
}
function cardAttacks(card, runtime) {
  if (card?.attacks?.length) return card.attacks;
  if (!card) return [];
  const key = printKey(card);
  if (key) {
    const cached = cardAttacksCache.get(key);
    if (cached !== undefined) return cached;
  }
  const attacks = runtime?.record?.(card)?.attacks || [];
  if (key) {
    if (cardAttacksCache.size > 512) cardAttacksCache.clear();
    cardAttacksCache.set(key, attacks);
  }
  return attacks;
}
function cardPlans(card, runtime) {
  if (!card) return [];
  const key = printKey(card);
  if (key) {
    const cached = cardPlansCache.get(key);
    if (cached !== undefined) return cached;
  }
  const abilities = card?.abilities?.length ? card.abilities : runtime?.record?.(card)?.abilities || [];
  const plans = abilities.map(a => a.plan).filter(Boolean);
  if (key) {
    if (cardPlansCache.size > 512) cardPlansCache.clear();
    cardPlansCache.set(key, plans);
  }
  return plans;
}
// The lock value of a print depends only on its printed attacks and the
// energy units attached, so cache it per print and unit signature; the
// evaluation runs for every candidate and must stay cheap.
const disruptionBaseCache = new Map();
function disruptionBase(card, runtime) {
  if (!card) return 0;
  const units = resolvedUnits(card, runtime);
  const pk = printKey(card);
  const key = pk ? `${pk}|${units.map(u => u.join('+')).sort().join(',')}` : null;
  if (key) {
    const cached = disruptionBaseCache.get(key);
    if (cached !== undefined) return cached;
  }
  let best = 0;
  for (const attack of cardAttacks(card, runtime)) {
    const base = DISRUPTION_BASE[attack.plan?.mechanic];
    if (!base || !Array.isArray(attack.cost)) continue;
    const missing = attackMissing(attack.cost, units);
    if (missing > 1) continue;
    const rider = (printedDamageEstimate(attack).damage || 0) >= 80 ? 0.35 : 1;
    best = Math.max(best, base * rider * (missing === 0 ? 1 : 0.4));
  }
  if (key) {
    if (disruptionBaseCache.size > 512) disruptionBaseCache.clear();
    disruptionBaseCache.set(key, best);
  }
  return best;
}
function disruptionValue(card, own, opponent, strategy, runtime) {
  const base = disruptionBase(card, runtime);
  if (!base) return 0;
  const setup = strategy?.objective?.priorities?.setup ?? (own.prizes >= 5 ? 0.8 : own.prizes >= 3 ? 0.45 : 0.2);
  const oppHand = opponent?.handCount ?? opponent?.hand?.length ?? 4;
  const handFactor = Math.max(0.55, Math.min(1.15, oppHand / 5));
  return base * (0.5 + 0.75 * setup) * handFactor;
}
// The shape of a hand-reset effect: who gives up their hand
// ('opponent', 'both' or 'own'), how the new hand is formed ('shuffle'
// back into the deck, or 'bottom' return under it) and how many cards
// each side draws afterwards. Derived from the effect plan's commands
// and the printed text structure — never from card or mechanic names —
// so any print with the same wording shape is judged the same way.
// The Pro worker's private checks derive the same shape from the same
// inputs (proDisruption in the worker template mirrors this). A reset
// of only the player's own hand is a rebuild, not disruption. When the
// catalog ever carries the shape structurally (plan.handReset), that
// form wins over the text derivation.
function handResetProfile(plan, text) {
  if (!plan) return null;
  if (plan.handReset && typeof plan.handReset === 'object') return plan.handReset;
  const commands = plan.commands || [];
  if (!commands.includes('RETURN_TO_DECK') || !commands.includes('DRAW')) return null;
  const t = String(text || '').replace(/\s+/g, '');
  let scope = null;
  if (/おたがいのプレイヤーは、それぞれ手札をすべて/.test(t)) scope = 'both';
  else if (/相手は[^。]*手札をすべて[^。]*もど/.test(t)) scope = 'opponent';
  else if (/自分の手札をすべて[^。]*もど/.test(t)) scope = 'own';
  if (!scope) return null;
  let drawMe = 0, drawOpp = 0;
  const pair = /自分は(\d+)枚、相手は(\d+)枚/.exec(t);
  const each = /それぞれ山札を(\d+)枚引く/.exec(t);
  const oppDraw = /相手は山札を(\d+)枚引く/.exec(t);
  const plain = /山札を(\d+)枚引く/.exec(t);
  if (pair) { drawMe = Number(pair[1]); drawOpp = Number(pair[2]); }
  else if (each) { drawMe = drawOpp = Number(each[1]); }
  else if (oppDraw) { drawOpp = Number(oppDraw[1]); }
  else if (plain && scope === 'own') { drawMe = Number(plain[1]); }
  if (scope !== 'own' && !(drawOpp > 0)) return null;
  const model = /山札の下にもど/.test(t) ? 'bottom' :
    commands.includes('SHUFFLE_DECK') ? 'shuffle' : 'bottom';
  return { scope, model, drawOpp, drawMe };
}
// A bench-support role functions from the Bench (counter moving, recurring
// draw, bench protection), so it is worth less in the Active spot than a
// Pokemon whose attacks or disruption need the Active spot.
const supportRoleCache = new Map();
function supportRole(card, runtime) {
  if (!card) return false;
  const key = printKey(card);
  if (key) {
    const cached = supportRoleCache.get(key);
    if (cached !== undefined) return cached;
  }
  const value = cardAbilities(card, runtime).some(a => benchAbilityPlan(a));
  if (key) {
    if (supportRoleCache.size > 512) supportRoleCache.clear();
    supportRoleCache.set(key, value);
  }
  return value;
}
function activeValue(card, own, opponent, strategy, runtime) {
  if (!card) return 0;
  const units = resolvedUnits(card, runtime);
  const power = attackPotential(card, [], strategy?.profile?.energy || {}, runtime?.energyUnits ? units : undefined);
  // An Active that cannot attack this turn is worth less than its discounted
  // damage potential suggests: it neither pressures nor finishes anything
  // while occupying the spot a ready attacker or lock could use.
  const payable = cardAttacks(card, runtime).some(a => Array.isArray(a.cost)
    && attackMissing(a.cost, units) === 0
    && ((printedDamageEstimate(a).damage || 0) > 0 || DISRUPTION_BASE[a.plan?.mechanic]));
  return (payable ? power : power * 0.45) + disruptionValue(card, own, opponent, strategy, runtime);
}
function retreatCostOf(card, runtime) {
  const cost = card?.retreatCost ?? runtime?.record?.(card)?.facts?.retreatCost;
  return Number.isFinite(cost) ? cost : 1;
}
// Public bench threat: opponent attacks that place counters on the Bench or
// force a switch, plus gust trainers already seen in the opponent discard.
// Cached per public field signature because it is read for every benching
// candidate within a decision.
const benchThreatCache = new Map();
function benchThreat(opponent, runtime) {
  const discard = opponent?.discard || [];
  const key = field(opponent || { bench: [] }).map(c => printKey(c)).join(',')
    + `|${discard.length}:${discard.length ? (discard[discard.length - 1].printId || discard[discard.length - 1].id || '') : ''}`;
  const cached = benchThreatCache.get(key);
  if (cached !== undefined) return cached;
  let threat = 0.25;
  for (const c of field(opponent || { bench: [] })) {
    for (const attack of cardAttacks(c, runtime)) {
      const commands = attack.plan?.commands || [];
      if (commands.includes('PLACE_DAMAGE_COUNTERS') || commands.includes('MOVE_DAMAGE_COUNTERS')) threat = Math.max(threat, 0.7);
      if (commands.includes('FORCE_SWITCH')) threat = Math.max(threat, 0.55);
    }
  }
  if ((opponent?.discard || []).some(c => (runtime?.record?.(c)?.mainPlan || c.mainPlan)?.commands?.includes('FORCE_SWITCH'))) threat = Math.max(threat, 0.55);
  if (benchThreatCache.size > 256) benchThreatCache.clear();
  benchThreatCache.set(key, threat);
  return threat;
}

function attackReward(hit, target, remainingPrizes) {
  if (hit.win) return 10000;
  if (!Number.isFinite(hit.damage)) return 0;
  const damage = Math.min(hp(target), hit.damage);
  const ko = hit.exact && hp(target) > 0 && damage >= hp(target);
  return damage * (hit.exact ? 0.45 : 0.18) +
    (ko ? 28 + 52 * Math.min(remainingPrizes, hit.prizes ?? prizes(target)) : 0);
}

// Value of an attack's non-damage effects, which the damage-only exchange
// cannot see: turn locks (the opponent loses a turn of items, supporters or
// hand actions) and damage counters placed on the opponent's Bench. Derived
// from the printed plan and text, never from a card name.
const LOCK_ATTACK_VALUE = { ITEM_LOCK: 68, ATTACK_SUPPORTER_LOCK: 52, ATTACK_HAND_ACTION_LOCK: 44,
  ATTACK_LOCK_UNTIL_SWITCH: 36, RETREAT_LOCK_ATTACK: 30 };
// Non-damage effects beyond locks and Bench counters (base audit H8):
// healing, hand redraws, status conditions, removing the Defending
// Pokemon's Energy, returning the attacker's own Energy to hand and
// putting a Basic from the discard onto the Bench used to price at
// exactly 0 here, so a 0-damage effect attack lost to any damaging
// swing and even to ending the turn. Each family is now priced from
// the plan's commands/amounts and the live board, on deliberately
// conservative, measurable grounds:
//   - one net card drawn ≈ 8 (a full draw supporter is priced ~40 by
//     the search ranks; an attack rider is worth less per card);
//   - healed HP is worth 0.3 per point (below the 0.45 exact-damage
//     rate: healing takes no Prize), plus half the usual Knock Out
//     value when the heal measurably moves a Pokemon out of the
//     opponent's best payable hit;
//   - a status is worth a fraction of the attack it denies: paralysis
//     denies the whole next attack (and retreat), confusion denies it
//     about half the time in expectation and adds self-damage, poison
//     and burn tick for a fixed amount per checkup;
//   - Energy removal is worth the payable damage it actually delays,
//     discounted because the opponent re-attaches next turn;
//   - a Basic put onto the Bench from the discard is a body and an
//     evolution line restarted: a flat, small setup value per body
//     actually available.
// Coin-flip riders are halved (they land half the time in expectation).
const EFFECT_CARD_VALUE = 8;
const STATUS_ATTACK_VALUE = { PARALYZED: 34, ASLEEP: 18, BURNED: 14 };
// Best damage the card can deal with the Energy it already has: the
// measurable threat its next attack poses right now.
function payableThreat(card, runtime) {
  if (!card) return 0;
  const units = resolvedUnits(card, runtime);
  let best = 0;
  for (const attack of cardAttacks(card, runtime)) {
    if (!Array.isArray(attack.cost) || attackMissing(attack.cost, units) > 0) continue;
    best = Math.max(best, printedDamageEstimate(attack).damage || 0);
  }
  return best;
}
function attackEffectDescriptor(plan) {
  const commands = plan.commands || [];
  const mechanic = plan.mechanic || '';
  const fx = {};
  if (commands.includes('HEAL') && Number(plan.amount) > 0 || mechanic === 'MASS_HEAL_SCOPE') {
    if (mechanic === 'ATTACK_HEAL_TEAM') fx.heal = { amount: Number(plan.amount), scope: 'team' };
    else if (mechanic === 'HEAL_SELF_ATTACK') fx.heal = { amount: Number(plan.amount), scope: 'self' };
    else if (mechanic === 'ATTACK_HEAL_OWN_TARGET')
      fx.heal = { amount: Number(plan.amount), scope: 'single', benchOnly: Boolean(plan.prism) };
    else if (mechanic === 'MASS_HEAL_SCOPE')
      fx.heal = { amount: plan.amount === 'all' ? Infinity : Number(plan.amount) || 0,
        scope: 'single', benchOnly: plan.scope === 'bench', energyCost: Boolean(plan.discardSourceEnergy) };
  }
  if (mechanic === 'ATTACK_DRAW' && Number(plan.draw) > 0) fx.draw = { count: Number(plan.draw), mode: 'draw' };
  else if ((mechanic === 'ATTACK_DISCARD_HAND_DRAW' || mechanic === 'ATTACK_RESET_HAND') && Number(plan.amount) > 0)
    fx.draw = { count: Number(plan.amount), mode: 'replace' };
  else if (mechanic === 'ATTACK_OPTIONAL_DRAW_TO_LIMIT' && Number(plan.limit) > 0)
    fx.draw = { count: Number(plan.limit), mode: 'toLimit' };
  if (commands.includes('STATUS_CONDITION')) {
    let statuses = Array.isArray(plan.statuses) && plan.statuses.length ? plan.statuses
      : plan.status ? [plan.status]
      : mechanic === 'CONFUSION' || mechanic === 'ATTACK_MODIFIED_CONFUSION' ? ['CONFUSED']
      : mechanic === 'COIN_PARALYZE_ATTACK' ? ['PARALYZED'] : [];
    statuses = statuses.filter(s => s === 'CONFUSED' || s === 'POISONED' || STATUS_ATTACK_VALUE[s] > 0);
    if (statuses.length) fx.statuses = { list: statuses, coin: Boolean(plan.coin || commands.includes('COIN_FLIP')),
      poisonCounters: Number(plan.poisonCounters) || 1 };
  }
  if (mechanic === 'ATTACK_DISCARD_DEFENDER_ENERGY' || mechanic === 'ATTACK_COIN_DISCARD_DEFENDER_ENERGY'
    || mechanic === 'ATTACK_RETURN_DEFENDER_ENERGY')
    fx.defenderEnergy = { coin: mechanic === 'ATTACK_COIN_DISCARD_DEFENDER_ENERGY',
      returnToHand: mechanic === 'ATTACK_RETURN_DEFENDER_ENERGY' };
  if (mechanic === 'ATTACK_RETURN_SELF_ENERGY') fx.selfEnergyReturn = Number(plan.count) || 1;
  if (mechanic === 'ATTACK_NAMED_DISCARD_BENCH')
    fx.benchFromZone = { name: plan.name || null, basicAny: Boolean(plan.basicAny), limit: Number(plan.limit) || 0 };
  return Object.keys(fx).length ? fx : null;
}
function healEffectValue(fx, own, opponent, runtime) {
  const { amount, scope, benchOnly, energyCost } = fx.heal;
  let targets = scope === 'team' ? field(own) : scope === 'self' ? (own.active ? [own.active] : []) : field(own);
  if (benchOnly) targets = targets.filter(c => c !== own.active);
  if (!targets.length) return 0;
  const threat = payableThreat(opponent?.active, runtime);
  const valueOf = c => {
    const healed = amount === Infinity ? (c.damage || 0) : Math.min(c.damage || 0, amount);
    if (healed <= 0) return 0;
    let v = healed * 0.3 - (energyCost ? (c.energyCards || []).length * 6 : 0);
    const remaining = hp(c);
    // The heal measurably saves this Pokemon from the opponent's best
    // payable hit: worth half the usual Knock Out value (the opponent
    // may still gust or switch targets, so not the full value).
    if (threat > 0 && remaining > 0 && remaining <= threat && remaining + healed > threat)
      v += (28 + 52 * Math.min(own?.prizes ?? 6, prizes(c))) * 0.5;
    return v;
  };
  if (scope === 'team') {
    let base = 0, save = 0;
    for (const c of targets) {
      const healed = amount === Infinity ? (c.damage || 0) : Math.min(c.damage || 0, amount);
      base += healed * 0.3;
      const v = valueOf(c);
      save += Math.max(0, v - healed * 0.3);
    }
    return Math.min(90, Math.min(45, base) + Math.min(80, save));
  }
  return Math.min(90, Math.max(0, ...targets.map(valueOf)));
}
function drawEffectValue(fx, own) {
  const handCount = own.hand?.length ?? own.handCount ?? 0;
  // Decision states carry the deck as a count with an empty array, so
  // the count field wins over the array length when both are present.
  const deckCount = Number.isFinite(own.deckCount) ? own.deckCount : (own.deck?.length ?? 60);
  let net;
  if (fx.draw.mode === 'draw') net = fx.draw.count;
  else if (fx.draw.mode === 'toLimit') net = Math.max(0, fx.draw.count - handCount) * 0.8;
  else net = Math.max(0, fx.draw.count - handCount); // the hand is replaced, not added to
  net = Math.min(net, Math.max(0, deckCount));
  return Math.min(48, net * EFFECT_CARD_VALUE);
}
function statusEffectValue(fx, opponent, runtime) {
  const target = opponent?.active;
  if (!target) return 0;
  const existing = new Set([target.statusCondition, ...(target.referenceExtraStatuses || [])].filter(Boolean));
  const threat = payableThreat(target, runtime);
  let best = 0;
  for (const status of fx.statuses.list) {
    if (existing.has(status)) continue;
    let v = 0;
    if (status === 'CONFUSED') v = 7 + 0.5 * Math.min(40, threat * 0.45);
    else if (status === 'POISONED') v = 9 * fx.statuses.poisonCounters;
    else v = STATUS_ATTACK_VALUE[status] || 0;
    best = Math.max(best, v);
  }
  if (!best) return 0;
  if (threat <= 0) best *= 0.4; // the Active was not going to attack anyway
  if (fx.statuses.coin) best *= 0.5;
  return Math.min(50, best);
}
function defenderEnergyEffectValue(fx, opponent, runtime) {
  const target = opponent?.active;
  if (!target) return 0;
  const units = resolvedUnits(target, runtime);
  if (!units.length) return 0;
  const payableWith = us => {
    let best = 0;
    for (const attack of cardAttacks(target, runtime)) {
      if (!Array.isArray(attack.cost) || attackMissing(attack.cost, us) > 0) continue;
      best = Math.max(best, printedDamageEstimate(attack).damage || 0);
    }
    return best;
  };
  const before = payableWith(units);
  if (!before) return 0;
  let after = before;
  for (let i = 0; i < units.length; i++)
    after = Math.min(after, payableWith(units.filter((_, j) => j !== i)));
  let v = (before - after) * 0.45 * 0.6 + (before > after ? 4 : 2);
  if (fx.defenderEnergy.returnToHand) v *= 0.6;
  if (fx.defenderEnergy.coin) v *= 0.5;
  return Math.min(30, v);
}
function benchFromZoneEffectValue(fx, own, runtime) {
  const free = Math.max(0, 5 - (own.bench?.length || 0));
  if (!free) return 0;
  const isBasic = c => c?.facts?.basic === true || runtime?.record?.(c)?.facts?.basic === true;
  const pool = (own.discard || []).filter(c => c && (fx.benchFromZone.basicAny && !fx.benchFromZone.name
    ? isBasic(c) : speciesOf(c) === fx.benchFromZone.name || c.name === fx.benchFromZone.name));
  const placeable = Math.min(pool.length, fx.benchFromZone.limit || pool.length, free);
  return placeable * 10;
}
const attackPlanStaticCache = new Map();
function attackPlanBonus(g, actor, move, runtime) {
  if (!move || move.type !== 'attack_turn') return 0;
  const own = g.players.find(side => side.id === actor);
  const opponent = g.players.find(side => side.id !== actor);
  const active = own?.active;
  if (!active) return 0;
  const pk = printKey(active);
  const key = pk ? `${pk}|${move.attackIndex}` : null;
  let stat = key ? attackPlanStaticCache.get(key) : undefined;
  if (stat === undefined) {
    const attack = runtime?.record?.(active)?.attacks?.[move.attackIndex];
    const plan = attack?.plan;
    stat = null;
    if (attack && plan) {
      const commands = plan.commands || [];
      let counters = 0;
      if (commands.includes('PLACE_DAMAGE_COUNTERS') || commands.includes('MOVE_DAMAGE_COUNTERS')) {
        const match = /ダメカン(\d+)個/.exec(attack.text || '');
        if (match && (attack.text || '').includes('ベンチ')) counters = Number(match[1]);
      }
      stat = { lock: LOCK_ATTACK_VALUE[plan.mechanic] || 0, counters, fx: attackEffectDescriptor(plan) };
    }
    if (key) {
      if (attackPlanStaticCache.size > 512) attackPlanStaticCache.clear();
      attackPlanStaticCache.set(key, stat);
    }
  }
  if (!stat) return 0;
  let bonus = 0;
  if (stat.lock) {
    const turn = g.turnNumber || 1;
    const phase = turn <= 3 ? 1 : turn <= 6 ? 0.85 : 0.6;
    const handCount = Number.isInteger(opponent?.handCount) ? opponent.handCount : (opponent?.hand?.length ?? 4);
    bonus += stat.lock * phase * Math.max(0.6, Math.min(1.15, 0.6 + 0.08 * handCount));
  }
  if (stat.counters > 0) {
    bonus += stat.counters * 10 * 0.45;
    let koBonus = 0;
    for (const target of opponent?.bench || []) {
      if (hp(target) > 0 && hp(target) <= stat.counters * 10)
        koBonus = Math.max(koBonus, 28 + 52 * Math.min(own?.prizes ?? 6, prizes(target)));
    }
    bonus += koBonus;
  }
  if (stat.fx) {
    let effect = 0;
    if (stat.fx.heal) effect += healEffectValue(stat.fx, own, opponent, runtime);
    if (stat.fx.draw) effect += drawEffectValue(stat.fx, own);
    if (stat.fx.statuses) effect += statusEffectValue(stat.fx, opponent, runtime);
    if (stat.fx.defenderEnergy) effect += defenderEnergyEffectValue(stat.fx, opponent, runtime);
    if (stat.fx.selfEnergyReturn)
      effect += Math.min(12, Math.min(stat.fx.selfEnergyReturn, (active.energyCards || []).length) * 6);
    if (stat.fx.benchFromZone) effect += benchFromZoneEffectValue(stat.fx, own, runtime);
    bonus += Math.min(90, effect);
  }
  return bonus;
}
function exchangeWithPlan(g, actor, hit, move, runtime, budget) {
  const base=publicExchange(g,actor,hit,runtime,budget);
  if(hit?.win)return base;
  const line=decisionStrategies?.line;
  let alignment=0;
  if(line&&hit?.exact&&base>-500){
    const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
    if(hit.damage>=hp(enemy.active))alignment=(hit.prizes??prizes(enemy.active))>=line.nextPrize?16:4;
    else if(line.status!=='ready'&&line.secondary==='decoy'&&speciesOf(own.active)===line.backup&&
      DISRUPTION_BASE[own.active.attacks?.[move.attackIndex]?.plan?.mechanic])alignment=18;
    else if(line.status==='ready'&&speciesOf(own.active)!==line.main&&hit.damage<line.damage*.5)alignment=-14;
  }
  // Avoid returning a useful supporter just to deal overkill; on tied
  // outcomes prefer revealing less information and retaining more resources.
  const payment=(hit?.handAfterAttack?.returnedIds?.length||0)*5+(hit?.revealCountUsed||0)*0.1;
  return base+attackPlanBonus(g,actor,move,runtime)+lineWeight()*alignment-payment;
}

// Weakness/resistance on a card use the catalog shape
// { types: [...], value: '×2' | '－30' } (same shape the baseline policy
// reader uses). Fallback printed-damage estimates must apply them exactly
// like the canonical preview, or they price every hit at face value.
function applyWeaknessResistanceValues(damage, weakness, resistance, types, multiplier = 2) {
  if (!Array.isArray(types)) return damage;
  if (weakness?.types?.some(t => types.includes(t)) && weakness.value === '×2') damage *= multiplier;
  if (resistance?.types?.some(t => types.includes(t)))
    damage = Math.max(0, damage + (Number(String(resistance.value).replace('－', '-')) || 0));
  return damage;
}
function applyWeaknessResistance(damage, defender, types) {
  if (!defender || !Array.isArray(types)) return damage;
  return applyWeaknessResistanceValues(damage, defender.weakness, defender.resistance, types);
}

function effectiveTypesOf(state, card, runtime) {
  try {
    const types = typeof runtime?.effectiveTypes === 'function' ? runtime.effectiveTypes(state, card) : null;
    if (Array.isArray(types) && types.length) return types;
  } catch { /* fall back to the printed types */ }
  return card?.types || [];
}

// Mirror of the engine's weaknessMultiplier: a PASSIVE_WEAKNESS_MULTIPLIER
// ability anywhere in play (partner on the holder's field) raises the
// multiplier for the defending Active Pokemon (e.g. ×2 -> ×3).
function weaknessMultiplierEstimate(state, defender, runtime) {
  const owner = state?.players?.find(side => field(side).includes(defender));
  if (!owner || owner.active !== defender) return 2;
  for (const side of state.players)
    for (const holder of field(side))
      for (const plan of cardPlans(holder, runtime))
        if (plan?.mechanic === 'PASSIVE_WEAKNESS_MULTIPLIER' && Number.isFinite(plan.multiplier) &&
          field(side).some(c => (c.name || c.species) === plan.partnerName)) return plan.multiplier;
  return 2;
}

// Price a printed-damage fallback estimate against the defending Active
// Pokemon with the same weakness/resistance exceptions the canonical
// engine preview applies, so the two fallback estimates cannot drift from
// the engine again:
// - the attack plan's own "do not calculate weakness/resistance" flags
//   (skipWeakness / skipResistance / ignoreDefense);
// - an attacker Ability that ignores the defender's effects
//   (PASSIVE_IGNORE_ACTIVE_DEFENSE), which also suppresses in-play
//   weakness changes and, when its plan says so, resistance;
// - weakness as it stands in this battle, not just as printed: a Fairy
//   Zone style grant, a temporary weakness replacement, a temporary
//   weakness removal, and a weakness multiplier ability.
function estimateDamageAgainst(state, attacker, defender, attack, baseDamage, runtime) {
  if (!defender || !Number.isFinite(baseDamage)) return baseDamage;
  const plan = attack?.plan || {};
  let skipWeakness = plan.skipWeakness === true || plan.ignoreDefense === true;
  let skipResistance = plan.skipResistance === true || plan.ignoreDefense === true;
  const bypass = cardPlans(attacker, runtime).filter(p => p?.mechanic === 'PASSIVE_IGNORE_ACTIVE_DEFENSE');
  const ignore = plan.ignore === true || plan.mechanic === 'IGNORE_DEFENDER_EFFECTS' || bypass.length > 0;
  if (bypass.some(p => p.ignoreResistance)) skipResistance = true;
  const types = effectiveTypesOf(state, attacker, runtime);
  let weakness = defender.weakness ?? null, resistance = defender.resistance ?? null;
  if (weakness === null || resistance === null) {
    try {
      const facts = runtime?.record?.(defender)?.facts;
      if (weakness === null) weakness = facts?.weakness ?? null;
      if (resistance === null) resistance = facts?.resistance ?? null;
    } catch { /* keep the printed card fields */ }
  }
  if (!ignore) {
    const attackerSide = state?.players?.find(side => field(side).includes(attacker));
    if (types.includes('超') && effectiveTypesOf(state, defender, runtime).includes('竜') &&
      attackerSide && field(attackerSide).some(c => cardPlans(c, runtime).some(p => p?.mechanic === 'FAIRY_ZONE')))
      weakness = { types: ['超'], value: '×2' };
    const changed = defender.referenceTemporaryWeakness;
    if (changed && Number.isFinite(changed.through) && Number.isFinite(state?.turnNumber) && changed.through >= state.turnNumber)
      weakness = { types: [changed.type], value: '×2' };
    if (Number.isFinite(state?.turnNumber) && defender.referenceNoWeaknessTurn === state.turnNumber) weakness = null;
  }
  const multiplier = !skipWeakness && weakness?.types?.some(t => types.includes(t)) && weakness.value === '×2'
    ? weaknessMultiplierEstimate(state, defender, runtime) : 2;
  return applyWeaknessResistanceValues(baseDamage,
    skipWeakness ? null : weakness, skipResistance ? null : resistance, types, multiplier);
}

// Best public attack a side can answer with. previewAIOptions omits attacks
// that need a selection (for example allocating damage counters), which
// would make a 200-damage reply invisible; fall back to the printed damage
// with weakness/resistance for those, using only public information.
function bestReplyHit(state, attackerId, defenderActive, runtime) {
  const side = state.players.find(s => s.id === attackerId);
  let best = { damage: 0, exact: true };
  if (!side?.active || !defenderActive) return best;
  const consider = hit => {
    if (hit && Number.isFinite(hit.damage) &&
      attackReward(hit, defenderActive, side.prizes) > attackReward(best, defenderActive, side.prizes)) best = hit;
  };
  const preview = typeof runtime.previewAIOptions === 'function'
    ? runtime.previewAIOptions(state, attackerId, { attacks: 3, preparations: 0 }) : null;
  const moves = preview?.moves || [];
  const seen = new Set();
  for (const move of moves) {
    seen.add(move.attackIndex);
    consider(runtime.previewAIAttack(state, attackerId, move, { evaluateKnockout: true }));
  }
  try {
    // Cheap printed-damage pass first: only attacks the preview omitted and
    // whose estimate could beat the previewed best need the (expensive)
    // legality check through pokemonActions/preflight.
    const units = runtime.energyUnits(side.active);
    let unseenBest = null;
    for (const [attackIndex, attack] of cardAttacks(side.active, runtime).entries()) {
      if (seen.has(attackIndex) || !Array.isArray(attack.cost)) continue;
      if (attackMissing(attack.cost, units) > 0) continue;
      const estimate = boardDamageEstimate(side, state.players.find(s => s !== side), side.active, attack, runtime);
      if (!estimate.damage) continue;
      const damage = estimateDamageAgainst(state, side.active, defenderActive, attack, estimate.damage, runtime);
      const exact = estimate.kind === 'fixed' && !(attack.text || '').includes('コイン');
      const hit = { damage, exact, prizes: damage >= hp(defenderActive) ? prizes(defenderActive) : 0 };
      if (attackReward(hit, defenderActive, side.prizes) > attackReward(best, defenderActive, side.prizes)
        && (!unseenBest || attackReward(hit, defenderActive, side.prizes) > attackReward(unseenBest.hit, defenderActive, side.prizes)))
        unseenBest = { attackIndex, hit };
    }
    if (unseenBest) {
      const option = runtime.pokemonActions(state, attackerId, id(side.active))
        .find(o => o.kind === 'attack' && o.action?.type === 'attack_turn' && o.action.attackIndex === unseenBest.attackIndex);
      if (option && (option.requests?.length || !runtime.preflight(state, attackerId, option.action).errors.length))
        consider(unseenBest.hit);
    }
  } catch { /* keep the preview-based estimate */ }
  return best;
}

function futureTurn(g, actor, turns) {
  return { ...g, turnPlayer: actor, referenceTurnOwner: actor, turnNumber: g.turnNumber + turns, attackUsed: false,
    players: g.players.map(side => {
      // Counts are public. Placeholders allow count-based conditions without
      // treating any specific unknown card as available to either player.
      const hand = !side.hand.length && Number.isInteger(side.handCount) ?
        Array.from({ length: Math.max(0, Math.min(60, side.handCount)) }, () => ({ kind: 'unknown' })) : side.hand;
      const state = { ...side, hand };
      return side.id === actor ? { ...state, turnLimits: { supporterUsed: false, abilityUses: {} },
        normalEnergyAttached: false } : state;
    }) };
}

// Apply only energy movements explicitly proved by the projected attack.
// The live state is never mutated. Missing or ambiguous IDs get no credit.
function projectAttackEnergy(side,change){
  if(!change||!Array.isArray(change.energyIds)||!change.energyIds.length||
     new Set(change.energyIds).size!==change.energyIds.length)return side;
  const all=field(side);
  if(change.field===true&&!change.toId){
    const moved=change.energyIds.map(ident=>all.flatMap(c=>c.energyCards||[]).find(e=>id(e)===ident));
    if(moved.some(e=>!e||e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'||!e.energyType))return side;
    const update=c=>{const energyCards=(c.energyCards||[]).filter(e=>!change.energyIds.includes(id(e)));return {...c,energyCards,energies:energyCards.map(e=>e.energyType)};};
    return {...side,active:update(side.active),bench:side.bench.map(update),discard:[...(side.discard||[]),...moved]};
  }
  const source=all.find(c=>id(c)===change.fromId);
  const target=change.toId?side.bench.find(c=>id(c)===change.toId):null;
  if(!source||source!==side.active||change.toId&&(!target||target===source))return side;
  const moved=change.energyIds.map(ident=>(source.energyCards||[]).find(e=>id(e)===ident));
  if(moved.some(e=>!e||e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'||!e.energyType))return side;
  const update=c=>{
    if(c!==source&&c!==target)return c;
    const energyCards=c===source?(c.energyCards||[]).filter(e=>!change.energyIds.includes(id(e))):[...(c.energyCards||[]),...moved];
    return {...c,energyCards,energies:energyCards.map(e=>e.energyType)};
  };
  return {...side,active:update(side.active),bench:side.bench.map(update),
    discard:target?side.discard:[...(side.discard||[]),...moved]};
}
function afterDamage(g, actor, hit, promotes) {
  const defender = g.players.find(side => side.id !== actor);
  if (!hit.exact || !Number.isFinite(hit.damage)) return g;
  const knockedOut = hit.damage >= hp(defender.active);
  const damage = (defender.active.damage || 0) + hit.damage;
  const target = knockedOut ? promotes : { ...defender.active, damage };
  return { ...g, players: g.players.map(side => {
    if (side.id === actor) {
      let prepared=projectAttackEnergy(side,hit.energyAfterAttack);
      const returned=hit.handAfterAttack?.returnedIds;
      if(Array.isArray(returned)&&returned.length&&returned.every(ident=>prepared.hand.some(c=>id(c)===ident))){
        const hand=prepared.hand.filter(c=>!returned.includes(id(c)));
        prepared={...prepared,hand,handCount:hand.length,deckCount:prepared.deckCount+returned.length};
      }
      return knockedOut?{...prepared,prizes:Math.max(0,side.prizes-(hit.prizes??prizes(defender.active)))}:prepared;
    }
    return { ...side, active: target, bench: knockedOut ? side.bench.filter(card => card !== target) : side.bench };
  }) };
}

function publicExchange(g, actor, hit, runtime, budget) {
  if(!runtime.exchanges)return computeExchange(g,actor,hit,runtime,budget);
  let scores=runtime.exchanges.get(g);
  if(!scores){scores=new Map();runtime.exchanges.set(g,scores);}
  const key=JSON.stringify([actor,hit,budget.probes,budget.terminalThreats]);
  if(scores.has(key)){
    const entry=scores.get(key);
    budget.probes=entry.left;
    return entry.score;
  }
  const score=computeExchange(g,actor,hit,runtime,budget);
  scores.set(key,{score,left:budget.probes});
  return score;
}
function computeExchange(g, actor, hit, runtime, budget) {
  const own = g.players.find(side => side.id === actor);
  const opponent = g.players.find(side => side.id !== actor);
  const initial = attackReward(hit, opponent.active, own.prizes);
  if (hit.win) return initial;
  const ko = hit.exact && hit.damage >= hp(opponent.active);
  const keep = ko ? [...opponent.bench].sort((a, b) => attackPotential(b) - attackPotential(a)).slice(0, 2) : [null];
  if (!keep.length) return initial;
  let worst = Infinity;
  for (const promotion of keep) {
    const reply = futureTurn(afterDamage(g, actor, hit, promotion), opponent.id, 1);
    const other = reply.players.find(side => side.id !== actor);
    const ownAfter=reply.players.find(side=>side.id===actor);
    if (budget.probes <= 0) return Math.min(worst, initial - 0.4 * attackPotential(other.active));
    let predicted = { damage: 0, exact: true };
    {
      budget.probes--;
      predicted = bestReplyHit(reply, other.id, own.active, runtime);
    }
    if (budget.terminalThreats && predicted.win) {
      worst = Math.min(worst, initial - 1000);
      continue;
    }
    const lost = predicted.exact && predicted.damage >= hp(own.active);
    const reserves = lost ? [...ownAfter.bench].sort((a, b) => attackPotential(b) - attackPotential(a)).slice(0, 2) : [null];
    let recovery = 0;
    for (const reserve of reserves) {
      if (budget.probes <= 0) break;
      budget.probes--;
      const following = futureTurn(afterDamage(reply, other.id, predicted, reserve), actor, 1);
      const result = bestReplyHit(following, actor, other.active, runtime);
      recovery = Math.max(recovery, Math.min(235, attackReward(result, other.active, own.prizes)));
    }
    const threat = Math.min(425, attackReward(predicted, own.active, other.prizes));
    const setupRisk = lost && !own.bench.length ? 210 : 0;
    worst = Math.min(worst, initial - 0.72 * threat - setupRisk + 0.44 * recovery);
  }
  return worst;
}

function effectPlan(own, action, runtime) {
  if (action.type === 'use_ability') {
    const source = field(own).find(card => id(card) === action.sourceInstanceId);
    return runtime.record?.(source)?.abilities?.find(a => a.effectId === action.abilityId)?.plan;
  }
  return runtime.record?.(own.hand.find(card => id(card) === action.cardId))?.mainPlan;
}

// Whether a this-turn damage boost can apply at all: the attack has
// not been used, the Active matches the boost's scope (the same scope
// reading the baseline's supporterEffectiveThisTurn makes), and the
// Active has an attack it can pay for this turn.
function supporterDamageBoostApplies(g, own, plan, runtime) {
  if (g.attackUsed || !own.active) return false;
  const active = own.active;
  if (plan.mechanic === 'BOOST_EX_DAMAGE_THIS_TURN' && prizes(active) < 2) return false;
  if (plan.scope === 'nonRule' && prizes(active) > 1) return false;
  if (plan.scope === 'mega' && prizes(active) < 3) return false;
  return cardAttacks(active, runtime).some(a => Array.isArray(a.cost)
    && attackMissing(a.cost, resolvedUnits(active, runtime)) === 0);
}
// Whether a bonus-Prize Supporter can pay this turn: its scope must
// cover the Active (a Tera Pokemon, or a member of the named team,
// read from the printed facts the runtime itself keeps), and one of
// the Active's payable attacks must actually knock out the opposing
// Active — the bonus is paid only for an attack knockout this turn.
// An unknown scope keeps the legacy behaviour (treated as usable).
function supporterPrizeBonusApplies(g, own, opponent, plan, runtime) {
  if (g.attackUsed || !own.active || !opponent.active) return false;
  const active = own.active;
  if (plan.scope === 'tera') {
    let tera = false;
    try { tera = runtime?.record?.(active)?.facts?.teraBenchProtection === true; } catch { tera = false; }
    if (!tera) return false;
  } else if (plan.scope === 'namedTeam') {
    const species = active.species || active.name || '';
    const names = plan.requiredNames || [];
    if (!names.includes(species) && !(plan.teamPrefix && species.startsWith(plan.teamPrefix))) return false;
  } else if (plan.scope) return true;
  const targetHp = hp(opponent.active);
  return cardAttacks(active, runtime).some(a => Array.isArray(a.cost)
    && attackMissing(a.cost, resolvedUnits(active, runtime)) === 0
    && estimateDamageAgainst(g, active, opponent.active, a,
      boardDamageEstimate(own, opponent, active, a, runtime).damage || 0, runtime) >= targetHp);
}
// Main-body counterpart of the baseline's supporterEffectiveThisTurn
// (pokeca_ai_baseline_policy.cjs, base audit H13): that copy guards
// only the baseline's type-order fallback, so the preparation scoring
// needs its own. The classification is the same idea carried to every
// command class: each class of the plan is checked for a possible
// effect this turn (a damage boost needs an applicable payable
// attack, a switch an own Bench Pokemon, a gust an opposing Bench
// Pokemon the followup attack can actually reach for damage, a heal
// a damaged target), and only a Supporter whose classes all fail is
// ineffective. A class this judgment does not cover keeps the legacy
// behaviour (effective), so general draw/search Supporters are
// untouched, as is an unknown plan.
function supporterEffectiveThisTurn(g, own, opponent, action, runtime) {
  const plan = effectPlan(own, action, runtime);
  if (!plan) return true;
  if (plan.mechanic === 'ROSA' && Array.isArray(action.selections?.cards))return action.selections.cards.length>0;
  if (plan.mechanic === 'TRAINER_ATTACK_PRIZE_BONUS')
    return supporterPrizeBonusApplies(g, own, opponent, plan, runtime);
  const commands = [...new Set(plan.commands || [])];
  if (!commands.length) return true;
  for (const command of commands) {
    if (command === 'MODIFY_DAMAGE') {
      if (supporterDamageBoostApplies(g, own, plan, runtime)) return true;
    } else if (command === 'SWITCH') {
      if ((own.bench || []).length) return true;
    } else if (command === 'FORCE_SWITCH') {
      // A gust converts only through the attack that follows it.
      // Dragging a Bench Pokemon in when this turn's attacks cannot
      // damage it at all — no payable attack, or only attacks that
      // estimate to zero damage against it — spends the Supporter
      // for nothing: the target simply retreats back or sits while
      // the turn ends (playtest 2026-12-29, tournament decks: Boss
      // fired on three turns whose Active could not attack, plus a
      // fourth into the only target the attack could not finish).
      const selected = (opponent.bench || []).find(c => id(c) === action.selections?.bench?.[0]);
      const targets = selected ? [selected] : (opponent.bench || []);
      if (targets.some(c => hp(c) > 0 &&
        payableDamageAgainst(g, own, opponent, c, runtime) > 0)) return true;
    } else if (command === 'HEAL') {
      const targets = plan.activeOnly || plan.mechanic === 'HEAL_ACTIVE_DAMAGE'
        ? [own.active] : field(own);
      if (targets.some(c => c && (c.damage || 0) > 0)) return true;
    } else {
      return true;
    }
  }
  return false;
}

// Entry abilities (played from hand to the Bench, evolved into, or moved
// to the Active) are only legal in the action window right after the
// Pokemon arrives: any other action first lets the window expire and the
// effect is lost for the game. A free search/draw entry effect therefore
// outranks every other preparation, however strong, because those plays
// remain available afterwards and this one does not. Playtest 2026-12-21:
// a benched search-entry Pokemon brought nothing because a Supporter /
// Energy attachment was played first. General criteria only: the expiring
// window, the effect commands, and a non-empty resolved selection.
function expiringEntryAbility(g, own, legalActions, runtime) {
  const sequence = g.referenceActionSequence;
  if (!Number.isInteger(sequence)) return null;
  for (const action of legalActions) {
    if (action.type !== 'use_ability' || action.referenceTrainerCoinStart) continue;
    const source = field(own).find(card => id(card) === action.sourceInstanceId);
    if (!source) continue;
    const windows = [source.entryWindow, source.referenceEvolutionWindow,
      source.referenceActiveEntryWindow, source.referenceNamedActiveEntryWindow,
      source.referenceBenchReturnWindow];
    if (!windows.includes(sequence)) continue;
    const plan = effectPlan(own, action, runtime);
    const commands = plan?.commands || [];
    if (!commands.some(c => ['SEARCH_DECK', 'DRAW', 'ADD_TO_HAND'].includes(c))) continue;
    if (plan?.selfKnockout || commands.includes('DISCARD')) continue;
    // A search whose resolved selection is empty finds nothing; do not
    // spend the window announcement on it ahead of real preparations.
    if (Array.isArray(action.selections?.cards) && !action.selections.cards.length) continue;
    if ((own.deckCount ?? 1) <= (commands.includes('DRAW') ? 2 : 0)) continue;
    return action;
  }
  return null;
}

// Evolving the Active main line before attacking is free development:
// more HP, a stronger attack, and the Energy already attached carries
// over. Attacking with the unevolved form while the evolution is in
// hand wastes the turn's attack on the weaker body. Playtest 2026-12-21:
// after the disruption Active was Knocked Out, the Energy-attached
// middle evolution was promoted and attacked unevolved. Only a winning
// attack now outranks evolving first. General criteria only.
function evolveActiveBeforeAttack(g, own, opponent, legalActions, runtime) {
  const evolve = legalActions.find(a => a.type === 'evolve' && a.targetInstanceId === id(own.active));
  if (!evolve) return null;
  const evolution = own.hand.find(c => id(c) === evolve.cardId);
  if (!evolution) return null;
  const supply = own.strategyDeckProfile?.energy;
  const units = resolvedUnits(own.active, runtime);
  const before = attackPotential(own.active, [], supply, units);
  const after = attackPotential(evolution, [], supply, units);
  if (after <= before && (evolution.hp || 0) <= (own.active.hp || 0)) return null;
  for (const attack of legalActions.filter(a => a.type === 'attack_turn').slice(0, 4)) {
    try {
      const hit = runtime.previewAIAttack(g, own.id, attack, { evaluateKnockout: true });
      if (hit?.win) return null;
    } catch { /* preview unavailable: evolving first is still safe */ }
  }
  return evolve;
}


// Voluntary self-knockout abilities trade a Pokemon (and the Prize the
// opponent takes for it) for their effect. That trade is only worth it for
// a knockout now, a knockout combined with this turn's attack, or a late
// closing line. Non-lethal counters early -- the 2026-12-20 playtest scene
// sacrificed a support Pokemon and a Prize for 50 damage on a full-HP
// two-Prize Active the same turn's attack still could not knock out --
// must be held. General criteria only: Prizes, remaining HP, reserves and
// the prize race, never card names.
function selfKnockoutAssessment(g, own, opponent, action, runtime) {
  if (action.type !== 'use_ability') return null;
  const holder = field(own).find(card => id(card) === action.sourceInstanceId);
  const plan = effectPlan(own, action, runtime);
  if (!holder || plan?.selfKnockout !== true) return null;
  const holderPrizes = prizes(holder);
  const reserves = own.bench.filter(card => card !== holder).length;
  // Giving away the last Prize(s) loses on the spot unless this also wins.
  const fatalGift = opponent.prizes - holderPrizes <= 0;
  if (plan.mechanic !== 'MASS_PLACE_COUNTERS' || plan.target !== 'choice' || plan.predicate) {
    // Energy-route and other self-knockout effects are acceleration whose
    // sacrifice is the printed cost; only the fatal gift is held back.
    return { justified: !fatalGift, rank: fatalGift ? -80 : 18 };
  }
  const counters = (plan.amount || 0) * 10;
  const targetId = action.selections?.target?.[0] || action.targetIds?.[0];
  const target = field(opponent).find(card => id(card) === targetId) ||
    [...field(opponent)].sort((a, b) => hp(a) - hp(b))[0];
  if (!target || counters <= 0) return { justified: false, rank: -80 };
  const lethal = counters >= hp(target);
  const winsNow = lethal && own.prizes <= prizes(target);
  if (fatalGift && !winsNow) return { justified: false, rank: -80 };
  let attackDamage = 0;
  if (holder !== own.active && own.active) {
    const units = resolvedUnits(own.active, runtime);
    for (const attack of cardAttacks(own.active, runtime)) {
      if (Array.isArray(attack.cost) && attackMissing(attack.cost, units) === 0)
        attackDamage = Math.max(attackDamage, boardDamageEstimate(own, opponent, own.active, attack, runtime).damage || 0);
    }
  }
  const comboKO = target === opponent.active && !lethal &&
    counters + attackDamage >= hp(target);
  const early = own.prizes >= 5 && opponent.prizes >= 4;
  if (lethal) {
    const fairTrade = prizes(target) > holderPrizes || winsNow ||
      (target.stage || 0) >= 1 || (reserves >= 2 && !early);
    return fairTrade
      ? { justified: true, rank: 300 + 60 * prizes(target) }
      : { justified: false, rank: -60 };
  }
  if (comboKO && prizes(target) >= holderPrizes)
    return { justified: true, rank: 280 + 50 * prizes(target) };
  // Non-lethal counters only close a game that is already being closed:
  // few Prizes left on our side, a multi-Prize target left in next-turn
  // knockout range, and reserves to spare.
  const closing = own.prizes <= 3 && opponent.prizes >= 3 && reserves >= 2 &&
    prizes(target) >= 2 && hp(target) - counters <= Math.max(attackDamage, 120);
  return closing
    ? { justified: true, rank: 30 }
    : { justified: false, rank: -80 };
}

// Only our known hand can establish an evolution route. Score marginal
// attachment value, not the printed damage of an evolution we cannot pay.
function knownEvolutionAttachmentGain(own,target,energy,power,profile){
  if(!target||!energy||!target.name&&!target.species)return 0;
  const before=target.energyCards||[];
  let gain=0;
  for(const card of own.hand){
    if(card.kind!=='pokemon'||!card.evolvesFrom||card.evolvesFrom!==(target.species||target.name))continue;
    const evolved={...card,energyCards:before};
    const prepared={...evolved,energyCards:[...before,energy]};
    gain=Math.max(gain,power(prepared)-power(evolved));
  }
  // Deck composition is known, not the location of any undrawn card.
  // Discount each additional evolution step and never treat it as a legal attack.
  const routes=profile?.planningRoutes||profile?.attackRoutes||[];
  let names=new Set([target.species||target.name]);
  for(let depth=1;depth<=2;depth++){
    const next=routes.filter(r=>names.has(r.from)&&r.name&&!names.has(r.name));
    for(const route of next){
      const beforeCard={...target,attacks:route.attacks||[],energyCards:before};
      gain=Math.max(gain,Math.max(0,power({...beforeCard,energyCards:[...before,energy]})-power(beforeCard))*(depth===1?.65:.4));
    }
    names=new Set(next.map(r=>r.name));
  }
  return gain;
}
// Opportunity cost of discarding an Energy that is a completing part
// of the plan's main route. When the Energy's type is one of the
// typed Energy the plan's primary (or backup) individual still
// misses, and this turn's unused hand attachment would have shortened
// that individual's turns-to-attack — the max(evolution steps,
// missing Energy) measure the attachment judgment uses — discarding
// it delays the route's first attack by whole turns. The delay is
// priced from the route's attack value, separately from the scarcity
// price in discardResourceCost: a last copy that is also the
// completing part is worth both. When another hand Energy could fill
// the same typed slot this turn the part is replaceable and earns
// nothing; when the hand attachment is already spent the part can
// only serve a later turn, so the price drops to a fraction instead
// of blocking the search outright. Playtest 2026-12-29 (evening):
// the Steel Energy that would have completed the main route two
// turns later was paid as a search cost, and the route never
// attacked at all.
function discardOpportunityCost(own,card,plan,runtime){
 if(!card||card.kind!=='energy'||!card.energyType||!plan)return 0;
 const profile=own.strategyDeckProfile||{};
 const routes=profile.planningRoutes||profile.attackRoutes||[];
 const name=c=>c?.species||c?.name;
 let best=0;
 for(const row of [plan.primary,plan.backup]){
  if(!row)continue;
  const target=field(own).find(c=>id(c)===row.targetId);
  if(!target)continue;
  // The attack the row was priced on, from the same descriptor
  // sources the route plan reads (visible prints and profile routes).
  const attacks=[
   ...field(own).concat(own.hand.filter(c=>c.kind==='pokemon'))
    .filter(c=>name(c)===row.destination).flatMap(c=>c.attacks||[]),
   ...routes.filter(r=>r.name===row.destination).flatMap(r=>r.attacks||[]),
  ];
  const attack=attacks.find(a=>Array.isArray(a.cost)&&attackEstimate(a).damage===row.damage);
  if(!attack)continue;
  const units=resolvedUnits(target,runtime);
  const missing=missingTyped(attack.cost,units);
  if(!missing.includes(card.energyType))continue;
  // Replaceable this turn: another hand Energy fills the same slot.
  if(own.hand.some(c=>c!==card&&id(c)!==id(card)&&c.kind==='energy'&&missing.includes(c.energyType)))continue;
  const before=Math.max(row.steps,attackMissing(attack.cost,units));
  const after=Math.max(row.steps,attackMissing(attack.cost,units.concat([[card.energyType]])));
  if(after>=before)continue;
  best=Math.max(best,Math.min(300,row.damage)*(before-after)/(before+1));
 }
 return best*(own.normalEnergyAttached?0.25:1);
}
function discardResourceCost(own,card,source,runtime,plan){
 const name=c=>c?.species||c?.name, roster=[own.active,...(own.bench||[])].filter(Boolean);
 const hand=(own.hand||[]).filter(c=>c!==source&&c.id!==source?.id), profile=own.strategyDeckProfile||{};
 const copies=hand.filter(c=>name(c)===name(card)).length;
 const evolvesFrom=card.evolvesFrom;
 if(card.kind==='pokemon'){
  if(evolvesFrom){
   const direct=roster.filter(c=>name(c)===evolvesFrom).length;
   const future=roster.filter(c=>(profile.attackRoutes||[]).some(r=>r.name===evolvesFrom&&r.from===name(c))).length;
   const demand=direct+future;
   const total=profile.pokemonCopies?.[name(card)];
   const discarded=(own.discard||[]).filter(c=>name(c)===name(card)).length;
   const committed=roster.reduce((n,c)=>n+Number(name(c)===name(card))+(c.evolutionCards||[]).filter(e=>name(e)===name(card)&&name(c)!==name(card)).length,0);
   // Only a count bound is known, never which remaining copies are in prizes.
   const available=Number.isInteger(total)?Math.max(copies,total-discarded-committed):null;
   const recover=hand.some(c=>c!==card&&runtime.record(c)?.mainPlan?.mechanic==='STRETCHER');
   const scarce=available!==null&&available<=Math.max(1,demand);
   const adjustment=(scarce?20:0)-(recover?12:0);
   if(demand>=copies)return 100+Math.min(3,demand)*10+adjustment;
   if(demand)return 56+adjustment;
   if(hand.some(c=>name(c)===evolvesFrom))return (copies===1?80:48)+adjustment;
   return (copies===1?44:15)+adjustment;
  }
  const inPlay=roster.filter(c=>name(c)===name(card)).length, line=profile.evolutionLines?.[name(card)]||0;
  return line&&inPlay<2&&copies<=2?75:inPlay>=2||copies>2?14:35;
 }
 if(card.kind==='energy'){
  const same=hand.filter(c=>c.kind==='energy'&&c.energyType===card.energyType).length;
  const base=!own.normalEnergyAttached&&same<=1?75:same<=1?50:18;
  // The price must hold wherever the discard is actually chosen.
  // The runtime's default completion sorts discard candidates by
  // this price without a plan argument, so derive the route plan
  // from the deck profile here; otherwise the completing-part
  // opportunity would only exist in callers that thread a plan
  // through, and the real choice would still burn the Energy.
  let routePlan=plan;
  if(!routePlan&&(profile.planningRoutes||profile.attackRoutes)){
   try{routePlan=strategicRoutePlan(own,profile,runtime,null);}catch{routePlan=null;}
  }
  return base+discardOpportunityCost(own,card,routePlan,runtime);
 }
 const cardPlan=runtime.record(card)?.mainPlan;
 const commands=cardPlan?.commands||[];
 if(commands.includes('SEARCH_DECK')&&roster.some(c=>(profile.evolutionLines?.[name(c)]||0)>0&&!hand.some(h=>h.evolvesFrom===name(c))))return copies<=1?82:36;
 if(card.cardType==='SUPPORTER')return copies<=1?58:20;
 if(commands.includes('DRAW')&&hand.length<=5)return copies<=1?60:24;
 return copies>1?10:28;
}

// Value of moving `replacement` into the Active spot now. Active value
// includes payable disruption attacks, not only damage: promoting a lock
// attacker sets up next turn's lock even when this turn cannot attack.
// A bench-support Active also gains by returning to the Bench, where its
// role functions. The energy discarded to retreat is a real cost, and a
// replacement the opponent's public Active can already knock out is
// discounted by its prize exposure.
function retreatRankValue(own, opponent, strategy, runtime, replacement, energyCostCount, state) {
  if (!replacement || !own.active) return 0;
  let score = 16 + (activeValue(replacement, own, opponent, strategy, runtime)
    - activeValue(own.active, own, opponent, strategy, runtime)) * 0.38;
  const dv = disruptionValue(replacement, own, opponent, strategy, runtime);
  if (dv > 0 && disruptionValue(own.active, own, opponent, strategy, runtime) === 0) score += dv * 0.5;
  if (supportRole(own.active, runtime) && !supportRole(replacement, runtime)) score += 12;
  // An Active that cannot attack this turn while a Bench Pokemon can is
  // only donating Prizes by staying: paying the retreat cost (including
  // attaching Energy first, which routes through this same value) is
  // worth more than the Energy it spends. Playtest 2026-12-21: a
  // two-Prize Active sat in front for many turns without retreating.
  const payable = card => cardAttacks(card, runtime).some(a => Array.isArray(a.cost)
    && attackMissing(a.cost, resolvedUnits(card, runtime)) === 0
    && ((boardDamageEstimate(own, opponent, card, a, runtime).damage || 0) > 0 || DISRUPTION_BASE[a.plan?.mechanic]));
  if (!payable(own.active) && payable(replacement)) score += 26 + 10 * Math.max(0, prizes(own.active) - 1);
  score -= energyCostCount * 16;
  let reply = 0;
  if (opponent?.active) {
    const units = resolvedUnits(opponent.active, runtime);
    for (const attack of cardAttacks(opponent.active, runtime)) {
      if (Array.isArray(attack.cost) && attackMissing(attack.cost, units) === 0)
        // Exposure is judged against the replacement itself: the same
        // printed hit can be doubled by its Weakness or blunted by its
        // Resistance, so the raw number must pass through the shared
        // weakness/resistance estimate aimed at that Pokemon.
        reply = Math.max(reply, estimateDamageAgainst(state, opponent.active, replacement, attack,
          boardDamageEstimate(opponent, own, opponent.active, attack, runtime).damage || 0, runtime));
    }
  }
  if (reply >= hp(replacement)) score -= prizes(replacement) >= 2 ? 22 : 8;
  return score;
}

// Value of an attachment that completes the Active's retreat cost,
// shared by the attachment override and localPreparation so both
// paths price the release with the same ruler. Two contents are
// priced and the better one is taken: the plain promotion price
// (retreatRankValue, charged only the shortage this attachment
// actually covers — the Energy already attached is on the field,
// not spent again) and the attack the retreat unlocks, measured by
// the board estimate of a Bench Pokemon that can attack the moment
// it is promoted. Both are discounted because the retreat itself
// still has to be spent this turn. When no Bench Pokemon can
// attack, only the small promotion price remains: the release is
// never a flat bonus for feeding a stranded Active.
//
// When the caller prices one specific attachment, it passes how
// many units of the shortage that attachment removes (`progress`).
// The release is then prorated by the share of the shortage the
// attachment covers: an attachment that only closes part of a
// two-or-more Energy shortage still earns that share of the
// release instead of nothing. Without proration the first step
// toward a multi-Energy retreat was never priced at all, so a
// gust-stranded Active lost every turn to Bench development and
// the release never started (learning record rowid 56).
function retreatReleaseValue(own, opponent, strategy, runtime, active, state, progress, dualPurpose=false) {
  const shortage = Math.max(0, retreatCostOf(active, runtime) - runtime.energyUnits(active).length);
  let best = 0;
  const replyDamage=target=>Math.max(0,...cardAttacks(opponent.active,runtime)
    .filter(a=>Array.isArray(a.cost)&&attackMissing(a.cost,resolvedUnits(opponent.active,runtime))===0)
    .map(a=>estimateDamageAgainst(state,opponent.active,target,a,boardDamageEstimate(opponent,own,opponent.active,a,runtime).damage||0,runtime)));
  const threatened=!!opponent?.active&&replyDamage(active)>=hp(active);
  for (const c of own.bench) {
    let attackValue=0;
    for (const a of cardAttacks(c, runtime)) {
      if (!Array.isArray(a.cost) || attackMissing(a.cost, resolvedUnits(c, runtime)) !== 0) continue;
      const damage = opponent?.active?estimateDamageAgainst(state,c,opponent.active,a,boardDamageEstimate(own,opponent,c,a,runtime).damage||0,runtime):0;
      if(damage>=80||opponent?.active&&damage>=hp(opponent.active)||DISRUPTION_BASE[a.plan?.mechanic])
       attackValue=Math.max(attackValue,damage,DISRUPTION_BASE[a.plan?.mechanic]||0);
    }
    if(attackValue>0)best=Math.max(best,attackValue,retreatRankValue(own,opponent,strategy,runtime,c,shortage,state));
    // A retreat without an attack is justified only by visible
    // defensive benefit, not because promoting a different card scores
    // well on paper. Keep that benefit bounded and do not pay to expose
    // another immediately knocked-out Pokemon.
    else if(threatened&&replyDamage(c)<hp(c)&&prizes(active)>1)best=Math.max(best,Math.min(28,16*prizes(active)));
    // An attachment can do real work on the current Active while buying
    // access for a genuine reserve. Price this as optional flexibility,
    // not an instruction to retreat now or energy to an idle wall.
    else if(dualPurpose&&replyDamage(c)<hp(c)&&cardAttacks(c,runtime).some(a=>Array.isArray(a.cost)&&
      a.cost.every(t=>colorless(t)||own.strategyDeckProfile?.energy?.[t]>0||resolvedUnits(c,runtime).some(u=>u.includes(t)))&&
      attackMissing(a.cost,resolvedUnits(c,runtime))<=2&&((boardDamageEstimate(own,opponent,c,a,runtime).damage||0)>=80||DISRUPTION_BASE[a.plan?.mechanic]||conditionalDamageAttack(a))))
      best=Math.max(best,Math.min(65,Math.max(0,retreatRankValue(own,opponent,strategy,runtime,c,shortage,state))));
  }
  const full = best * 0.7;
  if (progress === undefined || progress === null || shortage <= 0) return full;
  const covered = Math.min(shortage, Math.max(0, progress));
  return full * (covered / shortage);
}

// A Bench route needs both its own attack cost and access to the Active
// spot. When a non-attacking Active blocks a ready Bench attacker, manual
// attachments to those two targets are sequential, not parallel. Skip
// this extra wait when a visible alternative could solve the obstruction,
// when retreat is disabled for another reason, or when a public attack
// threatens to remove the Active. No private-zone lookups.
function retreatAccessShortage(g,own,opponent,runtime,menu=null){
  const active=own.active;
  if(!active||!opponent?.active||g.retreatUsed||active.referenceCannotRetreatTurn===g.turnNumber||
    ['ASLEEP','PARALYZED','POISONED'].includes(active.statusCondition)||!own.bench.length)return 0;
  const shortage=Math.max(0,retreatCostOf(active,runtime)-resolvedUnits(active,runtime).length);
  if(!shortage)return 0;
  const payable=mon=>cardAttacks(mon,runtime).filter(a=>Array.isArray(a.cost)
    &&attackMissing(a.cost,resolvedUnits(mon,runtime))===0);
  const ready=(mon,minimum)=>payable(mon).some(a=>(boardDamageEstimate(own,opponent,mon,a,runtime).damage||0)>=minimum||DISRUPTION_BASE[a.plan?.mechanic]);
  if(ready(active,1)||!own.bench.some(c=>ready(c,80)))return 0;
  if(payable(opponent.active).some(a=>estimateDamageAgainst(g,opponent.active,active,a,
    boardDamageEstimate(opponent,own,opponent.active,a,runtime).damage||0,runtime)>=hp(active)))return 0;
  const solves=plan=>plan?.commands?.some(c=>['SWITCH','ATTACH_ENERGY','MOVE_ENERGY','MODIFY_RETREAT_COST'].includes(c));
  // In the fast preparation rank use a conservative potential check;
  // in the final override the actual legal menu is available.
  const alternative=menu?menu.some(a=>a.type==='retreat'||solves(effectPlan(own,a,runtime))):
    own.hand.some(c=>c.kind!=='energy'&&solves(runtime.record(c)?.mainPlan))||
    field(own).some(c=>runtime.record(c)?.abilities?.some(a=>solves(a.plan)));
  return alternative?0:shortage;
}

function preparationRank(g, own, opponent, action, strategy, runtime) {
  const base=localPreparation(g,own,opponent,action,strategy,runtime);
  if(!strategy.line||base<=0)return base;
  const delta=lineAdjustment(strategy.line,own,opponent,action,runtime);
  return base+Math.max(-base*.45,delta);
}
function localPreparation(g, own, opponent, action, strategy, runtime) {
  const { phase, deck, profile, behind } = strategy;
  const {setup:opening,finish:finishing}=strategy.objective?.priorities||{setup:0.33,finish:0.33};
  const supply = profile.energy;
  const power = card => card ? attackPotential(card, [], supply, resolvedUnits(card, runtime)) : 0;
  if (action.type === 'bench_basic') {
    const card = own.hand.find(c => id(c) === action.cardId);
    if (!card) return 0;
    if(counterDevelopment(own,card,runtime)&&field(own).filter(c=>runtime.record(c)?.abilities?.some(a=>a.plan?.mechanic==='ADRENA_BRAIN'&&!a.plan.ownRocket)).length<2)return 110;
    // Benching is a commitment, not a default: weigh what the card does
    // from the Bench (line development, bench-functioning support, a
    // disruption attacker with a promotion plan, a hand-entry trigger)
    // against exposure to public bench threats, duplicate lines, and the
    // bench space later search and development plays still need.
    const species = card.species || card.name;
    const role = openingRole(card, profile);
    const evolves = profile.evolutionLines[species] || 0;
    // Deployed counts the candidate's whole evolution line, not only
    // stacks whose top species matches exactly: an evolved stack is
    // registered under its final stage's species, so exact matching
    // priced a completed line's Basic as an undeployed first body
    // (full development value, no redundancy discount).
    const lineSpecies = evolutionLineSet(profile.attackRoutes, species);
    const deployed = field(own).filter(c => lineSpecies.has(c.species || c.name)).length;
    const evolutionInHand = own.hand.some(c => c.kind === 'pokemon' && c.evolvesFrom === species);
    let roleValue = 0;
    let entryHold = 0;
    if (role.entry) {
      // A hand-entry trigger pays immediately, unlike a deferred line: a
      // deck search or draw on entry is worth roughly the card it finds,
      // scaled by how much deck is left to find it in. With a nearly empty
      // deck the trigger is close to worthless and only the exposure of a
      // two-prize Bench Pokemon remains.
      const entryCommands = (card.abilities || [])
        .filter(a => String(a.text || '').replace(/\s+/g, '').includes('このカードを手札からベンチに出したとき')
          || String(a.plan?.mechanic || '').startsWith('ABILITY_ENTRY') || /_ENTRY$/.test(String(a.plan?.mechanic || ''))
          || a.plan?.fromHand === true || a.plan?.trigger === 'PLAY_FROM_HAND')
        .flatMap(a => a.plan?.commands || []);
      const findsCard = entryCommands.includes('SEARCH_DECK') || entryCommands.includes('DRAW');
      const deckLeft = Number.isInteger(own.deckCount) ? own.deckCount : 20;
      // A search-entry Pokemon is a reserve, not a default Bench play:
      // benching it spends a Bench slot and exposes its Prizes, so it is
      // only worth that when the hand is actually in trouble (no
      // Supporter to play, a thin hand, no Energy for an Active that
      // cannot attack, an empty Bench) or the searched card is the
      // decisive play. With a comfortable hand it stays in hand.
      const supporterGap = !own.turnLimits?.supporterUsed
        && !own.hand.some(c => c.cardType === 'SUPPORTER');
      const activeStuck = own.active && !own.hand.some(c => c.kind === 'energy')
        && !cardAttacks(own.active, runtime).some(a => Array.isArray(a.cost)
          && attackMissing(a.cost, resolvedUnits(own.active, runtime)) === 0
          && ((boardDamageEstimate(own, opponent, own.active, a, runtime).damage || 0) > 0 || DISRUPTION_BASE[a.plan?.mechanic]));
      const handInTrouble = supporterGap || own.hand.length <= 4 || activeStuck
        || own.bench.length === 0;
      if (findsCard && !handInTrouble) {
        roleValue = Math.max(roleValue, 6);
        entryHold = 20 + 16 * Math.max(0, prizes(card) - 1);
      } else {
        roleValue = Math.max(roleValue, findsCard ? 26 + 24 * Math.min(1, deckLeft / 10) : 26);
      }
    }
    const benchJob = benchJobNow(card, g, own, runtime);
    if (benchJob) roleValue = Math.max(roleValue, 36);
    if (role.strongLine) roleValue = Math.max(roleValue, 22);
    const dv = disruptionValue(card, own, opponent, strategy, runtime);
    if (dv > 0) {
      const active = own.active;
      const canRetreat = active && retreatCostOf(active, runtime) <= resolvedUnits(active, runtime).length + (own.hand.some(c => c.kind === 'energy') ? 1 : 0);
      const promotion = !own.bench.length || (canRetreat && (supportRole(active, runtime) || activeValue(active, own, opponent, strategy, runtime) < dv + power(card)));
      roleValue = Math.max(roleValue, promotion ? dv * 0.55 : 6);
    }
    // The benching base value is earned only by a Pokemon with a job
    // now: an evolution line to develop, a Bench ability that works
    // now, a hand-entry trigger, the deck plan's attacker, or a
    // disruption attack worth promoting. A reactive ability counts as
    // a job only on the turn its condition (an own knockout during the
    // opponent's last turn) actually holds. Without a job the base
    // value is zero and the fixed prize liability applies instead,
    // independent of the public bench threat, so a jobless body is not
    // benched just because a slot is open.
    const reactiveReady = role.reactive && reactiveConditionMet(g, own);
    if (reactiveReady) roleValue = Math.max(roleValue, 30);
    // An evolution for this Basic already in hand is a job on its own:
    // developmentBonus treats the same evidence as realized development,
    // and it keeps the bench gate correct even if a profile source ever
    // under-registers a line the deck actually contains.
    const hasJob = evolves > 0 || evolutionInHand || benchJob || role.entry
      || role.strongLine || (role.planAttacker && !role.reactive) || dv > 0 || reactiveReady;
    const lineValue = (evolves ? (deployed ? (evolutionInHand ? 14 : 4) : 18 + 14 * opening) : 0)
      + Math.min(18, power(card) * 0.12) + (deck === 'evolution' ? Math.min(28, evolves * 6) * opening : 0);
    const threat = benchThreat(opponent, runtime);
    const exposure = threat * (6 + (prizes(card) - 1) * 20 + (hp(card) <= 70 ? 16 : 0) + (hp(card) <= 40 ? 8 : 0));
    const space = own.bench.length >= 4 ? 30 : own.bench.length === 3 ? 12 : 0;
    const redundancy = deployed && !evolutionInHand && own.bench.length >= 2 ? (deployed >= 2 ? 30 : own.bench.length >= 3 ? 22 : 16) : 0;
    const develop=phase==='setup'&&own.deckCount>=10&&own.bench.length<4&&deployed<2&&
      (role.strongLine&&evolves||role.support||evolutionInHand)&&own.prizes>2&&opponent.prizes>2;
    return (hasJob&&develop?24+redundancy*.75+space*.5:0)+(hasJob ? (own.bench.length === 0 ? 95 : 8) + 10 * opening : 0) + roleValue + lineValue
      - exposure - entryHold - (roleValue >= 40 ? space * 0.4 : space) - redundancy
      - (hasJob ? 0 : (prizes(card) - 1) * JOBLESS_BENCH_LIABILITY)
      - (own.bench.length ? 30 * finishing : 0);
  }
  if (action.type === 'attach_energy') {
    const energy = own.hand[action.cardIndex];
    const active = action.target === 'active';
    const target = active ? own.active : own.bench[action.target];
    if (energy?.kind !== 'energy' || !target) return 0;
    const prepared = { ...target, energyCards: [...(target.energyCards || []), energy] };
    const gain = power(prepared) - power(target);
    const evolutionGain=knownEvolutionAttachmentGain(own,target,energy,power,profile);
    const growth=Math.min(40,Math.max(0,evolutionGain-Math.max(0,gain))*(0.9+0.45*opening));
    const useful=gain>0.001||evolutionGain>0.001;
    const planned=[strategy.plan?.primary,strategy.plan?.backup].find(r=>r?.targetId===id(target));
    const continuity=useful&&planned?.missingEnergy>0?Math.min(10,Math.max(gain,evolutionGain)*.2):0;
    let rank = Math.min(85, gain * (active ? 2.2 : 1.65)) + growth + continuity +
      (active && useful ? 12*finishing : 0) +
      (!active && useful && Math.max(0, ...own.bench.map(power)) < 40 ? 22 : 0);
    // Making the Active able to attack this turn is immediate pressure;
    // developing the Bench while the Active still cannot attack defers all
    // value to a later turn and risks stranding a support Active.
    const payableNow = c => cardAttacks(c, runtime).some(a => Array.isArray(a.cost)
      && attackMissing(a.cost, resolvedUnits(c, runtime)) === 0
      && ((boardDamageEstimate(own, opponent, c, a, runtime).damage || 0) > 0 || DISRUPTION_BASE[a.plan?.mechanic]));
    if (active && !payableNow(target) && payableNow(prepared)) rank += 18;
    if (!active && own.active && !payableNow(own.active)
      && retreatCostOf(own.active, runtime) > resolvedUnits(own.active, runtime).length) {
      // A blocked Bench still needs development when nobody can attack.
      // Discount the access penalty if this reserve is closer to attacking
      // than the Active and no ready attacker would benefit from retreat.
      const gap = c => Math.min(Infinity, ...cardAttacks(c, runtime)
        .filter(a => Array.isArray(a.cost) && (DISRUPTION_BASE[a.plan?.mechanic] ||
          boardDamageEstimate(own, opponent, c, a, runtime).damage >= 80))
        .map(a => attackMissing(a.cost, resolvedUnits(c, runtime))));
      rank -= useful && !own.bench.some(payableNow) && gap(prepared) < gap(own.active) ? 6 : 12;
    }
    // Attaching to the Active can be the first half of a retreat: when the
    // attachment makes the retreat cost payable and a Bench Pokemon is
    // worth more in the Active spot (a payable disruption attack, a main
    // attacker) than the current Active, credit the attachment with most
    // of that retreat's value so the two-step line competes fairly.
    // Energy beyond an already payable main attack, or onto a Pokemon
    // whose role is to knock itself out, is usually wasted while a
    // reserve attacker is still short.
    const readyAttack = cardAttacks(target, runtime).some(a => Array.isArray(a.cost)
      && attackMissing(a.cost, resolvedUnits(target, runtime)) === 0
      && ((boardDamageEstimate(own, opponent, target, a, runtime).damage || 0) >= 100 || DISRUPTION_BASE[a.plan?.mechanic])
      && resolvedUnits(prepared, runtime).length > a.cost.length);
    if (readyAttack) rank -= 34;
    const selfKnockout = runtime.record?.(target)?.abilities?.some(a => a.plan?.selfKnockout === true);
    const selfBestDamage = Math.max(0, ...cardAttacks(target, runtime).map(a => boardDamageEstimate(own, opponent, target, a, runtime).damage || 0));
    const evolutionInHand = own.hand.some(c => c.kind === 'pokemon' && c.evolvesFrom === (target.species || target.name));
    if (selfKnockout) rank -= selfBestDamage >= 80 || evolutionInHand ? 26 : 90;
    // An attachment that enables no attack, no known evolution and no
    // Energy-gated Ability is a wasted resource: a zero-cost disruption
    // Active or an already-ready Bench Pokemon gains nothing from it,
    // while the Energy in hand could develop the main line next turn.
    // Retreat-enabling attachments are credited separately below.
    const abilityEnergy = runtime.record?.(target)?.abilities?.some(a =>
      (a.plan?.type === energy.energyType || a.plan?.mechanic === 'ADRENA_BRAIN' && energy.energyType === '悪')
      && !resolvedUnits(target, runtime).some(u => u.includes(energy.energyType)));
    const knownProfile = Boolean(profile?.evolutionLines || profile?.planningRoutes);
    if (!useful && !abilityEnergy && (active || knownProfile)) rank -= 38;
    // A wall (a support or stall Pokemon whose whole line tops out at
    // weak attacks and which is not the planned attacker) should not
    // absorb the turn's Energy just to swing weakly: the Energy is
    // worth more held for the main line, on the Bench or in hand.
    // Exempt attachments that open an Energy-gated Ability, a
    // disruption attack, or a knockout this turn; retreat-enabling
    // attachments are credited separately below. Playtest 2026-12-21.
    const role = openingRole(target, profile);
    const attacks = cardAttacks(target, runtime);
    const bestDamage = Math.max(0, ...attacks.map(a => boardDamageEstimate(own, opponent, target, a, runtime).damage || 0));
    const disruption = attacks.some(a => DISRUPTION_BASE[a.plan?.mechanic]);
    const knockout = active && opponent?.active && attacks.some(a => Array.isArray(a.cost)
      && attackMissing(a.cost, resolvedUnits(prepared, runtime)) === 0
      && (boardDamageEstimate(own, opponent, prepared, a, runtime).damage || 0) >= hp(opponent.active));
    // Charging a Bench reserve on a turn the Active already takes a
    // knockout is useful preparation, not wall parking; a conditional/
    // scaling-damage role is a real attacker, not a wall.
    const knockoutReady = !active && own.active && opponent?.active
      && cardAttacks(own.active, runtime).some(a => Array.isArray(a.cost)
        && attackMissing(a.cost, resolvedUnits(own.active, runtime)) === 0
        && (boardDamageEstimate(own, opponent, own.active, a, runtime).damage || 0) >= hp(opponent.active));
    const conditional = attacks.some(conditionalDamageAttack);
    const supportWall = supportRole(target, runtime)
      || runtime.record?.(target)?.abilities?.some(a => /DRAW|SEARCH/.test(a.plan?.mechanic || ''));
    if (!(planned?.damage >= 80) && !abilityEnergy && !disruption && !knockout && !knockoutReady && !conditional
      && knownProfile && (role.lineDamage < 80 && bestDamage < 80 || supportWall && role.lineDamage < 120 && bestDamage < 120)) rank -= 58;
    if (active && own.bench.length) {
      const unitsAfter = resolvedUnits(prepared, runtime).length;
      const unitsBefore = resolvedUnits(target, runtime).length;
      const cost = retreatCostOf(target, runtime);
      // Credit only when a Bench Pokemon can actually use the Active
      // spot now (a meaningful payable attack or a disruption lock);
      // otherwise the Energy is parked on a wall/self-KO Active.
      const readyBench = own.bench.some(c => cardAttacks(c, runtime).some(a => Array.isArray(a.cost)
        && attackMissing(a.cost, resolvedUnits(c, runtime)) === 0
        && ((boardDamageEstimate(own, opponent, c, a, runtime).damage || 0) >= 80 || DISRUPTION_BASE[a.plan?.mechanic])));
      const best = Math.max(0, ...own.bench.map(c => retreatRankValue(own, opponent, strategy, runtime, c, cost, g)));
      if (cost > unitsBefore && unitsAfter > unitsBefore) {
        if (readyBench && best > 0) {
          // The release credit is prorated by the share of the
          // shortage this attachment covers (see
          // retreatReleaseValue): completing the cost earns the
          // full release, and closing part of a larger shortage
          // earns that share instead of nothing.
          const credit = retreatReleaseValue(own, opponent, strategy, runtime, target, g, unitsAfter - unitsBefore);
          // When the attachment still leaves the Active unable to
          // attack, its only work this turn is paying the retreat into
          // the ready Bench attacker: value it as that retreat line
          // alone, never stacked with attack-development credit for a
          // Pokemon that is about to leave. Playtest 2026-12-28.
          if (credit > 0) rank = payableNow(prepared) ? Math.max(rank, credit) : credit;
        }
      } else if (cost <= unitsBefore && readyBench && best > 0 && !payableNow(prepared)) {
        // The retreat is already payable without this Energy: parking
        // the turn's attachment on an Active that is about to leave
        // for the ready Bench attacker buys no attack and strands or
        // discards the Energy. Playtest 2026-12-28.
        rank -= 46;
      }
    }
    return rank;
  }
  if (action.type === 'evolve') {
    const evolved = own.hand.find(c => id(c) === action.cardId);
    const target = field(own).find(c => id(c) === action.targetInstanceId);
    if (!target || !evolved) return 0;
    const gain = power({ ...evolved, energyCards: target.energyCards }) - power(target);
    // The next known stage and newly available recurring hand supply
    // count as development, not an invented draw or future legal evolution.
    let future=0;
    {
      const next=own.hand.filter(c=>c.kind==='pokemon'&&c.evolvesFrom===(evolved.species||evolved.name));
      const projected=Math.max(0,...next.map(c=>power({...c,energyCards:target.energyCards||[]})));
      const recon=runtime.record(evolved)?.abilities?.some(a=>['RECON','DASH','ABILITY_DRAW_CARDS','HAND_LIMIT_DRAW_ABILITY'].includes(a.plan?.mechanic));
      future=Math.min(22,Math.max(0,projected-power(target))*0.18)+(recon?12:0);
      const counter=runtime.record(evolved)?.abilities?.find(a=>a.plan?.mechanic==='MASS_PLACE_COUNTERS'&&a.plan.selfKnockout===true&&a.plan.target==='choice'&&!a.plan.predicate);
      // Preparing a known sacrificial support line is not authorization to
      // use it: value it only for a visible knockout target and with reserves.
      if(counter&&own.bench.length>=2&&opponent.prizes>2&&field(opponent).some(c=>hp(c)<=counter.plan.amount*10&&prizes(c)>=2))future+=18;
    }
    return 31 + Math.max(-26, Math.min(45, gain)) + Math.min(33, Math.max(0, evolved.hp - target.hp) * 0.3) +
      (deck === 'evolution' ? 18*opening : 0)+future;
  }
  if (action.type === 'retreat') {
    const replacement = own.bench.find(c => id(c) === action.benchInstanceId);
    return replacement ? retreatRankValue(own, opponent, strategy, runtime, replacement, action.energyIds?.length || 0, g) : 0;
  }
  if (action.type === 'play_stadium') {
    // Playing a Stadium is free: it costs neither the Supporter nor
    // the attack, so it must outrank attacking now or it never happens.
    if (!g.stadium) return 190;
    return g.stadiumOwner === own.id ? 6 : 250;
  }
  if (!['play_item', 'play_supporter', 'use_ability', 'use_stadium'].includes(action.type) || action.referenceTrainerCoinStart) return 0;
  const plan = effectPlan(own, action, runtime);
  const repeatedGain = repeatedEnergyMoveGain(own,action,runtime);
  if (repeatedGain !== null) return Math.max(0, Math.min(100,repeatedGain*2));
  // A Supporter whose whole effect cannot happen this turn is priced
  // below doing nothing (the Supporter cost, unclamped): without this
  // judgment its terms all score zero and the clamped total merely
  // ties with passing, so "this does nothing" was never actually
  // decided in the main body (base audit H13; the baseline fallback
  // has had the same judgment since #545).
  if (action.type === 'play_supporter' && !supporterEffectiveThisTurn(g, own, opponent, action, runtime)) return -18;
  if (plan?.mechanic === 'ENERGY_SWITCH') {
    const energyId = action.selections?.energy?.[0], destinationId = action.selections?.attachTo?.[0];
    const target = field(own).find(card => id(card) === destinationId);
    const source = field(own).find(card => card.energyCards?.some(energy => id(energy) === energyId));
    if (!source || !target || source === target) return 0;
    const energy = source.energyCards.find(card => id(card) === energyId);
    const gain = power({ ...target, energyCards: [...(target.energyCards || []), energy] }) - power(target);
    const loss = power(source) - power({ ...source, energyCards: source.energyCards.filter(card => id(card) !== energyId) });
    return Math.max(0, Math.min(90, 13 + gain * 1.6 - loss * 0.85));
  }
  if(plan?.mechanic==='ROSA'){
    const target=field(own).find(c=>id(c)===action.selections?.attachTo?.[0]);
    const cards=(action.selections?.cards||[]).map(i=>own.discard.find(c=>id(c)===i)).filter(Boolean);
    if(!target||!cards.length)return -18;
    const before=resolvedUnits(target,runtime),after=resolvedUnits({...target,energyCards:[...(target.energyCards||[]),...cards]},runtime);
    let best=0;
    for(const m of cardAttacks(target,runtime)){
      if(!Array.isArray(m.cost)||m.plan?.costOverride)continue;
      const b=attackMissing(m.cost,before),a=attackMissing(m.cost,after);
      if(a>=b)continue;
      const damage=boardDamageEstimate(own,opponent,target,m,runtime).damage||0;
      if(damage>=80||DISRUPTION_BASE[m.plan?.mechanic])best=Math.max(best,Math.min(160,damage*.65*(b-a)/(1+a)+(a===0?45:0)));
    }
    return best?best-8:-18;
  }
  const commands = plan?.commands || [];
  const hand = own.hand.length;
  const gaps=own.strategyDeckProfile?.inventory&&needsDevelopment(own,opponent,strategy.objective)&&
    (commands.includes('DRAW')||commands.includes('SEARCH_DECK'))?openingGaps(own,runtime):null;
  const draw = commands.includes('DRAW') && own.deckCount > 2 ? Math.max(0, (4+2*opening) - hand) * 9+
    (gaps&&action.type!=='play_item'?24*Number(gaps.energy)+18*Number(gaps.evolution)+12*Number(gaps.bench):0) : 0;
  // The gap bonuses below pay for a search because it can fetch the
  // card that fills the gap. Deck composition is public and every
  // other zone of our own deck is visible, so when every copy of the
  // filling card is already accounted for outside the deck (hand,
  // discard, field), the search cannot find its target and the bonus
  // is not paid. Copies hidden in the face-down Prizes stay possible,
  // so a filler counts as exhausted only when all copies are seen.
  const gapRemains = { energy: false, evolution: false, bench: false };
  if (gaps) {
    const inventory = own.strategyDeckProfile.inventory;
    const seenSpecies = new Map();
    for (const c of [...own.hand, ...(own.discard || []), ...field(own)]) {
      const n = c.species || c.name;
      if (n) seenSpecies.set(n, (seenSpecies.get(n) || 0) + 1);
    }
    gapRemains.evolution = field(own).some(mon => {
      const n = mon.species || mon.name;
      if (own.hand.some(h => h.evolvesFrom === n)) return false;
      return inventory.some(e => e.from === n && e.count - (seenSpecies.get(e.name) || 0) > 0);
    });
    gapRemains.bench = inventory.some(e => e.kind === 'pokemon' && e.basic &&
      e.count - (seenSpecies.get(e.name) || 0) > 0);
    const seenEnergy = {};
    for (const c of [...own.hand, ...(own.discard || [])])
      if (c.kind === 'energy' && c.energyType) seenEnergy[c.energyType] = (seenEnergy[c.energyType] || 0) + 1;
    for (const mon of field(own)) for (const e of mon.energyCards || [])
      if (e.energyType) seenEnergy[e.energyType] = (seenEnergy[e.energyType] || 0) + 1;
    const neededTypes = new Set();
    for (const mon of field(own)) {
      const n = mon.species || mon.name;
      for (const route of own.strategyDeckProfile?.attackRoutes || [])
        if (route.name === n || route.from === n)
          for (const attack of route.attacks || []) for (const t of attack.cost || [])
            if (!colorless(t)) neededTypes.add(t);
    }
    gapRemains.energy = neededTypes.size
      ? [...neededTypes].some(t => (supply?.[t] || 0) - (seenEnergy[t] || 0) > 0)
      : Object.keys(supply || {}).some(t => (supply[t] || 0) - (seenEnergy[t] || 0) > 0);
  }
  let gapBonus = 0;
  if (gaps?.energy && (commands.includes('ATTACH_ENERGY') || /energy/i.test(plan.category || ''))) {
    if (gapRemains.energy) gapBonus = 48;
    else if ((gaps.bench && gapRemains.bench) || (gaps.evolution && gapRemains.evolution)) gapBonus = 16;
  } else if ((gaps?.bench && gapRemains.bench) || (gaps?.evolution && gapRemains.evolution)) gapBonus = 16;
  let search = commands.includes('SEARCH_DECK') && own.deckCount > 0 ? (11+19*opening)+gapBonus : 0;
 // Scope-specific value: direct evolution+Energy search can finish a
 // known next stage, whereas a generic second category is not itself
 // evolution. Price only an eligible waiting target and a copy that
 // is not already in the hand/on the field/discard; keep uncertain
 // face-down Prizes as a possibility, not as a guaranteed card.
 if(action.type==='play_supporter'&&commands.includes('SEARCH_DECK')&&commands.includes('ADD_TO_HAND')&&
   (plan.mechanic==='HILDA'||plan.category==='evolution'||plan.categories?.includes('evolution'))&&own.deckCount>0&&own.prizes>2){
  const seen=[...own.hand,...(own.discard||[]),...field(own).flatMap(c=>[c,...(c.evolutionCards||[])])];
  const inventory=own.strategyDeckProfile?.inventory||[];
  const useful=field(own).some(c=>c.enteredTurn<g.turnNumber&&c.evolvedTurn!==g.turnNumber&&
   !own.hand.some(h=>h.evolvesFrom===speciesOf(c))&&inventory.some(row=>row.kind==='pokemon'&&row.from===speciesOf(c)&&
    (row.power>=80||runtime.referenceRecord?.(row.print)?.abilities?.some(a=>a.plan?.commands?.some(k=>['DRAW','SEARCH_DECK','ATTACH_ENERGY','PLACE_DAMAGE_COUNTERS'].includes(k))))&&
    seen.filter(x=>String(x.validationReference?.officialCardId??x.officialCardId)===row.print).length<row.count));
  if(useful)search+=28;
 }
  if (plan?.mechanic === 'DECK_ORDER_SELECT' && plan.search && plan.side === 'own') {
    // Searched cards go on top of the deck, not into the hand: they only
    // convert this turn when a draw effect can still be used after this
    // card, and otherwise merely fix the next draw. Without a draw combo
    // or a stuck hand that is not worth a Supporter, so do not waste it.
    const drawReady = field(own).some(mon => (runtime.record?.(mon)?.abilities || []).some(a =>
        a.plan?.commands?.includes('DRAW') &&
        !own.turnLimits?.abilityUses?.[id(mon) + ':' + a.effectId])) ||
      own.hand.some(c => id(c) !== action.cardId &&
        runtime.record?.(c)?.mainPlan?.commands?.includes('DRAW') &&
        runtime.record?.(c)?.category === 'item');
    const stuck = hand <= 3 || Boolean(gaps?.energy || gaps?.evolution || gaps?.bench);
    search = drawReady ? search + 26 : stuck ? Math.min(search, 24) : 0;
  }
  const energy = commands.includes('ATTACH_ENERGY') && Math.max(0, ...own.bench.map(power)) < 75 ? 22 : 0;
  // An energy search that can fetch exactly the types a main attack is
  // missing converts into that attack: attach-by-effect searches enable it
  // this turn, hand searches next turn. Deck composition is public, so the
  // remaining count of each type is known without seeing the deck order.
  let enabling = 0;
  if (commands.includes('SEARCH_DECK') && own.deckCount > 0 &&
      (commands.includes('ATTACH_ENERGY') || commands.includes('ADD_TO_HAND'))) {
    const sourceCard = own.hand.find(c => id(c) === action.cardId);
    const text = runtime.record(sourceCard)?.text || sourceCard?.text || '';
    if (text.includes('エネルギー') || plan?.mechanic === 'AKAMATSU') {
      const seen = {};
      for (const c of [...own.hand, ...(own.discard || [])]) if (c.kind === 'energy' && c.energyType) seen[c.energyType] = (seen[c.energyType] || 0) + 1;
      for (const mon of field(own)) for (const e of mon.energyCards || []) if (e.energyType) seen[e.energyType] = (seen[e.energyType] || 0) + 1;
      const remaining = type => type === '*' ?
        Object.entries(supply || {}).some(([t, n]) => n - (seen[t] || 0) > 0) :
        (supply?.[type] || 0) - (seen[type] || 0) > 0;
      for (const mon of field(own)) {
        const attacks = cardAttacks(mon, runtime);
        attacks.forEach((attack, attackIndex) => {
          const dmg = boardDamageEstimate(own, opponent, mon, attack, runtime).damage || 0;
          if ((dmg < 100 && !DISRUPTION_BASE[attack.plan?.mechanic]) || !Array.isArray(attack.cost)) return;
          const missing = missingTyped(attack.cost, resolvedUnits(mon, runtime));
          if (!missing.length || missing.length > 2 || !missing.every(remaining)) return;
          const value = dmg * 0.45 + attackPlanBonus(g, g.turnPlayer, { type: 'attack_turn', attackIndex }, runtime);
          enabling = Math.max(enabling, value * (commands.includes('ATTACH_ENERGY') ? 0.55 : 0.4));
        });
      }
    }
  }
  const pressure = commands.some(c => ['MOVE_DAMAGE_COUNTERS', 'PLACE_DAMAGE_COUNTERS', 'SWITCH'].includes(c)) ?
    behind ? 26 : 10+16*finishing : 0;
  const healing = commands.includes('HEAL_DAMAGE') ? Math.min(26, (own.active.damage || 0) * 0.3) : 0;
  // Hand-reset disruption is priced from what the reset actually
  // does, not from a fixed condition: the opponent's hand — its public
  // size, discounted by the redraw the card deals (a bottom return
  // buries the hand, a shuffle can deal part of it back) and by the
  // draw/search supporters already spent into the public discard,
  // which a fresh hand cannot redraw — minus, for a reset that also
  // resets my own hand, the cards of mine it gives up beyond my own
  // redraw. A reset of only my own hand is a rebuild and earns no
  // disruption value here; its draw is priced by the draw term above.
  let disruption = 0;
  {
    const played = own.hand.find(c => id(c) === action.cardId);
    const reset = handResetProfile(plan, runtime.record?.(played)?.text || played?.text);
    if (reset && reset.scope !== 'own') {
      const oppHand = Number.isInteger(opponent.handCount) ? opponent.handCount :
        (opponent.hand?.length ?? 0);
      const drawn = Math.min(reset.drawOpp, opponent.deckCount ?? reset.drawOpp);
      const redrawQuality = reset.model === 'bottom' ? 0.55 : 0.7;
      let value = Math.max(0, oppHand * 0.9 - drawn * redrawQuality) * 4.5;
      if (value > 0) {
        const spentRebuild = (opponent.discard || []).filter(c => {
          const cs = runtime.record?.(c)?.mainPlan?.commands || [];
          return cs.includes('DRAW') || cs.includes('SEARCH_DECK');
        }).length;
        value += Math.min(6, spentRebuild * 2);
        if (behind) value *= 1.25;
      }
      if (reset.scope === 'both')
        value -= Math.max(0, hand - reset.drawMe) * 3.5;
      disruption = value;
    }
  }
  // A gust is worth what it removes — but only through the attack
  // that follows it this turn. When that attack knocks the dragged
  // target out, the removal is certain: the target's future (the
  // grown threat, invested Energy and engine Ability that leave the
  // board with it) counts in full, plus the Prizes the knockout
  // itself takes now. When the attack connects but cannot finish
  // the target, the target may retreat back to the Bench and the
  // removal is only partial — and when another opposing Pokemon
  // (the Active included) could have been knocked out by the same
  // attack instead, choosing an unfinishable target also forfeits
  // that certain knockout, so the partial credit drops further.
  // When no attack this turn can damage the target at all, the
  // gust buys nothing this turn and earns no value here;
  // supporterEffectiveThisTurn prices such a gust as ineffective
  // outright. The comparison against attacking now is unchanged:
  // the direct attack scores and the followup evaluation still
  // decide.
  let gust = 0;
  if (commands.includes('FORCE_SWITCH')) {
    const target = opponent.bench.find(c => id(c) === action.selections?.bench?.[0]);
    if (target && hp(target) > 0) {
      const profile = gustTargetProfile(target, opponent, runtime);
      const bestDamage = payableDamageAgainst(g, own, opponent, target, runtime);
      if (bestDamage >= hp(target)) {
        gust = profile.value + prizes(target) * 22;
      } else if (bestDamage > 0) {
        const knockoutElsewhere =
          (opponent.active && hp(opponent.active) > 0 &&
            payableDamageAgainst(g, own, opponent, opponent.active, runtime) >= hp(opponent.active)) ||
          opponent.bench.some(c => c !== target && hp(c) > 0 &&
            payableDamageAgainst(g, own, opponent, c, runtime) >= hp(c));
        gust = profile.value * (knockoutElsewhere ? 0.2 : 0.45);
      }
    }
  }
  const cost = (action.type === 'play_supporter' ? 18 : 0) +
    (commands.includes('DISCARD') ? (action.selections?.discard?.length || 0) * 7 : 0) +
     (commands.includes('SEARCH_DECK') && commands.includes('DISCARD') ?
       [...(action.selections?.discard||[]),...(action.selections?.discardCost||[])].reduce((sum,ident)=>{
        const card=own.hand.find(c=>id(c)===ident),source=own.hand.find(c=>id(c)===action.cardId);
        if(!card)return sum;
        // The completing-part opportunity rides uncompressed: the
        // x0.48 search-cost factor prices ordinary resources, but a
        // delayed first attack loses whole turns, not a fraction of
        // the Energy's scarcity price. discardResourceCost already
        // includes the opportunity, so compress only the rest.
        const price=discardResourceCost(own,card,source,runtime,strategy.plan);
        const opportunity=discardOpportunityCost(own,card,strategy.plan,runtime);
        return sum+(price-opportunity)*0.48+opportunity;
       },0):0);
  const sacrifice = selfKnockoutAssessment(g, own, opponent, action, runtime);
  if (sacrifice) return sacrifice.rank;
  return Math.max(0, draw + search + energy + enabling + pressure + healing + disruption + gust - cost) -
    deckRiskCost(g, own, opponent, action, plan, commands, runtime, { opening, gapBonus, enabling });
}

// Deck-out awareness (playtest 2026-12-29, tournament decks): a game
// is lost when the turn draw cannot be made, so the deck is a
// survival resource, not a free one. The terms in localPreparation
// price what a draw or search GAINS, but nothing priced what it
// BURNS: a search Supporter was replayed at eleven cards in hand,
// and two deck searches were chained at twelve cards in the deck,
// until the deck ran out under a 3-0 Prize lead. Two general
// charges, both computed from the deck count and the Prizes still
// needed (never card names):
//  - a thin deck (twelve or fewer) no longer pays the generic
//    "any card helps" search base (11+19*opening, the amount the
//    search term adds) when the search fills no gap and enables
//    no attack — only a concrete payoff remains worth burning for;
//  - an action that would leave the deck unable to cover the turn
//    draws still needed to close the game (Prizes remaining, plus
//    a two-turn spare) is charged per card of shortfall, so only a
//    concrete payoff (a gap filled, an attack enabled) outbids it.
// Hand resets shuffle the hand back in, and deck-order effects keep
// their cards in the deck: neither consumes the deck. The charge is
// subtracted after the zero clamp, like the ineffective-Supporter
// judgment, so a wasteful burn scores below doing nothing instead
// of tying with it.
function deckRiskCost(g, own, opponent, action, plan, commands, runtime, { opening, gapBonus, enabling }) {
  if (!plan || !Number.isInteger(own.deckCount)) return 0;
  if (plan.mechanic === 'DECK_ORDER_SELECT') return 0;
  const played = own.hand.find(c => id(c) === action.cardId);
  if (handResetProfile(plan, runtime.record?.(played)?.text || played?.text)) return 0;
  let consumed = 0;
  if (commands.includes('DRAW')) consumed = Math.max(consumed, plan.amount > 0 ? plan.amount : 3);
  if (commands.includes('SEARCH_DECK') &&
      (commands.includes('ADD_TO_HAND') || commands.includes('BENCH_FROM_ZONE')))
    consumed = Math.max(consumed, plan.amount > 0 ? plan.amount : 1);
  if (!consumed) return 0;
  let risk = 0;
  const shortfall = (own.prizes + 2) - (own.deckCount - consumed);
  if (shortfall > 0) risk += shortfall * 16;
  if (own.deckCount <= 12 && gapBonus <= 0 && enabling <= 0) risk += 11 + 19 * opening;
  return risk;
}

// Whether the evolution stages a route still needs are publicly
// exhausted: a stage that is neither in hand nor possibly in the
// deck (the deck is empty, or every copy is already in the discard)
// can never arrive, so the line cannot be developed no matter how
// much Energy its most advanced individual carries. Mirrors
// lineBlocked's public accounting; unseen copies are never treated
// as known prizes.
function routeStagesBlocked(candidate, row, own, profile, routes) {
  if (!row?.steps) return false;
  const name = c => c?.species || c?.name;
  const stages = [];
  if (row.steps >= 2) {
    const top = (routes || []).find(r => r.name === row.destination);
    if (!top?.from) return true;
    stages.push(top.from);
  }
  stages.push(row.destination);
  for (const stage of stages) {
    if (own.hand.some(c => name(c) === stage)) continue;
    const total = profile.pokemonCopies?.[stage];
    if (own.deckCount === 0 || (total && (own.discard || []).filter(c => name(c) === stage).length >= total)) return true;
  }
  return false;
}

function choosePublicReplacement(g, actor, legalActions, runtime) {
  const own = g.players.find(side => side.id === actor);
  const opponent = g.players.find(side => side.id !== actor);
  const turns = g.turnPlayer !== actor ? 1 : g.attackUsed ? 2 : 0;
  const forecast = futureTurn({ ...g, pendingReferenceChoice: undefined, referenceAttackTurnPending: undefined }, actor, turns);
  const options = legalActions.filter(a => a.type === 'resolve_reference_choice' && a.benchInstanceId).slice(0, 8);
  // Line progress per field individual, from the same route rows the
  // plan is built from: for each roster card, the turns until its
  // best route can attack (max of evolution steps and missing
  // Energy). The wall scoring below charges a flat penalty per
  // attached Energy, which inverts progress inside a line: the
  // individual carrying the line's Energy ranked behind its
  // untouched copy, so the promotion reset the line's progress from
  // one Energy short to two and the route never attacked (playtest
  // 2026-12-29, evening match). The credit is scoped to the
  // head-to-head inside one line: when a line-mate is promoted
  // instead, the game proceeds through that individual and this
  // one's invested progress is orphaned on the Bench. When a
  // different line's wall goes forward, this individual keeps its
  // progress on the Bench and can still be brought in later, so the
  // reserve-saving wall scoring stands (ai-decision-quality: save
  // the stronger reserve when both candidates die to the reply).
  // A candidate that is its line's most advanced individual, close
  // to attacking (two turns or fewer) on a line whose remaining
  // stages can still arrive, is therefore scored as the developing
  // next attacker it is: the invested penalties are replaced by a
  // progress credit worth the route's attack value discounted by
  // the turns still to go. Individuals that trail their own line,
  // and lines that can no longer be completed, keep the wall
  // scoring unchanged.
  const profile = own.strategyDeckProfile || {};
  const routeSources = profile.planningRoutes || profile.attackRoutes || [];
  let planRows = [];
  try { planRows = routePlanRows(own, profile, runtime, null) || []; } catch { planRows = []; }
  const lineProgressOf = candidate => {
    const row = planRows.find(r => r.targetId === id(candidate));
    if (!row) return 0;
    const turnsToAttack = Math.max(row.steps, row.missingEnergy);
    if (turnsToAttack > 2) return 0;
    const candName = c => c.species || c.name || id(c);
    const lineSet = evolutionLineSet(routeSources, candName(candidate));
    const lineRows = planRows.filter(r => lineSet.has(r.species));
    if (!lineRows.length) return 0;
    const bestInLine = Math.min(...lineRows.map(r => Math.max(r.steps, r.missingEnergy)));
    if (turnsToAttack > bestInLine) return 0;
    const hasLineMate = options.some(a => {
      if (a.benchInstanceId === id(candidate)) return false;
      const other = own.bench.find(card => id(card) === a.benchInstanceId);
      return Boolean(other) && lineSet.has(candName(other));
    });
    if (!hasLineMate) return 0;
    if (routeStagesBlocked(candidate, row, own, profile, routeSources)) return 0;
    return Math.min(300, row.damage) / (1 + turnsToAttack);
  };
  let best = null;
  for (const action of options) {
    const candidate = own.bench.find(card => id(card) === action.benchInstanceId);
    if (!candidate) continue;
    const next = { ...forecast, players: forecast.players.map(side => side.id === actor ?
      { ...side, active: candidate, bench: side.bench.filter(card => card !== candidate).concat(own.active || []) } : side) };
    let ready = 0, canAttack = false, previewPriced = false;
    if (opponent?.active) {
      const { moves } = runtime.previewAIOptions(next, actor, { attacks: 3, preparations: 0 });
      for (const move of moves) {
        canAttack = true;
        const hit = runtime.previewAIAttack(next, actor, move, { evaluateKnockout: true });
        if (Number.isFinite(hit.damage)) previewPriced = true;
        ready = Math.max(ready, attackReward(hit, opponent.active, own.prizes));
      }
    }
    const power = attackPotential(candidate, [], own.strategyDeckProfile?.energy, runtime.energyUnits(candidate));
    // Variable-damage attacks (coin combos, per-Energy scaling) preview
    // with no finite damage, so the reward reads zero even when the
    // attack is fully paid. When no payable attack could be priced,
    // fall back to the printed-potential estimate so readiness reflects
    // the attack the candidate actually has. Playtest 2026-12-28.
    // The preview's enumeration can also omit a fully paid attack
    // entirely (a bench-target splash attack returns no preview move
    // at all), which reads as "cannot attack" even though the printed
    // attack is payable with the Energy already attached. When no
    // attack move was enumerated, fall back to the same printed-
    // potential estimate for a candidate that holds a payable damage
    // attack, so readiness reflects the attack it actually has.
    // Playtest 2026-12-29 (night, second match): a completed 180
    // attacker at 70 HP remaining lost the post-knockout promotion
    // to a basic that could not attack at all. The evidence required
    // is physical: a real Energy cost fully paid by the units already
    // attached. A paper attack with no cost and nothing attached
    // carries no such evidence, so the preview's no-move verdict
    // stands there and the save-the-reserve wall doctrine is
    // unchanged (ai-decision-quality fixture).
    const printedReady = !canAttack && (candidate.attacks || []).some(attack =>
      Array.isArray(attack.cost) && attack.cost.length > 0
      && attackMissing(attack.cost, resolvedUnits(candidate, runtime)) === 0
      && printedDamageEstimate(attack).damage > 0);
    const attackValue = canAttack && !previewPriced ? Math.max(ready, power * 0.45)
      : printedReady ? Math.max(ready, power * 0.45) : ready;
    let reply = 0;
    if (opponent?.active && ready < 10000) {
      const response = futureTurn(next, opponent.id, 1);
      const { moves } = runtime.previewAIOptions(response, opponent.id, { attacks: 3, preparations: 0 });
      for (const move of moves) {
        const hit = runtime.previewAIAttack(response, opponent.id, move, { evaluateKnockout: true });
        if (hit.exact && Number.isFinite(hit.damage)) reply = Math.max(reply, hit.damage);
      }
    }
    const exposed = reply >= hp(candidate);
    // A payable disruption attack is an immediate use of the Active spot
    // even when its damage is small, so it counts toward readiness here.
    const lockValue = disruptionValue(candidate, own, opponent, null, runtime);
    // Hold back future attackers when there is no attack to use immediately.
    // With no ready attack, promote a wall: few Prizes, enough HP to
    // survive the reply, and little invested Energy or attack potential
    // to lose, so the Bench can rebuild behind it instead of feeding the
    // next attacker to the opponent. Playtest 2026-12-21.
    const invested = resolvedUnits(candidate, runtime).length;
    // A weak ready attack is not a reason to promote: feeding a
    // developing line (evolutions still to come, Energy already
    // invested) to a reply knockout for small damage loses the next
    // attacker. Only a meaningful attack (a knockout or heavy damage,
    // reward scale ~45+) or a disruption lock earns the Active spot
    // outright; otherwise the candidate is scored as a wall, with the
    // small attack as minor credit and the developing line protected.
    // Playtest 2026-12-21.
    const meaningful = attackValue >= 45;
    const developing = (own.strategyDeckProfile?.evolutionLines?.[candidate.species || candidate.name] || 0) > 0;
    // A completed attacker (no evolution of its own waiting in the
    // deck) that can attack this turn is promoted for that attack even
    // when its damage preview is not exact enough to clear the
    // meaningful bar: scaling or coin-bonus previews discount the
    // reward (x0.18), which otherwise demotes a ready heavy attacker
    // to wall scoring, where the Prize term buries it and a support
    // or a developing basic goes in instead. Developing lines keep
    // the stricter bar, so a weak ready attack still never feeds a
    // developing attacker to a reply knockout. Playtest 2026-12-28.
    const attackFirst = meaningful || (!developing && attackValue >= 20);
    const progress = lineProgressOf(candidate);
    const score = attackFirst ? attackValue + 0.36 * power + 0.24 * hp(candidate) + lockValue * 0.8 - (exposed ? 60 * prizes(candidate) : 0)
      : lockValue > 0 ? lockValue * 0.8 - 20 * prizes(candidate) - (exposed ? 30 : 0)
      : -60 * prizes(candidate) + 0.18 * hp(candidate) - (progress > 0 ? 0 : 14 * invested) - 0.12 * power
        + ready * 0.5 - (developing ? 25 : 0) + progress
        + (exposed ? -15 - 20 * prizes(candidate) - (progress > 0 ? 0 : 10 * invested) : 18);
    if (!best || score > best.score) best = { score, action };
  }
  return best?.action;
}

function developmentContext(g, own, opponent, strategy, actions, runtime) {
  const roster = field(own);
  const chosenEnergy = own.hand.filter(card => card.kind === 'energy');
  const power = card => attackPotential(card, [], strategy.profile.energy, runtime.energyUnits(card));
  const readyByTarget = new Map();
  for (const pokemon of roster) {
    let best = power(pokemon);
    for (const energy of chosenEnergy) {
      const after = { ...pokemon, energyCards: [...(pokemon.energyCards || []), energy] };
      best = Math.max(best, power(after));
    }
    readyByTarget.set(id(pokemon), best);
  }
  const playableDevelopment = new Set(actions.filter(action => ['evolve', 'bench_basic'].includes(action.type)).map(action => action.cardId));
  const bestField = Math.max(0, ...readyByTarget.values());
  const stalled = !actions.some(action => action.type === 'attack_turn') && bestField < 42 &&
    (!chosenEnergy.length || !own.bench.length || !actions.some(action => action.type === 'attach_energy'));
  let retaliation = { damage: 0, exact: false };
  const next = futureTurn(g, opponent.id, 1);
  for (const move of runtime.previewAIOptions(next, opponent.id, { attacks: 3, preparations: 0 }).moves) {
    const hit = runtime.previewAIAttack(next, opponent.id, move, { evaluateKnockout: true });
    if (hit.exact && hit.damage > retaliation.damage) retaliation = hit;
  }
  return { own, opponent, strategy, power, readyByTarget, playableDevelopment, stalled,
    exposed: retaliation.exact && retaliation.damage >= hp(own.active) };
}

function developmentBonus(action, context, runtime) {
  const { own, opponent, strategy, power, readyByTarget, playableDevelopment, stalled, exposed } = context;
  const opening = strategy.objective?.priorities.setup??0.33;
  const energy = action.type === 'attach_energy' ? own.hand[action.cardIndex] : null;
  if (energy?.kind === 'energy') {
    const active = action.target === 'active';
    const target = active ? own.active : own.bench[action.target];
    if (!target) return 0;
    const prepared = { ...target, energyCards: [...(target.energyCards || []), energy] };
    const gain = power(prepared) - power(target);
    const evolve = own.hand.find(card => card.kind === 'pokemon' && card.evolvesFrom &&
      card.evolvesFrom === (target.species || target.name));
    const growth = evolve ? Math.max(0, power({ ...evolve, energyCards: prepared.energyCards }) -
      power({ ...evolve, energyCards: target.energyCards })) : 0;
    if (active && exposed && power(prepared) < 55) return -30;
    // Same wall rule as localPreparation: a weak-line support/stall
    // Pokemon is not development, even when the Active is exposed.
    const role = openingRole(target, strategy.profile);
    const wallDamage = Math.max(0, ...(target.attacks || []).map(a => boardDamageEstimate(own, opponent, target, a, runtime).damage || 0));
    const supportWall = supportRole(target, runtime)
      || (target.abilities || []).some(a => /DRAW|SEARCH/.test(a.plan?.mechanic || ''));
    // Conditional/scaling-damage roles are real attackers, and charging
    // a reserve on a knockout turn is preparation, not wall parking.
    const knockoutReady = !active && own.active && opponent?.active
      && cardAttacks(own.active, runtime).some(a => Array.isArray(a.cost)
        && attackMissing(a.cost, resolvedUnits(own.active, runtime)) === 0
        && (boardDamageEstimate(own, opponent, own.active, a, runtime).damage || 0) >= hp(opponent.active));
    const wall = Boolean(strategy.profile?.evolutionLines || strategy.profile?.planningRoutes) && (role.lineDamage < 80 && wallDamage < 80
      || supportWall && role.lineDamage < 120 && wallDamage < 120)
      && !knockoutReady
      && !cardAttacks(target, runtime).some(a => DISRUPTION_BASE[a.plan?.mechanic] || conditionalDamageAttack(a));
    return Math.min(26, growth * (0.5+0.3*opening)) + (!active && exposed && gain > 0 && !wall ? 17 : 0) -
      (gain <= 0 && growth <= 0 ? 24 : 0) - (wall && growth <= 0 ? 18 : 0)
      - ((target.abilities || []).some(a => a.plan?.selfKnockout === true) && growth <= 0 ? 18 : 0);
  }
  if (action.type === 'bench_basic') {
    const card = own.hand.find(candidate => id(candidate) === action.cardId);
    if (!card) return 0;
    const line = card.species || card.name;
    const deployed = field(own).some(pokemon => (pokemon.species || pokemon.name) === line);
    const realized = own.hand.some(candidate => candidate.kind === 'pokemon' && candidate.evolvesFrom === line);
    return (realized && !deployed ? 27*opening : 0) +
      (exposed && !own.bench.length ? 34 : 0) -
      (own.bench.length >= 3 && deployed && !realized ? 18 : 0) -
      (own.bench.length >= 4 && !realized ? 14 : 0);
  }
  if (action.type === 'evolve') return playableDevelopment.has(action.cardId) ? 12*opening : 0;
  if (!['use_ability', 'play_item', 'play_supporter'].includes(action.type) || action.referenceTrainerCoinStart) return 0;
  const plan = effectPlan(own, action, runtime);
  const commands = plan?.commands || [];
  const resetsHand = commands.includes('RETURN_TO_DECK') || commands.includes('DISCARD') && plan?.discardAll;
  const wanted = playableDevelopment.size + Number(own.hand.some(card => card.kind === 'energy'));
  const draws = commands.includes('DRAW') && own.deckCount >= 3;
  const search = commands.includes('SEARCH_DECK') && own.deckCount > 0;
  const acceleration = commands.includes('ATTACH_ENERGY') && Math.max(0, ...readyByTarget.values()) < 90;
  return (stalled && draws ? 34 : 0) + (stalled && search ? 23 : 0) +
    (acceleration ? 18 : 0) - (resetsHand && wanted > 1 ? 24 : 0) +
    (stalled && action.type === 'use_ability' && draws ? 11 : 0);
}

function reserveBeforeAttack(g, actor, action, preparations, runtime) {
  if (action.type !== 'attack_turn' || action.selections) return action;
  const available = preparations.slice(0, 3).filter(({ action: move, preparation }) =>
    move.type === 'attach_energy' && move.target !== 'active' && preparation >= 42);
  if (!available.length) return action;
  const hit = runtime.previewAIAttack(g, actor, action, { evaluateKnockout: true });
  if (!hit.exact || hit.win || !Number.isFinite(hit.damage) || hit.damage <= 0) return action;
  for (const { action: move } of available) {
    const next = runtime.previewAITransition(g, actor, move, { tactical: true });
    if (!next) continue;
    const followup = runtime.previewAIOptions(next, actor, { attacks: 8, preparations: 0 }).moves.find(candidate =>
      candidate.attackIndex === action.attackIndex && candidate.toolAttackId === action.toolAttackId &&
      candidate.evolutionAttackId === action.evolutionAttackId);
    if (!followup) continue;
    const result = runtime.previewAIAttack(next, actor, followup, { evaluateKnockout: true });
    if (result.exact && result.damage === hit.damage && result.prizes === hit.prizes) return move;
  }
  return action;
}

// Conditional continuations are plans, never executable hidden card IDs.
function openingTerminals(own,outcome){
 const profile=own.strategyDeckProfile,energy=own.normalEnergyAttached?[]:own.hand.filter(c=>c.kind==='energy');
 const routes=profile.planningRoutes||[];
 return outcome.group.filter(c=>c.basic&&c.probability>0&&own.bench.length<5).map(c=>{
  const names=new Set([c.name]);
  for(let i=0;i<2;i++)for(const r of routes)if(names.has(r.from))names.add(r.name);
  const costs=routes.filter(r=>names.has(r.name)).flatMap(r=>r.attacks.filter(a=>a.damage>=100).map(a=>a.cost));
  const pay=energy.find(e=>costs.some(cost=>cost.includes(e.energyType)||cost.includes('C')||cost.includes('無色')));
  const actions=[outcome.search?'SEARCH_DECK':'DRAW','bench_basic'];
  if(pay)actions.push('attach_energy');
  const terminal={bench:own.bench.length+1,lead:c.name,energy:pay?.energyType,ready:!!pay&&costs.some(cost=>cost.length===1&&[pay.energyType,'C','無色'].includes(cost[0]))};
  return {actions,terminal,probability:c.probability,value:terminal.ready?104:pay?86:c.value};
 });
}
// Benchmark replaces this constant in its isolated VM only.
const MIDGAME_STAGE = 8;
function midgameEvaluator(own, enemy, strategy, runtime, stage = MIDGAME_STAGE) {
  const { primary, backup } = strategy.plan;
  const draw = c => (c.abilities?.length ? c.abilities : runtime.record?.(c)?.abilities || []).some(a =>
    ['RECON','DASH','HAND_LIMIT_DRAW_ABILITY','ABILITY_DRAW_CARDS'].includes(a.plan?.mechanic));
  const locks = a => Boolean(DISRUPTION_BASE[a.plan?.mechanic]);
  const control = strategy.profile.openingRoles?.control > 0 ||
    strategy.profile.planningRoutes?.some(r => r.attacks?.some(locks)) || strategy.plan.control?.length > 0;
  const style = !control && strategy.deck === 'pressure' ? 'aggro' : control ? 'control' : 'balanced';
  function inspect(c) {
    const units = resolvedUnits(c, runtime);
    const atkSide = field(enemy).includes(c) ? enemy : own, defSide = atkSide === enemy ? own : enemy;
    let ready = 0, close = 0, lock = false;
    const needed = new Set();
    for (const a of cardAttacks(c,runtime)) {
      if (!Array.isArray(a.cost)) continue;
      const gap = attackMissing(a.cost, units);
      const damage = boardDamageEstimate(atkSide, defSide, c, a, runtime).damage;
      if (!gap) {
        ready = Math.max(ready, damage);
        lock ||= locks(a);
      } else if (gap === 1) {
        close = Math.max(close, damage);
        if (damage > ready) for (const t of missingTyped(a.cost, units)) needed.add(t);
      }
    }
    return { c, ready, close, lock, needed };
  }
  // A ready reply dominates an uncertain attachment. A bench attacker
  // also needs a switch. These are priors, never proof of a forced loss.
  const threats = field(enemy).map(inspect);
  function reply(target, discount = 0) {
    const loss = damage => damage >= hp(target) ? 28 * prizes(target) :
      12 * damage / Math.max(1,hp(target));
    return Math.max(0, ...threats.map(({c,ready,close}) => {
      const immediate = loss(ready);
      return (c === enemy.active ? 1 : .45) *
        (immediate * (c === enemy.active ? 1-discount : 1) + .45 * Math.max(0, loss(close) - immediate));
    }));
  }
  function value(side) {
    const [front,...bench] = field(side).map(inspect);
    if (!front) return -100;
    const team = [front,...bench];
    const reserve = Math.max(0,...bench.map(b=>Math.max(b.ready,.52*b.close)));
    const pressure = Math.min(240,front.ready,hp(enemy.active)) / 9;
    let score = pressure + Math.min(240,reserve)/12;
    // publicExchange already prices the active's ready attack. Discount
    // that component here and retain the uncertain incremental threat.
    if (stage >= 2) score -= reply(front.c,.5);
    if (stage >= 3) {
      const unique = new Set();
      for (const card of side.hand || []) {
        const key = card.energyType || card.species || card.name || id(card);
        if (unique.has(key)) continue;
        unique.add(key);
        if (card.evolvesFrom && team.some(b=>(b.c.species||b.c.name)===card.evolvesFrom)) score += 8;
        else if (card.kind === 'energy' && team.some(b=>b.needed.has('*')||b.needed.has(card.energyType))) score += 7;
        else if (card.kind !== 'pokemon' && card.kind !== 'energy') {
          const plan = card.mainPlan || card.plan || runtime.record?.(card)?.mainPlan;
          if (plan?.commands?.some(k=>/DRAW|SEARCH/.test(k))) score += 5;
        }
      }
    }
    if (stage >= 4 && side.deckCount > 3) {
      const engines = team.filter(b=>draw(b.c)).length;
      score += Math.min(2, engines) * 6 + (engines ? 5 : 0);
    }
    if (stage >= 5) score -= Math.max(0,...bench.map(b =>
      reply(b.c) * (prizes(b.c) >= enemy.prizes ? .5 : prizes(b.c)>1 ? .24 : .08)));
    if (stage >= 6) {
      const conditions = new Set([front.c.statusCondition,...(front.c.referenceExtraStatuses||[])]);
      const tick = (conditions.has('POISONED') ? 10*(front.c.referencePoisonCounters||1) : 0)
        + (conditions.has('BURNED') ? 20 : 0);
      score -= tick >= hp(front.c) ? 30*prizes(front.c) : tick/2;
      if (conditions.has('PARALYZED')) score -= 18;
      if (conditions.has('ASLEEP') || conditions.has('CONFUSED')) score -= 10;
    }
    if (stage >= 7) {
      const main = team.find(b=>id(b.c)===primary?.targetId);
      const second = team.find(b=>id(b.c)===backup?.targetId);
      const rebuild = !main?.ready || reply(main.c) >= 24*prizes(main.c);
      if (style === 'aggro') score += .6*pressure;
      if (front.lock) score += style === 'control' ? 18 : 6;
      if (rebuild && second) {
        // Trade a cheap threat for a turn to complete the main route.
        if (second === front && (front.lock || front.ready) && prizes(front.c)<prizes(main?.c)) score += 14;
        score += Math.max(second.ready,.6*second.close)/16;
      } else if (main === front) score += 6;
    }
    return score;
  }
  const before = value(own);
  return side => Math.max(-42,Math.min(42,value(side)-before));
}

function preferMidgame(score, best, margin, random = Math.random) {
  const gap = score - best - margin;
  return MIDGAME_STAGE >= 8 && Math.abs(gap) <= 2 && Math.max(Math.abs(score),Math.abs(best)) < 500
    ? random() < .5 + gap/5 : gap > 0;
}

// Attack effect that looks at the top of a deck and reorders it one pick
// at a time: each pick becomes the next card from the top. Put the most
// needed card first on the own deck and the least useful first on the
// opponent deck, using the same board-need ranking as deck searches. Only
// the revealed window and public board state are read.
function chooseDeckOrderChoice(g, choice, legalActions, runtime) {
  if (choice.kind !== 'ATTACK_PRIVATE_DECK_CHOICE' || choice.mode !== 'order') return null;
  const actor = choice.playerId;
  const owner = g.players.find(side => side.id === choice.ownerId);
  const own = g.players.find(side => side.id === actor);
  if (!owner || !own || !Array.isArray(choice.revealed)) return null;
  const pool = choice.revealed.filter(c => choice.options.includes(c.id)).map(c => {
    const rec = runtime.referenceRecord?.(c.officialCardId);
    const energyType = /^基本(.+)エネルギー$/.exec(c.name || '')?.[1];
    return { ...c, kind: rec?.category === 'energy' ? 'energy' : rec?.category,
      ...(energyType ? { energyType } : {}) };
  });
  if (!pool.length) return null;
  const mine = owner.id === actor;
  const choose = rankSearchPool(pool, field(owner), mine ? own.hand : [],
    mine ? own.strategyDeckProfile || {} : {},
    { record: c => runtime.referenceRecord?.(c.officialCardId) || runtime.record?.(c),
      energyUnits: runtime.energyUnits, space: owner.bench.length < 5, turn: g.turnNumber,
      foes: field(g.players.find(side => side.id !== owner.id) || { active: null, bench: [] }) });
  const picked = (choice.picked || []).map(ident => {
    const c = choice.revealed.find(x => x.id === ident);
    const rec = c && runtime.referenceRecord?.(c.officialCardId);
    return c && { ...c, kind: rec?.category === 'energy' ? 'energy' : rec?.category };
  }).filter(Boolean);
  let best = null, bestValue = mine ? -Infinity : Infinity;
  for (const card of pool) {
    const { value } = choose([card], picked);
    if (mine ? value > bestValue : value < bestValue) { best = card; bestValue = value; }
  }
  return legalActions.find(a => a.type === 'resolve_reference_choice' &&
    a.deckCardId === best?.id) || null;
}

function chooseStrategicCandidate(input, tactical = false, expired = () => false) {
  let { observation: g, legalActions } = input;
  const baseline = require('./pokeca_ai_baseline_policy');
  const actor = g?.turnPlayer;
  if (g?.referenceEffectValidation && (Object.hasOwn(g, 'referenceRngState') || g.players.some(side =>
      side.deck?.length || side.prizeCards?.length || (side.id !== (g.pendingPrizeSelection?.playerId ||
        g.pendingReferenceChoice?.playerId || actor) && side.hand?.length)))) {
    // A mistakenly unprojected observation must not reach either evaluator.
    return legalActions.find(action => action.type === 'end_turn') || legalActions[0];
  }
  const runtime = g?.referenceEffectValidation&&(standardRuntime || require('./pokeca_reference_effect_runtime'));
  // The cheap public continuation policy is also used by same-board
  // learning comparisons. Apply the same self-sacrifice hold as the
  // live tactical/teacher policy: otherwise a harmless preparation
  // can be scored as a loss only because the continuation donates
  // another Prize with an unjustified non-KO ability.
  if(runtime&&!g.pendingReferenceChoice&&!g.pendingPrizeSelection&&legalActions.some(a=>a.type==='use_ability')){
    const safe=holdPrematureSelfKO(avoidLastPokemonSelfKO(input,runtime),runtime);
    if(safe!==input){
      // Preserve exact simultaneous terminal wins, even when the
      // heuristic cannot value a special self-sacrifice.
      const win=legalActions.find(a=>a.type==='use_ability'&&!safe.legalActions.includes(a)&&runtime.previewAITerminal(g,actor,a)?.outcome==='win');
      if(win)return win;
      input=safe;legalActions=safe.legalActions;
    }
  }
  const normal = baseline.chooseBaseline(input);
  if (!g?.referenceEffectValidation || g.pendingPrizeSelection) return normal;
  try {
    if (g.pendingReferenceChoice) {
      const choice = g.pendingReferenceChoice;
      if (choice.kind === 'ATTACK_PRIVATE_DECK_CHOICE' && choice.mode === 'order')
        return chooseDeckOrderChoice(g, choice, legalActions, runtime) || normal;
      if (!['PROMOTE', 'SWITCH'].includes(choice.kind)) return normal;
      return choosePublicReplacement(g, choice.playerId, legalActions, runtime) || normal;
    }
    const own = g.players.find(side => side.id === actor), opponent = g.players.find(side => side.id !== actor);
    if (!own?.active || !opponent?.active) return normal;
    const expiring = expiringEntryAbility(g, own, legalActions, runtime);
    if (expiring) return expiring;
    const evolveFirst = evolveActiveBeforeAttack(g, own, opponent, legalActions, runtime);
    if (evolveFirst) return evolveFirst;
    // An attack is hollow when the exact preview prices its damage at
    // precisely zero and the shared effect ruler prices everything it
    // does at zero on this board: no lock, no counters, no heal, no
    // net draw, no status, no Energy movement. An attack the preview
    // cannot price is unknown, not hollow, and a proven win is never
    // hollow. A hollow attack must not spend the turn while a
    // meaningful alternative exists (see the guard at the end of this
    // function): the exchange comparison can still rank it near zero
    // through next-turn recovery, which every alternative shares, and
    // it never charges costs the preview does not model, such as
    // discarding the whole hand for no net gain.
    const hollowAttack = action => {
      if (!action || action.type !== 'attack_turn') return false;
      const hit = runtime.previewAIAttack(g, actor, action, { evaluateKnockout: true });
      if (!hit || hit.win) return false;
      let damage = hit.damage;
      if (!Number.isFinite(damage)) {
        // The exact preview cannot price this attack (its resolution
        // depends on choices the preview does not make). Fall back to
        // the printed estimate with board counts, exactly as the
        // baseline preview does: a printed zero still proves the
        // damage is zero, while an attack with no estimate at all
        // stays unknown, not hollow.
        const attack = own.active?.attacks?.[action.attackIndex];
        if (!attack) return false;
        const counts = boardScaledCounts(own, opponent, own.active, attack, runtime);
        const estimate = printedDamageEstimate(attack, counts ? { counts, selfCounters: counts.selfCounters } : {});
        if (estimate.kind === 'none' || !Number.isFinite(estimate.damage) || chanceOnlyAttack(estimate)) return false;
        damage = estimateDamageAgainst(g, own.active, opponent.active, attack, estimate.damage, runtime);
      }
      if (damage !== 0) return false;
      return attackPlanBonus(g, actor, action, runtime) <= 0;
    };
    const immediate = baseline.chooseStandardCandidate(input);
    if (immediate !== normal && !hollowAttack(immediate)) return immediate;
    const strategy = strategyFor(g,own,opponent,runtime,input.priorStrategy);
    const midgame = tactical && strategy.phase === 'exchange'
      ? midgameEvaluator(own,opponent,strategy,runtime) : null;
    const estimate = { probes: 18 };
    const context = tactical ?
      developmentContext(g, own, opponent, strategy, legalActions, runtime) : null;
    const preparation = (state, side, rival, action) => preparationRank(state, side, rival, action, strategy, runtime) +
      (context && state === g ? developmentBonus(action, context, runtime) : 0);
    const expectations=new Map();
    const ranked = legalActions.map((action,index)=>{
      let value=preparation(g,own,opponent,action);
      if(own.strategyDeckProfile?.inventory&&['play_item','play_supporter','use_ability'].includes(action.type)){
        const key=action.cardId||JSON.stringify([action.sourceInstanceId,action.abilityId]);
        if(!expectations.has(key)){
          const plan=effectPlan(own,action,runtime);
          const outcome=plan&&runtime.publicExpectation(g,actor,plan);
          expectations.set(key,0);
          if(outcome){
          const lines=openingTerminals(own,outcome);
          const terminal=lines.reduce((sum,line)=>sum+line.probability*line.value,0);
          const rest=outcome.group.filter(c=>!c.basic).reduce((n,c)=>n+c.probability*c.value,0);
          expectations.set(key,(terminal+rest)*strategy.objective.priorities.setup);
          }
        }
        value+=expectations.get(key);
      }
      return {action,index,preparation:value};
    });
    const attacks = ranked.filter(x => x.action.type === 'attack_turn').slice(0, 4);
    const preparations = ranked.filter(x => x.preparation > 0).sort((a, b) => b.preparation - a.preparation || a.index - b.index).slice(0, 5);
    const exchangeBudget = () => tactical ? { probes: 4, terminalThreats: true } : estimate;
    const attackScores = attacks.map(({ action }) => {
      const hit = runtime.previewAIAttack(g, actor, action, { evaluateKnockout: true });
      const score = exchangeWithPlan(g, actor, hit, action, runtime, exchangeBudget());
      return { action, score };
    });
    let best = (tactical && attackScores.find(row => row.action === normal)) || { action: normal, score: 24 };
    let bestPreparation = null;
    for (const row of attackScores) if (row.score > best.score) best = row;
    for (const { action, preparation } of preparations) {
      if (expired()) return best.action;
      const state = runtime.previewAITransition(g, actor, action, { tactical });
      let score = preparation;
      if (state && estimate.probes > 0) {
        estimate.probes--;
        const { moves, next } = runtime.previewAIOptions(state, actor, { attacks: 3, preparations: 8, includeEffects: true, tactical });
        const positions = [{ state, moves, steps: 1 }];
        const current = state.players.find(side => side.id === actor), rival = state.players.find(side => side.id !== actor);
        const ordered = next.map(move => ({ action:move, score: preparationRank(state,current,rival,move,strategy,runtime)+
          (action.type==='bench_basic'&&move.type==='attach_energy'&&move.target===own.bench.length?1000:0) }))
          .sort((a, b) => b.score - a.score).slice(0, 2);
        for (const { action: followup, score: followupScore } of ordered) {
          if (expired()) return best.action;
          if (estimate.probes < 4) break;
          estimate.probes--;
          const after = runtime.previewAITransition(state, actor, followup, { tactical });
          if(after&&action.type==='bench_basic'&&followup.type==='attach_energy'&&followup.target===own.bench.length){
            const gain=visibleDevelopmentValue(after,actor,runtime)-visibleDevelopmentValue(g,actor,runtime);
            score=Math.max(score,gain+24*strategy.objective.priorities.setup);
          }
          if (after) {
            const afterOptions = runtime.previewAIOptions(after, actor, { attacks: 3, preparations: 4, tactical });
            positions.push({ state: after, moves: afterOptions.moves, steps: 2 });
            // Chain value: a preparation that unlocks a strong next
            // preparation (bench a lock attacker, attach to enable its
            // retreat, then retreat) must compete as a line, not as its
            // first step alone. Credit only the marginal value the first
            // step creates: a followup that was already available at the
            // same value is not unlocked by this action.
            const afterOwn = after.players.find(side => side.id === actor), afterRival = after.players.find(side => side.id !== actor);
            const chainNext = Math.max(0, ...afterOptions.next.map(move => preparationRank(after, afterOwn, afterRival, move, strategy, runtime)));
            const keyOf = (state, move) => {
              const side = state.players.find(s => s.id === actor);
              if (move.type === 'attach_energy') return 'attach:' + id(move.target === 'active' ? side.active : side.bench[move.target]);
              if (move.type === 'evolve') return 'evolve:' + move.targetInstanceId;
              if (move.type === 'retreat') return 'retreat:' + move.benchInstanceId;
              if (move.type === 'use_ability') return 'ability:' + move.sourceInstanceId + ':' + move.abilityId;
              return move.type + ':' + (move.cardId || '');
            };
            const followupKey = keyOf(state, followup);
            let baselineFollowup = 0;
            for (const row of ranked) if (keyOf(g, row.action) === followupKey) baselineFollowup = Math.max(baselineFollowup, row.preparation);
            // Retreating does not unlock a hand attachment to the same
            // Pokemon that was already legal on the Bench. Its higher
            // Active-position score is not newly created development.
            const alreadyLegalAttachment = action.type === 'retreat' && followup.type === 'attach_energy'
              && ranked.some(row => keyOf(g, row.action) === followupKey);
            const marginalFollowup = alreadyLegalAttachment ? 0 : Math.max(0, followupScore - baselineFollowup);
            const marginalNext = Math.max(0, chainNext - Math.max(0, ...ordered.map(row => row.score)));
            const chain = Math.min(64, marginalFollowup * 0.6 + marginalNext * 0.36);
            score = Math.max(score, preparation + chain);
          }
        }
        if (expired()) return best.action;
        const plans = [];
        for (const position of positions) for (const move of position.moves) {
          const hit = runtime.previewAIAttack(position.state, actor, move, { evaluateKnockout: true });
          if (hit.win) return action;
          if (tactical) {
            const target = position.state.players.find(side => side.id !== actor).active;
            plans.push({ position, hit, move, value: attackReward(hit, target, own.prizes) + attackPlanBonus(position.state, actor, move, runtime) - 14 * position.steps });
          } else score = Math.max(score, 0.55 * preparation +
            exchangeWithPlan(position.state, actor, hit, move, runtime, estimate) - 14 * position.steps);
        }
        if (tactical && (rival.prizes <= 3 || !current.bench.length || best.score < -600)) {
          // A defensive preparation matters even when it leaves no payable
          // attack. Prefer a line that can survive the public reply.
          const passing = publicExchange(state, actor, { damage: 0, exact: true }, runtime, exchangeBudget());
          if (passing < -600) score += passing;
          else if (best.score < -600) score += 22;
        }
        if (plans.length) {
          plans.sort((a, b) => b.value - a.value);
          const { position, hit } = plans[0];
          score = Math.max(score, 0.55 * preparation +
            exchangeWithPlan(position.state, actor, hit, plans[0].move, runtime, exchangeBudget()) - 14 * position.steps);
        }
      }
      if (!state && action.type !== 'bench_basic') score *= 1-0.2*strategy.objective.priorities.finish;
      const margin = 8+7*strategy.objective.priorities.finish;
      if (midgame && state && score > -500 && score < 500)
        score += midgame(state.players.find(p=>p.id===actor));
      if (!bestPreparation || score > bestPreparation.score) bestPreparation = { action, score };
      const comparable = midgame && best.prepared && action.type === best.action.type;
      if (comparable ? preferMidgame(score,best.score,0) : score > best.score + margin)
        best = { action, score, prepared:true };
    }
    // An expensive search must compete with an available multi-stage
    // search supporter. Both outcomes remain unknown until actual resolution.
    let selected=best.action;
    // The baseline fallback benches a Basic whenever nothing else applies.
    // Benching is a commitment: when its evaluated value is not positive,
    // keep the card in hand and attack or pass instead.
    if(selected?.type==='bench_basic'&&(ranked.find(row=>row.action===selected)?.preparation??0)<=0){
      selected=attackScores[0]?.action||legalActions.find(action=>action.type==='end_turn')||selected;
    }
    if(!attacks.length&&
       selected?.type==='play_item'&&!selected.referenceTrainerCoinStart){
      const plan=effectPlan(own,selected,runtime);
      const costIds=[...(selected.selections?.discard||[]),...(selected.selections?.discardCost||[])];
      const source=own.hand.find(c=>id(c)===selected.cardId);
      const cost=costIds.reduce((n,ident)=>{
        const card=own.hand.find(c=>id(c)===ident);
        return n+(card?discardResourceCost(own,card,source,runtime):0);
      },0);
      const missingStage=field(own).some(c=>(strategy.profile.evolutionLines?.[c.species||c.name]||0)>0&&
        !own.hand.some(h=>h.kind==='pokemon'&&h.evolvesFrom===(c.species||c.name)));
      if(cost>=95&&missingStage&&plan?.commands?.includes('SEARCH_DECK')&&plan.commands.includes('DISCARD')){
        const alternative=legalActions.find(a=>a.type==='play_supporter'&&!a.referenceTrainerCoinStart&&
          effectPlan(own,a,runtime)?.mechanic==='SUPPORTER_SEARCH_BY_STAGE');
        if(alternative)selected=alternative;
      }
    }
    // Hollow-attack guard (see hollowAttack above): replace a hollow
    // selection with the best real attack, else the best preparation
    // the comparison evaluated above zero, else simply ending the
    // turn, which preserves every resource the hollow attack would
    // have spent. When none of those exists the attack is the only
    // legal action and is kept.
    if (hollowAttack(selected)) {
      let replacement = null, replacementScore = -Infinity;
      for (const row of attackScores)
        if (!hollowAttack(row.action) && row.score > replacementScore) { replacement = row.action; replacementScore = row.score; }
      if (!replacement && bestPreparation && bestPreparation.score > 0) replacement = bestPreparation.action;
      if (!replacement) replacement = legalActions.find(action => action.type === 'end_turn');
      if (replacement && replacement !== selected) selected = replacement;
    }
    return tactical ? reserveBeforeAttack(g, actor, selected, preparations, runtime) : selected;
  } catch {
    return normal;
  }
}

// Search before committing an attack only when a visible bench-dependent
// attack is close to a knockout. Search availability and outcome stay unknown;
// never inspect the deck or fabricate a successful search in the preview.
function chooseBenchSearchOrder(input, normal, runtime) {
  const {observation:g, legalActions}=input;
  if(!g?.referenceEffectValidation || g.pendingReferenceChoice || g.pendingPrizeSelection ||
     !['attack_turn','retreat'].includes(normal?.type) || Object.hasOwn(g,'referenceRngState')) return normal;
  const actor=g.turnPlayer, own=g.players.find(p=>p.id===actor), other=g.players.find(p=>p.id!==actor);
  if(!own?.active || !other?.active || own.deckCount<=0 ||
     g.players.some(p=>p.deck?.length || p.prizeCards?.length || p.id!==actor&&p.hand?.length) ||
     own.bench.length>=runtime.benchLimit(g,own)) return normal;
  const search=legalActions.find(a=>{
    if(a.type!=='play_item'||a.referenceTrainerCoinStart)return false;
    const card=own.hand.find(c=>id(c)===a.cardId), plan=runtime.record(card)?.mainPlan;
    return plan?.mechanic==='SEARCH_BASIC_TO_BENCH_ATTACK' && plan.trainer===true;
  });
  if(!search)return normal;
  // Preserve an available immediate knockout, particularly a final prize.
  for(const a of legalActions.filter(a=>a.type==='attack_turn').slice(0,8)){
    const hit=runtime.previewAIAttack(g,actor,a,{evaluateKnockout:true});
    if(hit.win || hit.exact&&hit.damage>=hp(other.active))return normal;
  }
  const position=normal.type==='retreat'?runtime.previewAITransition(g,actor,normal):g;
  if(!position)return normal;
  const source=position.players.find(p=>p.id===actor).active;
  const attacks=normal.type==='retreat'?runtime.previewAIOptions(position,actor,{attacks:4,preparations:0}).moves:[normal];
  for(const move of attacks){
    if(move.toolAttackId||move.evolutionAttackId||move.selections)continue;
    const plan=runtime.record(source)?.attacks?.[move.attackIndex]?.plan;
    if(plan?.mechanic!=='BENCH_COUNT_DAMAGE'||plan.side!=='own'||!(plan.unit>0))continue;
    const hit=runtime.previewAIAttack(position,actor,move,{evaluateKnockout:true});
    const gap=hp(other.active)-hit.damage;
    // One additional bench Pokemon could bridge this gap. This is a
    // heuristic, not a proof of the search result or the final damage.
    if(hit.exact&&Number.isFinite(hit.damage)&&gap>0&&gap<=plan.unit)return search;
  }
  return normal;
}

// Narrow experiment: a free retreat into a publicly legal, fixed-damage
// energy-moving attack that earns a prize instead of a weak non-KO attack.
// Do not forecast a successful deck search or a subsequent private draw.
function chooseEnergyMoveRetreat(input,normal,runtime){
  const {observation:g,legalActions}=input;
  if(!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||normal?.type!=='attack_turn'||
     Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==g.turnPlayer&&p.hand?.length))return normal;
  const actor=g.turnPlayer,own=g.players.find(p=>p.id===actor),other=g.players.find(p=>p.id!==actor);
  if(!own?.active||!other?.active)return normal;
  for(const a of legalActions.filter(x=>x.type==='attack_turn').slice(0,8)){
    const hit=runtime.previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true});
    if(hit.win||hit.exact&&hit.damage>=hp(other.active))return normal;
  }
  for(const a of legalActions.filter(x=>x.type==='retreat'&&Array.isArray(x.energyIds)&&!x.energyIds.length).slice(0,5)){
    const state=runtime.previewAITransition(g,actor,a);
    if(!state)continue;
    const source=state.players.find(p=>p.id===actor).active;
    const {moves}=runtime.previewAIOptions(state,actor,{preparations:0,attacks:8,publicEnergyMove:true});
    for(const move of moves){
      if(move.toolAttackId||move.evolutionAttackId||runtime.record(source)?.attacks?.[move.attackIndex]?.plan?.mechanic!=='ATTACK_DAMAGE_MOVE_ENERGY')continue;
      const hit=runtime.previewAIAttack(state,actor,move,{evaluateKnockout:true,publicEnergyMove:true});
      if(hit.exact&&(hit.win||hit.damage>=hp(other.active)&&hit.prizes>0))return a;
    }
  }
  return normal;
}
// Bounded Monte Carlo tree search over deterministic, public same-turn
// transitions. Rollout sampling uses a local stream, never the game's RNG.
// The next-turn value is an estimate of public retaliation, not a simulation
// of actual unknown draws or of the opponent's hidden cards.
// Keep the highest ranked candidates while reserving space for distinct
// action categories. The ranking remains deterministic on equal scores.
function diverseTreeBranches(ranked,limit){
  const result=ranked.slice(0,Math.min(3,limit)),used=new Set(result),types=new Set(result.map(x=>x.action.type));
  for(const row of ranked){
    if(result.length>=limit)break;
    if(types.has(row.action.type))continue;
    result.push(row);used.add(row);types.add(row.action.type);
  }
  for(const row of ranked){if(result.length>=limit)break;if(!used.has(row))result.push(row);}
  return result.map(row=>row.action);
}
const publicWeightedBoard=(()=>{
// Research-only public board evaluator B. Same weights as A; the only
// intentional change is isolating incomplete readiness per attack / Pokemon.
// Printed readiness remains a heuristic, not an attack-legality or win proof.
const assert=(v,m)=>{if(!v)throw Error(m);};
const types=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
const colorless=t=>t==='無色'||t==='C';
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const numeric=(x,lo,hi)=>typeof x==='number'&&Number.isFinite(x)&&x>=lo&&x<=hi;
const special=e=>e?.isSpecial||e?.special||e?.cardType==='SPECIAL_ENERGY';
function energy(c,resolveUnits){
 const cards=c.energyCards;
 if(!Array.isArray(cards))return {units:[],unknown:true};
 if(resolveUnits){
  const resolved=resolveUnits(c);
  const units=resolved?.units;
  // An empty unit list cannot distinguish unsupported special energy from
  // confirmed inactive energy; caller must explicitly certify coverage.
  if(resolved?.complete===true&&Array.isArray(units)&&units.every(u=>Array.isArray(u)&&u.length&&u.every(t=>types.has(t)||colorless(t))))
   return {units,unknown:false};
 }
 return {units:cards.filter(e=>e&&!special(e)&&types.has(e.energyType)).map(e=>[e.energyType]),
  unknown:cards.some(e=>!e||special(e)||!types.has(e.energyType))};
}
function deficit(cost,units){
 const typed=cost.filter(t=>!colorless(t));
 const assignment=Array(units.length).fill(-1);
 const place=(i,seen)=>units.some((u,j)=>{
  if(seen.has(j)||!u.includes(typed[i]))return false;
  seen.add(j);
  if(assignment[j]!==-1&&!place(assignment[j],seen))return false;
  assignment[j]=i;return true;
 });
 let match=0;
 for(let i=0;i<typed.length;i++)if(place(i,new Set()))match++;
 return typed.length-match+Math.max(0,cost.length-typed.length-(units.length-match));
}
function readiness(c,resolveUnits){
 if(!Array.isArray(c.attacks))return {value:0,unknown:true,ready:false};
 const e=energy(c,resolveUnits);
 let value=0,unknown=e.unknown,ready=false;
 for(const a of c.attacks){
  const estimate=attackEstimate(a);
  if(!Array.isArray(a.cost)||!a.cost.every(t=>types.has(t)||colorless(t))||
     estimate.kind==='none'||a.plan?.costOverride){unknown=true;continue;}
  // Symbol-notation attacks contribute their estimated value but stay
  // "unknown" so evolution credit remains conservative.
  if(estimate.kind!=='fixed')unknown=true;
  const missing=deficit(a.cost,e.units),power=clamp(estimate.damage/300,0,1);
  value=Math.max(value,power/(1+missing)**2);
  if(!missing&&power>0)ready=true;
 }
 return {value,unknown,ready};
}
function side(p,own,resolveUnits){
 assert(numeric(p.prizes,0,6)&&Array.isArray(p.bench)&&Array.isArray(p.hand),'invalid player snapshot');
 const roster=[p.active,...p.bench].filter(Boolean);
 assert(roster.length&&roster.every(c=>numeric(c.hp,1,1000)&&numeric(c.damage,0,10000)),'invalid field snapshot');
 const live=roster.filter(c=>c.damage<c.hp);
 const entries=live.map(c=>({c,...readiness(c,resolveUnits)}));
 // Unknown enemy hand never counts as proof that no evolution exists.
 // Evolution is the observable own-hand option only; this is not legality.
 let evolution=0,evolutionUnknown=!own;
 if(own)for(const row of entries){
  for(const hand of p.hand.filter(h=>h.kind==='pokemon'&&h.evolvesFrom===(row.c.species||row.c.name))){
   const next=readiness({...hand,energyCards:row.c.energyCards},resolveUnits);
   evolutionUnknown||=next.unknown||row.unknown;
   if(!next.unknown&&!row.unknown)evolution=Math.max(evolution,Math.max(0,next.value-row.value)*.5);
  }
 }
 const reserve=entries.filter(r=>r.c!==p.active).map(r=>r.value).sort((a,b)=>b-a);
 return {prizes:p.prizes,survival:Math.min(1,live.length/3),
  hp:live.length?live.reduce((s,c)=>s+(c.hp-c.damage)/c.hp,0)/live.length:0,
  active:entries.find(r=>r.c===p.active)?.value||0,
  reserves:Math.min(1,(reserve[0]||0)+.35*(reserve[1]||0)),evolution,
  unknownPokemon:entries.filter(r=>r.unknown).length,evolutionUnknown};
}
function evaluatePublicBoardB(state,actor,{resolveUnits}={}){
 assert(state?.status==='active'&&!state.pendingPrizeSelection&&!state.pendingReferenceChoice,'unresolved or nonactive position');
 assert(Array.isArray(state.players)&&state.players.length===2,'two players required');
 assert(!Object.hasOwn(state,'referenceRngState')&&!state.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)),'private policy observation');
 const a=state.players.find(p=>p.id===actor),b=state.players.find(p=>p.id!==actor);assert(a&&b,'player missing');
 const own=side(a,true,resolveUnits),opp=side(b,false,resolveUnits);
 const terms={prize:.45*(opp.prizes-own.prizes)/6,survival:.15*(own.survival-opp.survival),hp:.08*(own.hp-opp.hp),
  active:.14*(own.active-opp.active),reserves:.14*(own.reserves-opp.reserves),evolution:.04*own.evolution};
 return {value:clamp(Object.values(terms).reduce((x,y)=>x+y,0),-.95,.95),terms,
  coverage:{ownUnknownPokemon:own.unknownPokemon,opponentUnknownPokemon:opp.unknownPokemon,ownEvolutionUnknown:own.evolutionUnknown,opponentEvolutionUnknown:true},
  annotationApproved:false,adoptionApproved:false};
}
// Complete stage weights. Control and prize-route estimates use public field only.
// One own-board readiness classifier for strategy and evaluation.
// This is a planning estimate, not proof of legality or victory.
function objectiveFor(p,{profile=p.strategyDeckProfile,resolveUnits,opponent}={}){
 const live=[p.active,...(p.bench||[])].filter(c=>c&&c.hp>(c.damage||0));
 const visible=[...live,...(p.hand||[]).filter(c=>c.kind==='pokemon'),...(p.discard||[]).filter(c=>c.kind==='pokemon')];
 const ordinary=a=>Array.isArray(a.cost)&&a.cost.every(t=>types.has(t)||colorless(t))&&
   !a.plan?.costOverride&&attackEstimate(a).damage>0&&
   !['ITEM_LOCK','RETREAT_LOCK_ATTACK'].includes(a.plan?.mechanic);
 const known=(profile?.size===60?profile.planningRoutes||profile.attackRoutes||[]:[]).flatMap(r=>r.attacks||[]).filter(ordinary);
 const visibleAttacks=visible.flatMap(c=>c.attacks||[]).filter(ordinary);
 const peak=Math.max(0,...known.map(a=>attackEstimate(a).damage),...visibleAttacks.map(a=>attackEstimate(a).damage));
 const threshold=peak>0?Math.min(120,Math.ceil(peak*.7)):Infinity;
 const payable=(c,a)=>{
  const e=energy(c,resolveUnits);
  return Array.isArray(a.cost)&&a.cost.every(t=>types.has(t)||colorless(t))&&!a.plan?.costOverride&&
   !deficit(a.cost,e.units);
 };
 const readyCount=live.filter(c=>(c.attacks||[]).some(a=>ordinary(a)&&attackEstimate(a).damage>=threshold&&payable(c,a))).length;
 // A pure control deck can be operational without a main damage attack;
 // an item-lock opener in a deck with a known damage route is not completion.
 const controlReady=peak===0&&live.some(c=>(c.attacks||[]).some(a=>
   ['ITEM_LOCK','RETREAT_LOCK_ATTACK'].includes(a.plan?.mechanic)&&payable(c,a)));
 const reserveNeed=readyCount<2?1:0;
 const evolving=live.filter(c=>(profile?.evolutionLines?.[c.species||c.name]||0)>0).length;
 const drawEngines=live.filter(c=>(c.abilities||[]).some(a=>['RECON','DASH','ABILITY_DRAW_CARDS','HAND_LIMIT_DRAW_ABILITY'].includes(a.plan?.mechanic))).length;
 const operational=controlReady||readyCount>=2||(readyCount>=1&&(evolving>0||drawEngines>0));
 const endPressure=clamp((4-p.prizes)/3,0,1);
 const opponentPressure=opponent?clamp((4-opponent.prizes)/3,0,1):0;
 // All three abilities remain active; a lost attacker increases development
 // again, regardless of the turn or previous advisory label.
 const raw={setup:0.25+(operational?0.15:1.5)+.45*reserveNeed+.2*Math.min(2,evolving),
  exchange:0.25+(operational?1.2:.35)+.25*Math.min(2,drawEngines),
  finish:0.15+1.5*endPressure+.7*opponentPressure};
 if(readyCount===1)raw.setup=Math.max(raw.setup,raw.exchange);
 const total=Object.values(raw).reduce((a,b)=>a+b,0);
 const priorities=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,v/total]));
 const phase=!operational?'setup':p.prizes<=2?'finish':'exchange';
 return {phase,priorities,readyCount,controlReady,drawEngines,evolving,
  purpose:!operational?'develop_or_restore':p.prizes<=2?'close_win':'attack_and_develop'};
}
function phaseFor(p,options){return objectiveFor(p,options).phase;
}
const stageWeights={early:[5,6,4,25,25,25,10,0],middle:[10,9,6,25,15,10,15,10],late:[15,6,4,20,5,5,15,30]};
function controlValue(p,q,resolveUnits){
 const live=[p.active,...p.bench].filter(c=>c&&c.damage<c.hp);
 let counter=0,check=0,lock=0;
 for(const c of live){
  const e=energy(c,resolveUnits);
  for(const a of c.abilities||[]){
   const m=a.plan?.mechanic;
   if(m==='ADRENA_BRAIN'&&!a.plan.ownRocket&&e.units.some(u=>u.includes('悪'))&&c.damage>0)counter+=Math.min(30,c.damage)/30;
   if(m==='PASSIVE_CHECKUP_COUNTERS')check+=1;
  }
  if(c===p.active)for(const a of c.attacks||[]){
   if(a.plan?.mechanic==='ITEM_LOCK'&&Array.isArray(a.cost)&&!e.unknown&&!deficit(a.cost,e.units))lock=Math.max(lock,.75);
   if(a.plan?.mechanic==='RETREAT_LOCK_ATTACK'&&Array.isArray(a.cost)&&!e.unknown&&!deficit(a.cost,e.units)&&q.active&&!readiness(q.active,resolveUnits).ready)lock=1;
  }
 }
 return clamp(.4*Math.min(1,counter/2)+.3*Math.min(1,check)+.3*lock,0,1);
}
function routeValue(p,q,resolveUnits){
 if(!p.active||!q.active)return 0;
 const e=energy(p.active,resolveUnits);
 let damage=0;
 if(!e.unknown)for(const a of p.active.attacks||[]){
  if(Array.isArray(a.cost)&&a.cost.every(t=>types.has(t)||colorless(t))&&!deficit(a.cost,e.units)&&!a.plan?.costOverride)damage=Math.max(damage,attackEstimate(a).damage);
 }
 const remaining=Math.max(1,q.active.hp-q.active.damage);
 const prize=Math.min(p.prizes,q.active.prizeCount??1);
 return clamp(Math.min(1,damage/remaining)*prize/Math.max(1,p.prizes),0,1);
}
function evaluatePublicBoardC(state,actor,options={}){
 const base=evaluatePublicBoardB(state,actor,options);
 const p=state.players.find(p=>p.id===actor),q=state.players.find(p=>p.id!==actor);
 const own=side(p,true,options.resolveUnits),opp=side(q,false,options.resolveUnits);
 const objective=objectiveFor(p,{...options,opponent:q});
 const stage=options.stage||({setup:'early',exchange:'middle',finish:'late'}[objective.phase]);
 const mix=options.priorities||objective.priorities;
 const keys=['prize','survival','hp','active','reserves','evolution'],old=[.45,.15,.08,.14,.14,.04],weights=options.stage?stageWeights[stage]:stageWeights.early.map((v,i)=>v*mix.setup+stageWeights.middle[i]*mix.exchange+stageWeights.late[i]*mix.finish);
 const terms=Object.fromEntries(keys.map((k,i)=>[k,base.terms[k]/old[i]*weights[i]/100]));
 terms.control=(controlValue(p,q,options.resolveUnits)-controlValue(q,p,options.resolveUnits))*weights[6]/100;
 terms.futureWin=(routeValue(p,q,options.resolveUnits)-routeValue(q,p,options.resolveUnits))*weights[7]/100;
 return {...base,stage,priorities:mix,terms,value:clamp(Object.values(terms).reduce((a,b)=>a+b,0),-.95,.95),unimplementedWeight:0};
}
return Object.assign(evaluatePublicBoardC,{phaseFor,objectiveFor});

})();
function weightedEvaluator(g,runtime){let priorities;try{const own=g.players.find(p=>p.id===g.turnPlayer),enemy=g.players.find(p=>p.id!==g.turnPlayer);priorities=strategyFor(g,own,enemy,runtime).objective.priorities;}catch{}return (state,id)=>{try{return publicWeightedBoard(state,id,{priorities}).value;}catch{return 0;}};}
function chooseTreeCandidate(input,normal,runtime,{
  iterations=32,nodeBudget=48,maxDepth=3,expired=()=>false,evaluate=null,standardWeighted=false,onProgress=()=>{},onEvaluate=null,trace=null
}={}){
  const weighted=typeof evaluate==='function';
  const pro=weighted&&!standardWeighted;
  if(trace)trace.status='ineligible';
  const {observation:g,legalActions}=input;
  const actor=g?.turnPlayer;
  if(!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||
     (!pro&&!['attack_turn','end_turn'].includes(normal?.type))||Object.hasOwn(g,'referenceRngState')||
     g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active)return normal;
  const opts={evaluateKnockout:true,publicEnergyMove:true};
  const direct=legalActions.filter(a=>a.type==='attack_turn').slice(0,8);
  // A proven winning direct attack takes priority over a nonterminal
  // knockout earlier in the menu. Otherwise preserve the old KO guard.
  const directHits = new Map();
  let directKnockout=false;
  for(const action of direct){
    if(expired())return normal;
    const hit=runtime.previewAIAttack(g,actor,action,opts);
    directHits.set(action,hit);
    if(hit.exact&&hit.win===true){
      if(pro)onProgress(action,{reason:'public_terminal_win',score:10000,transitions:0,depth:0});
      return action;
    }
    if(hit.exact&&hit.damage>=hp(enemy.active))directKnockout=true;
  }
  if(directKnockout&&!pro)return normal;
  const original=normal.type==='attack_turn'?(directHits.get(normal) || runtime.previewAIAttack(g,actor,normal,opts)):null;
  const uncertain=original&&(!original.exact||!Number.isFinite(original.damage));
  if(uncertain&&!pro)return normal;
  const baseline=original&&!uncertain?exchangeWithPlan(g,actor,original,normal,runtime,{probes:6,terminalThreats:true}):0;
  const strategy=strategyFor(g,own,enemy,runtime,input.priorStrategy),allowed=new Set(['bench_basic','attach_energy','evolve','retreat','play_item','play_supporter','use_ability']);
  const urgent=pro&&(enemy.prizes<=3||own.prizes<=2||strategy.objective.readyCount>0||directKnockout);
  if(trace){
    trace.status='searching';
    trace.urgent=urgent;
    // Leave room for the independent last-stage reply check and Worker delivery.
    nodeBudget=urgent?16:8;
    iterations=urgent?14:7;
  }
  const midgame = standardWeighted && strategy.phase === 'exchange'
    ? midgameEvaluator(own,enemy,strategy,runtime) : null;
  let local=(0x83ad721b^(g.turnNumber||0)^own.hand.length)>>>0,used=0;
  const random=()=>{local=(Math.imul(local,1664525)+1013904223)>>>0;return local/4294967296;};
  const transitions=new WeakMap();
  const initialValue=weighted?evaluate(g,actor):0;
  function make(state,first,depth,cost,committed=false){
    const side=state.players.find(p=>p.id===actor),rival=state.players.find(p=>p.id!==actor);
    const option=depth===0?{moves:direct,next:legalActions}:runtime.previewAIOptions(state,actor,{attacks:8,preparations:16,includeEffects:true,tactical:true,publicEnergyMove:true,diverse:true});
    const ranked=depth>=maxDepth?[]:option.next.filter(a=>{if(!allowed.has(a.type)||a.referenceTrainerCoinStart)return false;const gain=repeatedEnergyMoveGain(side,a,runtime);return gain===null||gain>0.001;}).map((action,index)=>({action,index,score:preparationRank(state,side,rival,action,strategy,runtime)}))
      // A non-positive attachment (a wall/support Pokemon, an already
      // ready attacker) is not a development branch: the board heuristic
      // alone must not resurrect it in the tree. Playtest 2026-12-21.
      .filter(row=>row.action.type!=='attach_energy'||row.score>0)
      .sort((a,b)=>b.score-a.score||a.index-b.index);
    const keys=new Set();
    const unique=ranked.filter(({action:a})=>{
      const e=a.type==='attach_energy'?side.hand[a.cardIndex]:null;
      const key=e&&!e.isSpecial&&!e.special&&e.cardType!=='SPECIAL_ENERGY'?JSON.stringify([a.type,a.target,e.energyType]):JSON.stringify(a);
      if(keys.has(key))return false;keys.add(key);return true;
    });
    const actions=diverseTreeBranches(unique,depth===0?8:5);
    if(urgent){
      // Probe a switch into an available attack before speculative development.
      const priority=a=>a.type==='retreat'&&!option.moves.length?0:
        a.type==='play_supporter'&&effectPlan(side,a,runtime)?.commands?.includes('FORCE_SWITCH')?1:
        a.type==='attach_energy'||a.type==='evolve'?2:3;
      actions.sort((a,b)=>priority(a)-priority(b));
    }
    // The board heuristic breaks ties between lines; the exchange (damage,
    // prizes, the public reply) carries the decision. Cap the board term so
    // a readiness swing the exchange already prices cannot dominate it.
    const board=weighted?Math.max(-30,Math.min(30,240*(evaluate(state,actor)-initialValue) + (depth && midgame ? midgame(side) : 0))):0;
    let score=board-cost,proved=false,win=false;
    for(const move of option.moves){
      if(expired())break;
      const hit=depth===0 ? directHits.get(move) : runtime.previewAIAttack(state,actor,move,opts);
      if(!hit.exact||!Number.isFinite(hit.damage)||hit.damage<=0)continue;
      const exchange = !depth && move===normal ? baseline : exchangeWithPlan(state,actor,hit,move,runtime,{probes:6,terminalThreats:true});
      const value=(hit.win?10000:exchange+board)-cost;
      if(value>score){
        score=value;proved=Boolean(hit.win||hit.damage>=hp(rival.active)&&hit.prizes>0);win=Boolean(hit.win);
      }
    }
    return {state,first,depth,cost,score,proved,win,committed,untried:depth<maxDepth&&!win?actions:[],children:[],visits:0,sum:0,best:null};
  }
  function advance(parent,action){
    if(expired())return null;
    let cached=transitions.get(parent);
    if(!cached){cached=new Map();transitions.set(parent,cached);}
    const key=JSON.stringify(action);
    // Rollouts revisit edges before expansion. Count the request against
    // the standard search budget even when reusing its deterministic child.
    if(cached.has(key)){
      if(!pro) used++;
      return cached.get(key);
    }
    if(used>=nodeBudget)return null;
    used++;
    if(trace)trace.transitions++;
    const state=runtime.previewAITransition(parent.state,actor,action,{tactical:true});
    if(!state){
      // A deck search cannot be previewed without inventing its result, but
      // dropping the branch would make every search invisible to the tree.
      // Keep it as a leaf scored by its public preparation value instead.
      const side=parent.state.players.find(p=>p.id===actor),rival=parent.state.players.find(p=>p.id!==actor);
      const plan=effectPlan(side,action,runtime);
      if(plan?.commands?.includes('SEARCH_DECK')){
        const cost=parent.cost+8+(action.energyIds?.length||0)*24+(action.type==='play_supporter'?12:0)+(action.type==='play_item'?5:0);
        const leaf={state:parent.state,first:parent.first||action,depth:parent.depth+1,cost,
          score:baseline+preparationRank(parent.state,side,rival,action,strategy,runtime)*0.9,
          proved:false,win:false,committed:true,untried:[],children:[],visits:0,sum:0,best:null};
        cached.set(key,leaf);
        return leaf;
      }
      cached.set(key,null);return null;
    }
    const cost=parent.cost+8+(action.energyIds?.length||0)*24+(action.type==='play_supporter'?12:0)+(action.type==='play_item'?5:0);
    const committed=parent.committed||action.type==='play_supporter'||action.type==='retreat';
    const child=make(state,parent.first||action,parent.depth+1,cost,committed);
    if(trace)trace.maxDepth=Math.max(trace.maxDepth,child.depth);
    cached.set(key,child);
    return child;
  }
  const root=make(g,null,0,0);
  const recordBest=(node,leaf)=>{
    // A nonterminal prize estimate alone cannot justify spending the turn's
    // supporter or retreat when a legal attack is already available. The
    // loss replay demonstrates that this can throw away a winning game.
    if(uncertain&&!leaf.win)return;
    if(original&&leaf.committed&&!leaf.win&&leaf.score<=baseline+40)return;
    if(leaf.first&&(!node.best||leaf.score>node.best.score))node.best={first:leaf.first,score:leaf.score,proved:leaf.proved,win:leaf.win,depth:leaf.depth};
  };
  let choice=normal,bestScore=baseline+18;
  if(pro)bestScore=Math.max(bestScore,root.score+12);
  for(let iteration=0;iteration<iterations&&used<nodeBudget&&!expired();iteration++){
    let node=root;const path=[root];
    // Select already-explored routes by their average result and uncertainty.
    while(!node.untried.length&&node.children.length){
      node=node.children.reduce((best,child)=>{
        const value=x=>x.visits?x.sum/x.visits+1.4*Math.sqrt(Math.log(Math.max(2,node.visits))/x.visits):Infinity;
        return !best||value(child)>value(best)?child:best;
      },null);
      path.push(node);
    }
    // Expand one previously untested legal preparation.
    while(node.untried.length&&used<nodeBudget&&!expired()){
      const index=urgent&&iteration<3?0:Math.floor(random()*Math.min(3,node.untried.length));
      const action=node.untried.splice(index,1)[0],child=advance(node,action);
      if(!child)continue;
      node.children.push(child);node=child;path.push(node);break;
    }
    let leaf=node,bestLeaf=node;
    // Sample a short continuation. Any unknown or random transition is
    // rejected by the canonical preview boundary instead of guessed.
    while(leaf.depth<maxDepth&&!leaf.win&&leaf.untried.length&&used<nodeBudget&&!expired()){
      const choices=leaf.untried.slice(0,3);
      const offset=urgent&&iteration<3?0:Math.floor(random()*choices.length);
      let child=null;
      for(let i=0;i<choices.length&&!child&&used<nodeBudget;i++)child=advance(leaf,choices[(offset+i)%choices.length]);
      if(!child)break;
      leaf=child;if(leaf.score>bestLeaf.score)bestLeaf=leaf;
    }
    if(expired())break;
    if(onEvaluate&&bestLeaf.first)onEvaluate(bestLeaf.first,bestLeaf.score,bestLeaf.state,bestLeaf.depth);
    const reward=bestLeaf.win?10:Math.max(-10,Math.min(10,bestLeaf.score/100));
    for(const visited of path){visited.visits++;visited.sum+=reward;recordBest(visited,bestLeaf);}
    if(pro&&root.best&&root.best.score>bestScore){
      bestScore=root.best.score;
      choice=root.best.first;
      onProgress(choice,{reason:'teacher_tree',score:bestScore,transitions:used,depth:root.best.depth});
    }
    if(root.best?.win){if(trace)trace.status='win';return root.best.first;}
    if(!root.children.length&&!root.untried.length)break;
  }
  // First experiment: accept only a proven prize-taking route or an exact
  // new attack from a passing position, and require a meaningful advantage.
  if(trace)trace.status=expired()?'deadline':used>=nodeBudget?'node_limit':used?'compared':'no_preparation';
  if(pro)return choice;
  const best=root.children.map(child=>child.best).filter(x=>x&&(x.proved||normal.type==='end_turn')&&x.score>baseline+18).sort((a,b)=>b.score-a.score)[0];
  return best?.first||normal;
}
// Repeated voluntary own-field energy moves must have a concrete positive
// visible benefit. Do not filter mandatory choices or uncertain effects.
function repeatedEnergyMoveGain(own,action,runtime){
  if(action.type!=='use_ability')return null;
  const source=field(own).find(c=>id(c)===action.sourceInstanceId);
  const plan=effectPlan(own,action,runtime);
  if(plan?.mechanic!=='MASS_ATTACHED_ENERGY_MOVE'||!plan.repeated||plan.switchBeforeMove||
     !['self','ownBench','ownField','ownOther','ownActive'].includes(plan.source)||
     !['self','ownBench','ownField','ownOther','ownActive'].includes(plan.target))return null;
  const energyIds=action.selections?.energy;
  if(!Array.isArray(energyIds))return null;
  if(!energyIds.length)return 0;
  const cards=field(own).map(c=>({...c,energyCards:[...(c.energyCards||[])]}));
  const score=xs=>xs.reduce((total,c,index)=>total+(index===0?1.5:1)*attackPotential(c,[],{},runtime.energyUnits(c)),0);
  const before=score(cards);
  for(const [i,energyId] of energyIds.entries()){
    const from=cards.find(c=>c.energyCards.some(e=>id(e)===energyId));
    const targetId=plan.target==='self'?id(source):plan.target==='ownActive'?id(own.active):action.selections?.['moveTo'+(plan.multi?i:0)]?.[0];
    const target=cards.find(c=>id(c)===targetId);
    if(!from||!target||from===target)return null;
    target.energyCards.push(from.energyCards.splice(from.energyCards.findIndex(e=>id(e)===energyId),1)[0]);
  }
  return score(cards)-before;
}
function filterRepeatedEnergyMoves(input,runtime){
  const g=input.observation,actor=g?.turnPlayer;
  if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
     !input.legalActions.some(a=>a.type==='end_turn')||Object.hasOwn(g,'referenceRngState')||
     g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return input;
  const own=g.players.find(p=>p.id===actor);
  if(!own?.active)return input;
  const legalActions=input.legalActions.filter(a=>{
    const gain=repeatedEnergyMoveGain(own,a,runtime);
    return gain===null||gain>0.001;
  });
  return legalActions.length===input.legalActions.length?input:{...input,legalActions};
}
// A bounded, deterministic companion search to the existing Monte Carlo
// tree: allow a temporarily inferior routing step only when a complete legal
// line proves a new knockout. Equivalent energy allocations are visited once.
function chooseRepeatedEnergyLookahead(input,runtime,{maxDepth=3,nodeBudget=48}={}){
  const g=input?.observation,actor=g?.turnPlayer;
  if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||
     g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return null;
  const own=g.players.find(p=>p.id===actor),other=g.players.find(p=>p.id!==actor);
  if(!own?.active||!other?.active)return null;
  const roots=input.legalActions.filter(a=>repeatedEnergyMoveGain(own,a,runtime)!==null);
  if(!roots.length)return null;
  const attackOpts={evaluateKnockout:true,publicEnergyMove:true};
  const targetHP=hp(other.active);
  // Do not displace an immediately available knockout.
  for(const a of input.legalActions.filter(a=>a.type==='attack_turn')){
    const hit=runtime.previewAIAttack(g,actor,a,attackOpts);
    if(hit.exact&&(hit.win||hit.damage>=targetHP))return null;
  }
  const signature=state=>JSON.stringify(state.players.map(p=>field(p).map(c=>[
    id(c),c.hp,c.damage,c.statusCondition,
    (c.energyCards||[]).map(e=>e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'?id(e):e.energyType).sort()
  ])));
  const visited=new Set([signature(g)]);
  let frontier=[{state:g,first:null}],used=0,best=null;
  for(let depth=1;depth<=maxDepth&&frontier.length&&used<nodeBudget;depth++){
    const next=[];
    for(const node of frontier){
      const side=node.state.players.find(p=>p.id===actor);
      const routes=node.first?runtime.previewAIRepeatedEnergyMoves(node.state,actor,48):roots;
      const ranked=routes.map((a,i)=>({a,i,gain:repeatedEnergyMoveGain(side,a,runtime)}))
        .filter(x=>x.gain!==null&&x.a.selections?.energy?.length)
        .sort((a,b)=>b.gain-a.gain||a.i-b.i);
      // Retain a bounded set including some temporarily non-beneficial moves.
      const candidates=[...ranked.slice(0,6),...ranked.filter(x=>x.gain<=0).slice(0,2)];
      for(const {a} of [...new Set(candidates)]){
        if(used>=nodeBudget)break;
        used++;
        const state=runtime.previewAITransition(node.state,actor,a,{tactical:true});
        if(!state)continue;
        const key=signature(state);
        if(visited.has(key))continue;
        visited.add(key);
        const first=node.first||a;
        const options=runtime.previewAIOptions(state,actor,{attacks:8,preparations:0,publicEnergyMove:true});
        for(const move of options.moves){
          const hit=runtime.previewAIAttack(state,actor,move,attackOpts);
          if(!hit.exact||!Number.isFinite(hit.damage)||!(hit.win||hit.damage>=targetHP&&hit.prizes>0))continue;
          const score=(hit.win?10000:1000+100*(hit.prizes||0))-depth*12;
          if(!best||score>best.score)best={first,score,win:hit.win};
        }
        if(depth<maxDepth)next.push({state,first});
      }
    }
    if(best?.win)return best.first;
    frontier=next;
  }
  return best?.first||null;
}
// Compare deterministic preparation routes before the ordinary policy
// commits an energy, evolution, item or ability. Preserve opaque choices,
// immediate knockouts, and the existing late-turn tree.
function chooseEarlyPreparationCandidate(input,normal,runtime,{nodeBudget=24}={}){
  const {observation:g,legalActions}=input;
  const actor=g?.turnPlayer;
  const allowed=new Set(['bench_basic','attach_energy','evolve','retreat','play_item','play_supporter','use_ability']);
  if(!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||
     !allowed.has(normal?.type)||normal.referenceTrainerCoinStart||
     Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active)return normal;
  const opts={evaluateKnockout:true,publicEnergyMove:true};
  for(const a of legalActions.filter(a=>a.type==='attack_turn').slice(0,8)){
    const h=runtime.previewAIAttack(g,actor,a,opts);
    if(h.exact&&(h.win||h.damage>=hp(enemy.active)))return normal;
  }
  const strat=strategyFor(g,own,enemy,runtime),key=a=>JSON.stringify(a);
  const safe=a=>allowed.has(a.type)&&!a.referenceTrainerCoinStart;
  const rank=(state,actions)=>{
    const p=state.players.find(x=>x.id===actor),o=state.players.find(x=>x.id!==actor);
    return actions.filter(safe).map((action,index)=>({action,index,score:preparationRank(state,p,o,action,strat,runtime)}))
      .sort((a,b)=>b.score-a.score||a.index-b.index);
  };
  let used=0;
  const transition=(state,a)=>{
    if(used>=nodeBudget)return null;
    used++;
    return runtime.previewAITransition(state,actor,a,{tactical:true});
  };
  const cost=a=>8+(a.energyIds?.length||0)*24+(a.type==='play_supporter'?12:0)+(a.type==='play_item'?5:0);
  function value(state,spent){
    const target=state.players.find(p=>p.id!==actor).active;
    let best={score:-spent,proved:false,win:false};
    for(const move of runtime.previewAIOptions(state,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves){
      const h=runtime.previewAIAttack(state,actor,move,opts);
      if(!h.exact||!Number.isFinite(h.damage)||h.damage<=0)continue;
      const score=(h.win?10000:exchangeWithPlan(state,actor,h,move,runtime,{probes:4,terminalThreats:true}))-spent;
      if(score>best.score)best={score,proved:Boolean(h.win||h.damage>=hp(target)&&h.prizes>0),win:Boolean(h.win)};
    }
    return best;
  }
  function evaluate(first,state){
    let best=value(state,cost(first));
    if(best.win)return best;
    const next=runtime.previewAIOptions(state,actor,{attacks:0,preparations:12,includeEffects:true,tactical:true,publicEnergyMove:true,diverse:true}).next;
    for(const a of diverseTreeBranches(rank(state,next),3)){
      const after=transition(state,a);
      if(!after)continue;
      const v=value(after,cost(first)+cost(a));
      if(v.score>best.score)best=v;
    }
    return best;
  }
  // If the normal route involves unknown draws/searches, do not invent its outcome.
  const initial=transition(g,normal);
  if(!initial)return normal;
  const baseline=evaluate(normal,initial);
  if(baseline.win)return normal;
  let best=baseline,choice=normal;
  const alternatives=diverseTreeBranches(rank(g,legalActions.filter(a=>key(a)!==key(normal))),5);
  for(const first of alternatives){
    // Leave the supporter's irreversible commitment to the ordinary policy
    // unless the route proves an immediate game win.
    const state=transition(g,first);
    if(!state)continue;
    const v=evaluate(first,state);
    if(v.proved&&v.score>baseline.score+35&&v.score>best.score&&
       (first.type!=='play_supporter'||normal.type==='play_supporter'||v.win)){
      best=v;choice=first;
    }
  }
  return choice;
}
// Value visible development without inventing a draw or an evolution that
// has not happened. A reserve only earns credit for its printed attacks and
// attached energy, and a known evolution in our own hand is a small bonus.
function visibleDevelopmentValue(state,actor,runtime){
  const own=state.players.find(p=>p.id===actor);
  const power=c=>attackPotential(c,[],own.strategyDeckProfile?.energy||{},runtime.energyUnits(c));
  const bench=own.bench.map(c=>{
    const now=power(c);
    const evolution=own.hand.filter(x=>x.kind==='pokemon'&&x.evolvesFrom===(c.species||c.name)&&x.evolvesFrom)
      .map(x=>power({...x,energyCards:c.energyCards||[]}));
    return Math.min(160,now)*0.65+Math.min(70,Math.max(0,...evolution))*0.22;
  }).sort((a,b)=>b-a);
  return Math.min(160,power(own.active))*0.28+(bench[0]||0)+0.35*(bench[1]||0)+
    (own.bench.length?12:0)-(own.bench.length>3?(own.bench.length-3)*10:0);
}
// Compare a quiet preparation or pass against alternative visible setup.
// Preserve opaque effects, terminal attacks and paid retreat decisions.
function chooseDevelopmentRoute(input,normal,runtime,{nodeBudget=12}={}){
  const {observation:g,legalActions}=input,actor=g?.turnPlayer;
  const types=new Set(['bench_basic','evolve','attach_energy','end_turn']);
  if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    // Seed 4093835116: replacing early bench/evolution with attachment
    // lost two previously won games. Preserve their setup ordering.
    !['attach_energy','end_turn'].includes(normal?.type)||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active||own.prizes<=2||enemy.prizes<=2)return normal;
  const options={evaluateKnockout:true,publicEnergyMove:true};
  // Do not suppress a currently available knockout or an opaque attack.
  for(const a of legalActions.filter(a=>a.type==='attack_turn')){
    const hit=runtime.previewAIAttack(g,actor,a,options);
    if(!hit.exact||hit.win||hit.damage>=hp(enemy.active))return normal;
  }
  const baseDev=visibleDevelopmentValue(g,actor,runtime);
  function evaluate(state,cost){
    const target=state.players.find(p=>p.id!==actor).active;
    const moves=runtime.previewAIOptions(state,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves;
    let immediate=publicExchange(state,actor,{damage:0,exact:true},runtime,{probes:4,terminalThreats:true});
    for(const a of moves){
      const hit=runtime.previewAIAttack(state,actor,a,options);
      if(!hit.exact||!Number.isFinite(hit.damage))return null;
      if(hit.win)return {score:10000-cost,immediate:10000,win:true};
      immediate=Math.max(immediate,exchangeWithPlan(state,actor,hit,a,runtime,{probes:4,terminalThreats:true}));
    }
    return {score:immediate+visibleDevelopmentValue(state,actor,runtime)-baseDev-cost,immediate,win:false};
  }
  let used=0;
  const advance=(state,a)=>{
    if(a.type==='end_turn')return state;
    if(used>=nodeBudget)return null;
    used++;
    return runtime.previewAITransition(state,actor,a,{tactical:true});
  };
  const fee=a=>a.type==='end_turn'?0:a.type==='bench_basic'?8:5;
  const initial=advance(g,normal);
  if(!initial)return normal;
  const baseline=evaluate(initial,fee(normal));
  if(!baseline||baseline.win)return normal;
  // Keep the established attachment when it enables a currently usable
  // counter-transfer ability. A speculative weak attack is not enough to
  // trade away that public setup. Proven immediate wins remain eligible.
  const holder=normal.type==='attach_energy'?(normal.target==='active'?own.active:own.bench[normal.target]):null;
  const counterSetup=Boolean(holder&&runtime.publicCounterTransferReady&&
    !runtime.publicCounterTransferReady(g,actor,id(holder))&&runtime.publicCounterTransferReady(initial,actor,id(holder)));
  const strategy=strategyFor(g,own,enemy,runtime);
  const ranked=legalActions.filter(a=>types.has(a.type)&&a.type!=='end_turn'&&JSON.stringify(a)!==JSON.stringify(normal))
    .map((action,index)=>({action,index,score:preparationRank(g,own,enemy,action,strategy,runtime)}))
    .sort((a,b)=>b.score-a.score||a.index-b.index);
  let best=baseline,choice=normal;
  for(const action of diverseTreeBranches(ranked,5)){
    const state=advance(g,action);
    if(!state)continue;
    let value=evaluate(state,fee(action));
    if(!value)continue;
    // A quiet setup must not trade away an existing strong attack or walk
    // into a terminal public reply. No speculative supporter or coin action.
    if(counterSetup&&!value.win)continue;
    if((value.win||value.immediate>=baseline.immediate-8)&&value.score>best.score+18){
      best=value;choice=action;
    }
  }
  return choice;
}
function chooseFieldEnergyAttack(input,normal,runtime){
  const g=input.observation,actor=g.turnPlayer;
  if(!g.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||normal?.type!=='attack_turn'||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const options={evaluateKnockout:true,publicEnergyMove:true},enemy=g.players.find(p=>p.id!==actor);
  if(!enemy?.active)return normal;
  const rows=input.legalActions.filter(a=>a.type==='attack_turn'&&a.attackIndex===normal.attackIndex&&a.toolAttackId===normal.toolAttackId&&a.evolutionAttackId===normal.evolutionAttackId).map(a=>({a,h:runtime.previewAIAttack(g,actor,a,options)})).filter(x=>x.h.exact&&x.h.energyAfterAttack?.field===true&&Number.isFinite(x.h.damage));
  if(!rows.length)return normal;
  const ko=rows.filter(x=>x.h.damage>=hp(enemy.active)&&x.h.prizes>0);
  if(ko.length)return ko.sort((a,b)=>Number(Boolean(b.h.win))-Number(Boolean(a.h.win))||a.h.energyAfterAttack.energyIds.length-b.h.energyAfterAttack.energyIds.length)[0].a;
  return normal;
}
// Compare only exact, visible copied attacks. Keep the canonical loop-safe
// order when secondary effects cannot be evaluated, unless a win is proven.
function choosePublicCopyCandidate(input,normal,runtime) {
  const g=input.observation,choice=g?.pendingReferenceChoice;
  if(choice?.kind!=='ATTACK_DEFERRED_COPY_CHOICE'||choice.scope!=='publicCopy'||choice.stage!=='pick')return normal;
  if(Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==choice.playerId&&p.hand?.length))return normal;
  const target=g.players.find(p=>p.id!==choice.playerId)?.active;
  if(!target)return normal;
  const rank=hit=>hit?.exact&&Number.isFinite(hit.damage)?[Number(hit.win===true),Number.isInteger(hit.prizes)?hit.prizes:0,Math.min(hit.damage,Math.max(0,target.hp-(target.damage||0)))]:null;
  const better=(a,b)=>a[0]>b[0]||a[0]===b[0]&&(a[1]>b[1]||a[1]===b[1]&&a[2]>b[2]);
  let best=normal,score=rank(runtime.previewAIPublicCopy(g,choice.playerId,normal));
  for(const a of input.legalActions.slice(0,32)){
    if(a===normal||a.type!=='resolve_reference_choice')continue;
    const next=rank(runtime.previewAIPublicCopy(g,choice.playerId,a));
    if(next&&(score?better(next,score):next[0]===1)){best=a;score=next;}
  }
  return best;
}
// Re-evaluate a paid or free retreat against other legal retreat targets.
// All transitions are public deterministic previews; no guessed card draws.
// Only override when the alternative preserves immediate damage/prizes and
// improves the estimated exchange after accounting for the payment.
function chooseRetreatExchange(input,normal,runtime){
  const g=input.observation,actor=g?.turnPlayer;
  if(normal?.type!=='retreat'||!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||
     Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active)return normal;
  const opts={evaluateKnockout:true,publicEnergyMove:true};
  const evaluate=a=>{
    if(!Array.isArray(a.energyIds))return null;
    const state=runtime.previewAITransition(g,actor,a,{tactical:true});
    if(!state)return null;
    const moves=runtime.previewAIOptions(state,actor,{attacks:8,preparations:0,publicEnergyMove:true});
    if(!moves?.moves?.length)return null;
    let best=null;
    for(const move of moves.moves){
      const hit=runtime.previewAIAttack(state,actor,move,opts);
      if(!hit.exact||!Number.isFinite(hit.damage))return null;
      const ko=hit.damage>=hp(enemy.active);
      const damage=Math.min(hp(enemy.active),hit.damage);
      const prizes=ko?(hit.prizes||0):0;
      const score=hit.win?10000:exchangeWithPlan(state,actor,hit,move,runtime,{probes:5,terminalThreats:true})-12*a.energyIds.length;
      const row={score,damage,prizes,win:hit.win===true};
      if(!best||row.score>best.score)best=row;
    }
    return best;
  };
  const base=evaluate(normal);
  if(!base||base.win)return normal;
  let choice=normal,best=base;
  // At most five distinct targets and two payment choices per target.
  const counts=new Map();
  for(const a of input.legalActions){
    if(a.type!=='retreat'||a===normal)continue;
    const key=a.benchInstanceId;
    if(!key||(!counts.has(key)&&counts.size>=5)||(counts.get(key)||0)>=2)continue;
    counts.set(key,(counts.get(key)||0)+1);
    const row=evaluate(a);
    if(!row)continue;
    if(row.win||row.prizes>=base.prizes&&row.damage>=base.damage&&row.score>best.score+20){
      best=row;choice=a;
      if(row.win)break;
    }
  }
  return choice;
}
// A legal self-attachment-and-draw ability does not spend the normal
// attachment. Preserve that option before consuming its compatible energy.
function chooseSelfAttachDrawOrder(input,normal,runtime){
  const {observation:g,legalActions}=input,actor=g?.turnPlayer;
  if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    normal?.type!=='attach_energy'||!legalActions.includes(normal)||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active||own.normalEnergyAttached||own.deckCount<3)return normal;
  const energy=own.hand[normal.cardIndex],target=normal.target==='active'?own.active:own.bench[normal.target];
  if(!energy||energy.kind!=='energy'||!energy.energyType||energy.isSpecial||energy.special||energy.cardType==='SPECIAL_ENERGY'||!target)return normal;
  const candidates=legalActions.filter(a=>{
    if(a.type!=='use_ability'||a.referenceTrainerCoinStart||a.selections?.energy?.length!==1||a.selections.energy[0]!==id(energy))return false;
    const plan=effectPlan(own,a,runtime);
    return plan?.mechanic==='ABILITY_ATTACH_SELF_DRAW'&&plan.type===energy.energyType&&
      plan.amount===1&&plan.commands?.length===2&&plan.commands.includes('ATTACH_ENERGY')&&plan.commands.includes('DRAW');
  });
  const sameTarget=candidates.find(a=>a.sourceInstanceId===id(target));
  if(sameTarget)return sameTarget;
  if(!candidates.length||own.prizes<=2||enemy.prizes<=2||legalActions.some(a=>a.type==='attack_turn'))return normal;
  // Different target: do not sacrifice an available attack or develop at the
  // expense of a known evolution line. Never preview a hidden draw.
  const after=runtime.previewAITransition(g,actor,normal,{tactical:true});
  if(!after||runtime.previewAIOptions(after,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves.length)return normal;
  if(own.hand.some(c=>c.kind==='pokemon'&&c.evolvesFrom===(target.species||target.name)))return normal;
  return candidates.find(a=>a.sourceInstanceId===id(own.active))||normal;
}

// Standard play retains its existing tactical baseline and does not invoke
// the teacher evaluator, Worker search, or a paid/network service.
const strategicReceipts=new WeakMap();
function strategicDecisionSummary(input,action,runtime,reason){
 const g=input.observation,actor=g?.turnPlayer;
 if(!action||!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return null;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active)return null;
 const strategy=strategyFor(g,own,enemy,runtime,input.priorStrategy),objective=strategy.objective;
 const publicRoute=r=>r?{species:r.species===r.targetId?null:r.species,destination:r.destination===r.targetId?null:r.destination,steps:r.steps,missingEnergy:r.missingEnergy,knownStages:r.knownStages}:null;
 const plan={primary:publicRoute(strategy.plan?.primary),backup:publicRoute(strategy.plan?.backup),control:strategy.plan?.control,draw:strategy.plan?.draw,continuity:strategy.plan?.continuity};
 const itemLock=action.type==='attack_turn'&&runtime.record(own.active)?.attacks?.[action.attackIndex]?.plan?.mechanic==='ITEM_LOCK';
 return {schema:2,...objective,plan,...(action.type==="attach_energy"?{attachment:attachmentPlan(own,action,runtime,strategy.plan)}:{}),...(strategy.line?{line:strategy.line}:{}),action:action.type,reason:reason||(itemLock?'maintain_item_lock':action.type==='retreat'?'compare_retreat_exchange':action.type==='attach_energy'?'develop_energy_route':action.type==='evolve'?'develop_evolution_route':'evaluate_public_plan')};
}
function getStrategicDecisionReceipt(action){return strategicReceipts.get(action)||null;}
function chooseTacticalCandidate(input){
 input=planForPlay(input);
 const previous = decisionStrategies,oldRuntime=standardRuntime;
 decisionStrategies = new WeakMap();
 decisionStrategies.root=input.observation;
 decisionStrategies.prior=input.priorStrategy;
 standardRuntime=previewScope(require('./pokeca_reference_effect_runtime'));
 try { return standardDecision(filterAttachments(input,standardRuntime)); }
 finally { decisionStrategies = previous; standardRuntime=oldRuntime; }
}
function standardDecision(input){
 const action=chooseTacticalCandidateCore(input);
 strategicReceipts.delete(action);
 try{const receipt=strategicDecisionSummary(input,action,require('./pokeca_reference_effect_runtime'),decisionStrategies.freeAcceleration===action?'free_acceleration_before_closing':undefined);if(receipt)strategicReceipts.set(action,receipt);}catch{}
 return action;
}
// Two manual attachments can develop a line while its evolutions are still
// unknown. Use only registered routes, visible cards and the legal menu.
function needsDevelopment(own,enemy,objective){
 // Reopen development after losing an attacker. Preserve resources near
 // deck-out or a short prize race, even with an incomplete board.
 return own.deckCount>=10&&own.prizes>2&&enemy.prizes>2&&
   (objective.phase==='setup'||objective.readyCount<2||own.hand.length<=3);
}

function openingGaps(own,runtime){
 const routes=own.strategyDeckProfile?.attackRoutes||[],roster=field(own);
 const hand=own.hand.filter(c=>c.kind==='energy').map(c=>[c.energyType]);
 let evolution=false,energy=false,main=false;
 for(const mon of roster){
  const name=mon.species||mon.name,units=runtime.energyUnits(mon);
  for(const r of routes){
   if(r.from===name&&!own.hand.some(h=>h.evolvesFrom===name))evolution=true;
   if(r.name!==name&&r.from!==name&&!routes.some(m=>m.from===name&&m.name===r.from))continue;
   for(const attack of r.attacks){
    main=true;
    const need=attackMissing(attack.cost,units);
    if(need&&need-attackMissing(attack.cost,units.concat(hand))<Math.min(2,need))energy=true;
   }
  }
 }
 return {energy:energy||(!main&&!hand.length),evolution,bench:!main||own.bench.length<3};
}

function openingResource(input,runtime,closing=false){
 const {observation:g,legalActions:menu}=input;
 const own=g.players.find(p=>p.id===g.turnPlayer),enemy=g.players.find(p=>p!==own);
 if(!own?.active||!enemy?.active||!own.strategyDeckProfile?.inventory||
    !needsDevelopment(own,enemy,strategyFor(g,own,enemy,runtime,input.priorStrategy).objective))return;
 const gap=openingGaps(own,runtime);
 // A full board can still run out of usable resources. Treat a hand with
 // no playable development as thin, even when it contains several cards.
 const development=menu.some(a=>['evolve','attach_energy','bench_basic'].includes(a.type));
 const thin=own.hand.length<=3||(!development&&own.hand.length<=5);
 const shortage=gap.energy||gap.bench||gap.evolution;
 if(!shortage&&!thin&&!closing)return;
 const attacking=menu.some(a=>a.type==='attack_turn');
 const searchFirst=shortage&&!own.turnLimits?.supporterUsed&&
   !menu.some(a=>a.type==='play_supporter')&&
   !own.normalEnergyAttached&&own.bench.length<3;
 let best=0,choice;
 for(const a of menu){
  if(!['play_item','play_supporter','use_ability'].includes(a.type)||a.referenceTrainerCoinStart)continue;
  const plan=effectPlan(own,a,runtime),commands=plan?.commands||[];
  const search=commands.includes('SEARCH_DECK'),draw=commands.includes('DRAW');
  if(!search&&!draw||commands.some(k=>!['DRAW','RETURN_TO_DECK','SHUFFLE_DECK','SEARCH_DECK','ADD_TO_HAND','REVEAL','ATTACH_ENERGY','BENCH_FROM_ZONE'].includes(k)))continue;
  const free=a.type==='use_ability'&&!commands.includes('ATTACH_ENERGY')&&
    (commands.length===1&&draw||search&&commands.includes('ADD_TO_HAND'));
  const energy=search&&(commands.includes('ATTACH_ENERGY')||/energy/i.test(plan.category||''));
  const bench=commands.includes('BENCH_FROM_ZONE');
  if(bench&&(!gap.bench||own.bench.length>=3))continue;
  if(!closing&&!free&&!(searchFirst&&a.type==='play_item'&&(search||draw&&!commands.includes('RETURN_TO_DECK'))))continue;
  if(!closing&&attacking){
   // Spending a free draw before committing a resource may expose a better
   // evolution or attachment. Keep immediate knockouts and opaque hits.
   if(!free||!thin||commands.includes('RETURN_TO_DECK')&&!search||
      menu.some(move=>{
       if(move.type!=='attack_turn')return false;
       const hit=runtime.previewAIAttack(g,g.turnPlayer,move,{evaluateKnockout:true});
       return !hit?.exact||hit.win||hit.prizes||hit.damage>=hp(enemy.active);
      }))continue;
  }
  if(!shortage&&!thin&&!(draw&&a.type==='play_supporter'&&!development))continue;
  if(a.type==='play_item'&&draw&&commands.includes('RETURN_TO_DECK'))continue;
  if(draw&&plan.limit&&plan.limit<=own.hand.length)continue;
  if(commands.includes('ATTACH_ENERGY')&&!gap.energy)continue;
  if(a.type==='play_supporter'&&draw&&commands.includes('RETURN_TO_DECK')&&
     !thin&&!shortage&&own.hand.length>6)continue;
  const score=free?110:energy&&gap.energy?100:bench?88:search&&!energy&&(gap.evolution||gap.bench)?74:
    draw?40+18*Number(gap.energy)+10*Number(gap.evolution)+8*Number(gap.bench):0;
  if(score>best){best=score;choice=a;}
 }
 return choice;
}

// Compare the lock with paid, legal attacks after a switch. A weak hit
// without a knockout should not foreclose a useful draw or evolution.
function openingBeforeClose(input,normal,runtime,expired){
 const {observation:g,legalActions:menu}=input,actor=g.turnPlayer;
 if(!['attack_turn','end_turn'].includes(normal?.type)||expired())return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active||!own.strategyDeckProfile?.inventory||
    !needsDevelopment(own,enemy,strategyFor(g,own,enemy,runtime,input.priorStrategy).objective))return normal;
 const hit=normal.type==='attack_turn'?runtime.previewAIAttack(g,actor,normal,{evaluateKnockout:true}):{damage:0};
 if(hit?.win||hit?.prizes||hit?.damage>=hp(enemy.active))return normal;
 // Before a strong non-KO, only replenish a short hand if the attack
 // remains payable and its exact damage is preserved after emptying it.
 if(hit?.damage>=120){
  if(!hit.exact||own.hand.length>3||own.deckCount<10||expired())return normal;
  const draw=menu.find(a=>{
   if(a.type!=='play_supporter'||a.referenceTrainerCoinStart)return false;
   const cmds=effectPlan(own,a,runtime)?.commands||[];
   return cmds.includes('DRAW')&&cmds.every(c=>['RETURN_TO_DECK','SHUFFLE_DECK','DRAW'].includes(c));
  });
  if(!draw||menu.some(a=>a.type==='attach_energy'||a.type==='evolve'))return normal;
  const empty={...g,players:g.players.map(p=>p===own?{...p,hand:[]}:p)};
  const next=runtime.previewAIAttack(empty,actor,normal,{evaluateKnockout:true});
  return next?.exact&&next.damage===hit.damage&&!normal.selections?draw:normal;
 }
 const lock=own.active.attacks?.some(a=>LOCK_ATTACK_VALUE[a.plan?.mechanic]);
 if(lock){
  const exits=menu.filter(a=>a.type==='retreat'||a.type==='play_item'&&effectPlan(own,a,runtime)?.commands?.includes('SWITCH'));
  for(const a of exits.slice(0,5)){
   if(expired())break;
   const next=runtime.previewAITransition(g,actor,a,{tactical:true});
   if(!next)continue;
   const promoted=next.players.find(p=>p.id===actor).active;
   if(!promoted||id(promoted)===id(own.active))continue;
   for(const move of runtime.previewAIOptions(next,actor,{attacks:4,preparations:0}).moves){
    const after=runtime.previewAIAttack(next,actor,move,{evaluateKnockout:true});
    if(after.exact&&(after.win||after.damage>=hp(enemy.active)||
       after.damage>=Math.max(120,(hit.damage||0)+80+25*(a.energyIds?.length||0))))return a;
   }
  }
  if(normal.type==='attack_turn'&&LOCK_ATTACK_VALUE[own.active.attacks?.[normal.attackIndex]?.plan?.mechanic])return normal;
 }
 const resource=openingResource(input,runtime,true);
 if(!resource)return normal;
 const plan=effectPlan(own,resource,runtime);
 if(plan.commands.includes('RETURN_TO_DECK')&&resource.type==='play_supporter'){
  const spend=menu.find(a=>a.type==='evolve'&&own.hand.some(c=>id(c)===a.cardId&&
    c.abilities?.some(x=>x.plan?.commands?.some(k=>['DRAW','SEARCH_DECK'].includes(k)))));
  if(spend)return spend;
 }
 return resource;
}

function chooseTacticalCandidateCore(input) {
  const g=input.observation,actor=g?.turnPlayer;
  if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection)return chooseTacticalBase(input);
  if(Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))
    return input.legalActions.find(a=>a.type==='end_turn')||input.legalActions[0];
  const clock=()=>typeof performance!=='undefined'?performance.now():Date.now();
  // Allow an in-flight synchronous preview and receipt generation to finish
  // inside the standard policy's 900 ms wall-clock target.
  const started=clock(),expired=()=>clock()-started>=640;
  const runtime=standardRuntime || require('./pokeca_reference_effect_runtime');
  // Keep the canonical terminal gate before early/midgame preferences.
  const side=g.players.find(p=>p.id===actor),rival=g.players.find(p=>p.id!==actor);
  // Reserve the entire public reply safety window, board-out and deck-out.
  decisionStrategies.urgent=rival.prizes<=3||side.prizes<=2||!side.bench?.length||side.deckCount<=2;
  const gate=require('./pokeca_ai_port').publicTerminalSafety(g,actor,input.legalActions,{
    expired:()=>clock()-started>=120,onUrgent:()=>{decisionStrategies.urgent=true;}
  });
  if(gate.win)return gate.win;
  input={...input,legalActions:gate.actions};
  const expiringEntry=expiringEntryAbility(g,g.players.find(p=>p.id===actor),input.legalActions,runtime);
  if(expiringEntry)return expiringEntry;
  const evolveFirst=evolveActiveBeforeAttack(g,g.players.find(p=>p.id===actor),g.players.find(p=>p.id!==actor),input.legalActions,runtime);
  if(evolveFirst)return evolveFirst;
  input=holdCounterEvolution(protectEvolutionAcceleration(conserveSearchBench(holdPrematureSelfKO(avoidLastPokemonSelfKO(input,runtime),runtime),runtime),runtime),runtime);
  input=conserveProtectionBench(input,runtime);
  const early=openingResource(input,runtime);
  if(early)return early;
  // In a quiet hand-attachment-only position, evaluate the blocked
  // route before the broader search can exhaust the standard budget.
  // The terminal gate and expiring free actions have already run.
  if(!decisionStrategies.urgent&&input.legalActions.every(a=>['attach_energy','end_turn'].includes(a.type))&&
    retreatAccessShortage(g,side,rival,runtime,input.legalActions)>0){
    // Spending the manual attachment on a different, attack-only
    // Bench route cannot unblock any attack sooner. Keep an independent
    // Energy-gated Ability as a competing choice. The release must
    // really add a unit, not merely appear in the legal menu.
    const attach=input.legalActions.filter(a=>a.type==='attach_energy');
    if(!attach.some(a=>a.target!=='active'&&attachmentPlan(side,a,runtime)?.reason==='activate_ability')){
      const choices=attach.filter(a=>a.target==='active'&&!side.hand[a.cardIndex]?.isSpecial
        &&attachedEnergyGain(side.active,side.hand[a.cardIndex],runtime).length>0);
      if(choices.length){
        const strat=strategyFor(g,side,rival,runtime,input.priorStrategy);
        const ranked=choices.map(a=>({a,rank:preparationRank(g,side,rival,a,strat,runtime)})).sort((a,b)=>b.rank-a.rank);
        if(ranked[0].rank>0)return ranked[0].a;
      }
    }
  }
  // Resolve a genuinely free, proven development before the expensive
  // tactical search can run out its clock. The terminal gate has already
  // removed unsafe endings, and the ordinary plan is reconsidered after
  // the Ability has executed.
  const ending=input.legalActions.find(a=>a.type==='attack_turn')||input.legalActions.find(a=>a.type==='end_turn');
  const freeAcceleration=chooseFreeAccelerationBeforeClosing(input,ending,runtime,expired);
  if(freeAcceleration!==ending){decisionStrategies.freeAcceleration=freeAcceleration;return freeAcceleration;}
  let chosen=chooseTacticalBase(input,expired);
  const take=a=>{if(input.legalActions.includes(a))chosen=a;};
  try{
    if(chosen?.type==='retreat'&&publicMultiPrizeReplyWindow(g,g.turnPlayer,runtime)){
      const guarded=choosePublicNextTurnSafety(input,chosen,runtime,()=>clock()-started>=850);
      if(guarded!==chosen)return guarded;
    }
    if(expired())return chosen;
    // The early evolution window must precede midgame spending.
    const expiring=chooseExpiringEvolutionAcceleration(input,chosen,runtime,expired);
    if(expiring!==chosen&&input.legalActions.includes(expiring))return expiring;
    const beforeEvolution=chooseBeforeEvolutionDraw(input,chosen,runtime,expired);
    if(beforeEvolution!==chosen)return beforeEvolution;
    const information=chooseFreeDrawBeforeSpend(input,chosen,runtime);
    if(information!==chosen&&input.legalActions.includes(information))return information;
    take(preserveItemLockAttack(input,chosen,runtime,expired));
    take(chooseMainAttackAttachment(input,chosen,runtime,expired));
    if(!expired()&&chosen?.type==='attach_energy'){
      const first=chooseFreeDrawBeforeSpend(input,chosen,runtime);
      if(first!==chosen&&input.legalActions.includes(first))return first;
    }
    take(choosePublicMidRetreat(input,chosen,runtime,expired));
    take(chooseReconBeforeClosing(input,chosen,runtime,expired));
    const closing=chosen;
    take(choosePublicCounterBeforeAttack(input,closing,runtime,expired));
    take(choosePublicSplashCounter(input,chosen,runtime,expired));
    take(choosePublicCounterEngine(input,closing,chosen,runtime,expired));
    take(choosePublicControlRoute(input,chosen,runtime,expired));
    take(choosePublicControlExit(input,chosen,runtime,expired,true));
    take(chooseProtectionRetreat(input,chosen,runtime,expired));
    take(preserveItemLockAttack(input,chosen,runtime,expired));
    take(preservePublicSplashRoleAttachment(input,chosen,runtime,expired));
    take(avoidRedundantControlAttachment(input,chosen,runtime,expired));
    take(openingBeforeClose(input,chosen,runtime,expired));
    take(chooseCounterAllocation(input,chosen,runtime,expired));
    take(chooseDiscardAccelerationBeforeClosing(input,chosen,runtime,()=>clock()-started>=850));
    take(choosePublicNextTurnSafety(input,chosen,runtime,expired));
  }catch(_){/* retain the last canonical legal decision */}
  return chosen;
}

function chooseTacticalBase(input,expired=()=>false) {
  // Proven deterministic winning copy attacks outrank further preparation.
  try{
    const g=input.observation,runtime=require('./pokeca_reference_effect_runtime');
    if(!g.pendingReferenceChoice&&!g.pendingPrizeSelection){
      const win=input.legalActions.find(a=>a.type==='attack_turn'&&runtime.previewAIPublicCopyWin(g,g.turnPlayer,a));
      if(win)return win;
    }
  }catch(_){/* preserve existing legal policy */}
  try{const runtime=require('./pokeca_reference_effect_runtime');const route=chooseRepeatedEnergyLookahead(input,runtime);if(route)return route;}catch(_){/* retain existing policy */}
  try{input=filterRepeatedEnergyMoves(input,require('./pokeca_reference_effect_runtime'));}catch(_){/* fail open to canonical legal choices */}
  const normal=chooseStrategicCandidate(input,true,expired);
  if(expired())return normal;
  if(input.observation?.pendingReferenceChoice){
    try{return choosePublicCopyCandidate(input,normal,require('./pokeca_reference_effect_runtime'));}catch(_){return normal;}
  }
  try{
    const runtime=standardRuntime || require('./pokeca_reference_effect_runtime');
    // Choose among genuinely useful routing candidates instead of the first
    // legal attachment target. Preserve non-routing decisions for tree search.
    if(repeatedEnergyMoveGain(input.observation.players.find(p=>p.id===input.observation.turnPlayer),normal,runtime)>0){
      const own=input.observation.players.find(p=>p.id===input.observation.turnPlayer);
      const routes=input.legalActions.map(a=>({a,gain:repeatedEnergyMoveGain(own,a,runtime)}))
        .filter(x=>x.gain>0.001).sort((a,b)=>b.gain-a.gain);
      if(routes.length)return routes[0].a;
    }
    if(expired())return normal;
    const ordered=chooseSelfAttachDrawOrder(input,normal,runtime);
    if(ordered!==normal)return ordered;
    if(expired())return normal;
    const retreat=chooseRetreatExchange(input,normal,runtime);
    if(retreat!==normal)return retreat;
    if(expired())return normal;
    const payment=chooseFieldEnergyAttack(input,normal,runtime);
    if(payment!==normal)return payment;
    if(expired())return normal;
    const recovered=chooseEnergyMoveRetreat(input,normal,runtime);
    if(recovered!==normal)return recovered;
    if(expired())return normal;
    const early=chooseEarlyPreparationCandidate(input,normal,runtime);
    if(early!==normal)return early;
    if(expired())return normal;
    const development=chooseDevelopmentRoute(input,normal,runtime);
    return development!==normal?development:chooseTreeCandidate(input,normal,runtime,{expired,evaluate:weightedEvaluator(input.observation,runtime),standardWeighted:true});
  }catch{return normal;}
}


// Preserve the attachment or trainer until a no-cost hand improvement has
// resolved. Only effects with a known net gain and no payment qualify.
// MID-MXNXT-002: take a beneficial, deterministic public counter transfer
// before a nonwinning attack, only if the selected attack remains payable.
// A deterministic selected splash attack is not scalar-exact. Preserve its
// full canonical outcome instead of treating an unknown scalar as zero.
function choosePublicSplashCounter(input,normal,runtime,expired){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(expired()||normal?.type!=='attack_turn'||normal.referenceTrainerCoinStart||
    !legalActions.includes(normal)||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active||!own.active.damage)return normal;
 const plan=runtime.record(own.active)?.attacks?.[normal.attackIndex]?.plan;
 if(normal.toolAttackId||normal.evolutionAttackId||plan?.mechanic!=='ATTACK_SPLASH_DAMAGE'||plan.commands?.join(',')!=='DAMAGE')return normal;
 const base=runtime.previewAITerminal(g,actor,normal,{includeReply:true});
 if(expired()||!base||base.outcome||!base.reply)return normal;
 // Only non-KO transfer from the active, with a surviving enemy target.
 // Compare the same attack selections and the full public reply.
 const candidates=legalActions.filter(a=>{
  const s=a.selections,p=effectPlan(own,a,runtime);
  return a.type==='use_ability'&&!a.referenceTrainerCoinStart&&p?.mechanic==='ADRENA_BRAIN'&&!p.ownRocket&&
   p.commands?.join(',')==='MOVE_DAMAGE_COUNTERS'&&s?.source?.length===1&&s.source[0]===id(own.active)&&
   s.target?.length===1&&Number.isInteger(s.count)&&s.count>=1&&s.count<=3&&own.active.damage>=s.count*10&&
   field(enemy).some(c=>id(c)===s.target[0]&&hp(c)>s.count*10);
 }).sort((a,b)=>b.selections.count-a.selections.count).slice(0,12);
 for(const a of candidates){
  if(expired())return normal;
  const next=runtime.previewAITransition(g,actor,a,{tactical:true});
  if(!next||expired())continue;
  const p=next.players.find(s=>s.id===actor),o=next.players.find(s=>s.id!==actor),n=a.selections.count*10;
  if(p.prizes!==own.prizes||o.prizes!==enemy.prizes||id(p.active)!==id(own.active)||id(o.active)!==id(enemy.active)||
    field(p).length!==field(own).length||field(o).length!==field(enemy).length||
    field(own).some(c=>field(p).find(x=>id(x)===id(c))?.damage!==c.damage-(c===own.active?n:0))||
    field(enemy).some(c=>field(o).find(x=>id(x)===id(c))?.damage!==c.damage+(id(c)===a.selections.target[0]?n:0)))continue;
  const pre=runtime.preflight(next,actor,normal);
  if(!pre?.handled||pre.errors.length)continue;
  const hit=runtime.previewAITerminal(next,actor,normal,{includeReply:true});
  if(expired()||!hit||hit.outcome||!hit.reply||hit.taken!==base.taken||hit.knockouts!==base.knockouts)continue;
  const beforeOwn=base.reply.players.find(s=>s.id===actor),afterOwn=hit.reply.players.find(s=>s.id===actor);
  const beforeEnemy=base.reply.players.find(s=>s.id!==actor),afterEnemy=hit.reply.players.find(s=>s.id!==actor);
  if(beforeOwn.prizes!==afterOwn.prizes||beforeEnemy.prizes!==afterEnemy.prizes||
    id(beforeOwn.active)!==id(afterOwn.active)||id(beforeEnemy.active)!==id(afterEnemy.active)||
    field(beforeOwn).length!==field(afterOwn).length||field(beforeEnemy).length!==field(afterEnemy).length||
    field(beforeOwn).some(c=>{const d=field(afterOwn).find(x=>id(x)===id(c));return !d||d.damage>c.damage;})||
    field(beforeEnemy).some(c=>{const d=field(afterEnemy).find(x=>id(x)===id(c));return !d||d.damage<c.damage;}))continue;
  if(runtime.previewAIReplyThreat(hit.reply,enemy.id,{expired})==='no_direct_win_found'&&!expired())return a;
 }
 return normal;
}

function choosePublicCounterBeforeAttack(input,normal,runtime,expired){
  const {observation:g,legalActions}=input,actor=g?.turnPlayer;
  if(expired()||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
     normal?.type!=='attack_turn'||!legalActions.includes(normal)||Object.hasOwn(g,'referenceRngState')||
     g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active)return normal;
  const opts={evaluateKnockout:true,publicEnergyMove:true};
  const attacks=legalActions.filter(a=>a.type==='attack_turn');
  if(attacks.length>8)return normal;
  for(const a of attacks){
    if(expired())return normal;
    const hit=runtime.previewAIAttack(g,actor,a,opts);
    if(!hit.exact||hit.win||!Number.isFinite(hit.damage))return normal;
  }
  const hit=runtime.previewAIAttack(g,actor,normal,opts);
  const ko=hit.damage>=hp(enemy.active);
  const ranked=[];
  for(const a of legalActions){
    if(expired())return normal;
    if(a.type!=='use_ability'||a.referenceTrainerCoinStart)continue;
    const plan=effectPlan(own,a,runtime);
    if(plan?.mechanic!=='ADRENA_BRAIN'||plan.ownRocket||plan.commands?.join(',')!=='MOVE_DAMAGE_COUNTERS')continue;
    const s=a.selections,from=field(own).find(c=>id(c)===s?.source?.[0]),to=field(enemy).find(c=>id(c)===s?.target?.[0]),n=s?.count;
    if(!from||!to||s.source.length!==1||s.target.length!==1||!Number.isInteger(n)||n<1||n>3||
       from.damage<n*10)continue;
    const lethal=hp(to)<=n*10;
    const heal=n*10*(from===own.active?1.4:0.8);
    const pressure=n*10*(to===enemy.active?(ko?0:1):0.75);
    const newKO=to===enemy.active&&!ko&&hit.damage+n*10>=hp(to);
    ranked.push({a,from,to,n,lethal,score:heal+pressure+(newKO?70+30*prizes(to):0)+(lethal?100+30*prizes(to):0)});
  }
  ranked.sort((a,b)=>b.score-a.score);
  for(const {a,from,to,n,lethal} of ranked.slice(0,12)){
    if(expired())return normal;
    if(lethal){
      const result=runtime.previewAITerminal(g,actor,a,{followup:normal});
      if(expired())return normal;
      if(result?.outcome==='win')return a;
      if(to!==enemy.active&&!result?.outcome&&result?.knockouts===1&&result.taken>0&&
         result.follow?.damage>=hit.damage&&(!ko||result.follow.damage>=hp(enemy.active)&&result.follow.prizes>=Math.min(hit.prizes??0,own.prizes-result.taken)))return a;
      continue;
    }
    const next=runtime.previewAITransition(g,actor,a,{tactical:true});
    if(!next||expired())continue;
    const p=next.players.find(side=>side.id===actor),o=next.players.find(side=>side.id!==actor);
    if(!p?.active||!o?.active||id(p.active)!==id(own.active)||id(o.active)!==id(enemy.active)||
       p.prizes!==own.prizes||o.prizes!==enemy.prizes||field(p).length!==field(own).length||field(o).length!==field(enemy).length)continue;
    if(field(own).some(c=>{const d=field(p).find(x=>id(x)===id(c));return !d||d.damage!==c.damage-(c===from?n*10:0);})||
       field(enemy).some(c=>{const d=field(o).find(x=>id(x)===id(c));return !d||d.damage!==c.damage+(c===to?n*10:0);}))continue;
    const check=runtime.preflight(next,actor,normal);
    if(!check.handled||check.errors.length)continue;
    const after=runtime.previewAIAttack(next,actor,normal,opts);
    if(!expired()&&after.exact&&Number.isFinite(after.damage)&&after.damage>=hit.damage&&
       (!ko||after.damage>=hp(o.active))&&(!ko||(after.prizes??0)>=(hit.prizes??0)))return a;
  }
  return normal;
}
function chooseBeforeEvolutionDraw(input,normal,runtime,expired){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(expired()||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    normal?.type!=='evolve'||!legalActions.includes(normal)||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active||own.prizes<=2||enemy.prizes<=2||own.hand.length>8||own.deckCount<5)return normal;
 const after=runtime.previewAITransition(g,actor,normal,{tactical:true});
 if(!after||expired())return normal;
 for(const a of runtime.previewAIOptions(after,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves){
  if(expired())return normal;
  const hit=runtime.previewAIAttack(after,actor,a,{evaluateKnockout:true,publicEnergyMove:true});
  if(!hit.exact||hit.win)return normal;
 }
 return legalActions.find(a=>{
  if(a.type!=='use_ability'||a.sourceInstanceId!==normal.targetInstanceId||a.referenceTrainerCoinStart||Object.keys(a.selections||{}).length)return false;
  const p=effectPlan(own,a,runtime);
  return p?.mechanic==='RECON'&&p.commands?.join(',')==='SEARCH_DECK,ADD_TO_HAND,RETURN_TO_DECK'||
   p?.commands?.join(',')==='DRAW'&&((p.mechanic==='DASH'&&own.hand.length<=7)||(p.mechanic==='ABILITY_DRAW_CARDS'&&p.amount<=Math.min(own.deckCount-3,9-own.hand.length)&&p.amount>0));
 })||normal;
}
function chooseFreeDrawBeforeSpend(input,normal,runtime){
  const {observation:g,legalActions}=input,actor=g?.turnPlayer;
  if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    !['attach_energy','play_item','play_supporter','end_turn'].includes(normal?.type)||
    !legalActions.includes(normal)||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active||own.prizes<=1||enemy.prizes<=1)return normal;
  const hand=own.hand.length,deck=own.deckCount;
  const attachment=normal.type==='attach_energy';
  if(hand>(attachment?8:5)||!Number.isInteger(deck)||deck<5)return normal;
  const attacks=legalActions.filter(a=>a.type==='attack_turn');
  const reconBeforeEarlyAttachment=attachment&&attacks.length>0;
  if(attacks.length&&!reconBeforeEarlyAttachment)return normal;
  if(reconBeforeEarlyAttachment&&attacks.some(a=>{
    const hit=runtime.previewAIAttack(g,actor,a,{evaluateKnockout:true});
    return !hit.exact||hit.win||hit.damage>=hp(enemy.active);
  }))return normal;
  // Don't displace a proven winning deterministic trainer continuation.
  if(normal.type!=='end_turn'){
    const after=runtime.previewAITransition(g,actor,normal,{tactical:true});
    if(after){
      for(const move of runtime.previewAIOptions(after,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves){
        const hit=runtime.previewAIAttack(after,actor,move,{evaluateKnockout:true,publicEnergyMove:true});
        if(hit.exact&&(hit.win||hit.damage>=hp(enemy.active)))return normal;
      }
    }
  }
  let choice=normal,best=0;
  for(const a of legalActions){
    if(a.type!=='use_ability'||a.referenceTrainerCoinStart||Object.keys(a.selections||{}).length)continue;
    const plan=effectPlan(own,a,runtime);
    const commands=plan?.commands;
    const draw=commands?.length===1&&commands[0]==='DRAW';
    const selectTop=attachment&&plan?.mechanic==='RECON'&&
      commands?.join(',')==='SEARCH_DECK,ADD_TO_HAND,RETURN_TO_DECK';
    if(reconBeforeEarlyAttachment&&!selectTop)continue;
    const amount=selectTop?1:!draw?0:plan.mechanic==='DASH'?2:plan.mechanic==='ABILITY_DRAW_CARDS'?plan.amount:
      plan.mechanic==='HAND_LIMIT_DRAW_ABILITY'?plan.limit-hand:0;
    if(!Number.isInteger(amount)||amount<1||deck-amount<3||hand+amount>(attachment?9:8))continue;
    if(amount>best){best=amount;choice=a;}
  }
  return choice;
}

// Preserve a legal alternative when a voluntary self-knockout would remove
// the final surviving Pokémon. Mandatory choices stay with the engine.
function avoidLastPokemonSelfKO(input,runtime){
  const {observation:g,legalActions}=input;
  if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    !legalActions.some(a=>a.type==='end_turn'))return input;
  const own=g.players.find(p=>p.id===g.turnPlayer);
  const alive=own?field(own).filter(c=>hp(c)>0):[];
  if(alive.length!==1)return input;
  const holder=alive[0];
  const filtered=legalActions.filter(a=>a.type!=='use_ability'||a.sourceInstanceId!==id(holder)||
    runtime.record?.(holder)?.abilities?.find(e=>e.effectId===a.abilityId)?.plan?.selfKnockout!==true);
  return filtered.length===legalActions.length?input:{...input,legalActions:filtered};
}


// Hold premature voluntary self-knockouts out of the policy menu entirely;
// the human legal menu is unchanged. A safe alternative must remain.
function holdPrematureSelfKO(input, runtime) {
  const { observation: g, legalActions } = input;
  if (!g?.referenceEffectValidation || g.pendingReferenceChoice || g.pendingPrizeSelection ||
    !legalActions.some(a => a.type === 'end_turn' || a.type === 'attack_turn')) return input;
  const own = g.players.find(p => p.id === g.turnPlayer);
  const opponent = g.players.find(p => p.id !== g.turnPlayer);
  if (!own?.active || !opponent?.active) return input;
  const filtered = legalActions.filter(a => {
    const assessment = selfKnockoutAssessment(g, own, opponent, a, runtime);
    return !assessment || assessment.justified;
  });
  return filtered.length === legalActions.length || !filtered.length
    ? input : { ...input, legalActions: filtered };
}

// With little time left before deck-out, conserve a bench slot and the next
// draw when a search-only entry has no visible development role.
// EARLY-MXQ98: printed public threats, not hidden future draws.
function supportDeploymentNeeded(g,own,enemy,card,runtime){
 const abilities=c=>runtime.record(c)?.abilities||[];
 const protect=c=>c&&abilities(c).some(a=>a.plan?.mechanic==='BENCH_NON_RULE_PROTECTION');
 const brain=c=>abilities(c).some(a=>a.plan?.mechanic==='ADRENA_BRAIN'&&!a.plan.ownRocket);
 if(!protect(card)||!own.bench.some(c=>hp(c)>0))return true;
 if(field(own).some(protect))return false;
 const targets=own.bench.filter(c=>hp(c)>0&&!runtime.record(c)?.facts?.rulePokemon&&!runtime.record(c)?.facts?.teraBenchProtection);
 if(!targets.length)return false;
 const ready=field(own).filter(c=>brain(c)&&runtime.energyUnits(c).some(u=>u.includes('悪'))&&hp(c)>0).length;
 // Checkup and counter transfer can consume remaining HP before we can heal.
 // They are risk only, never directly prevented by the bench shield.
 const checkup= [...field(own),...field(enemy)].reduce((n,c)=>n+abilities(c).filter(a=>a.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'&&a.plan.target==='bothWithAbility').reduce((m,a)=>m+10*(a.plan.amount||0),0),0);
 const rivalTransfer=Math.min(field(enemy).filter(c=>brain(c)&&runtime.energyUnits(c).some(u=>u.includes('悪'))&&hp(c)>0).length*30,field(enemy).reduce((n,c)=>n+(c.damage||0)+(abilities(c).length?checkup:0),0));
 // A shield which can itself be removed before the opposing attack is
 // not reliable protection. Keep the last-reserve exception above.
 if(hp(card)<=checkup+rivalTransfer)return false;
 const near=(cost,units)=>{
  if(!Array.isArray(cost)||cost.length>5)return true;
  const typed=cost.filter(t=>!colorless(t)),assigned=Array(units.length).fill(-1);
  const match=(i,seen)=>units.some((u,j)=>{
   if(seen.has(j)||!u.includes(typed[i]))return false;
   seen.add(j);
   if(assigned[j]>=0&&!match(assigned[j],seen))return false;
   assigned[j]=i;return true;
  });
  let matched=0;
  for(let i=0;i<typed.length;i++)if(match(i,new Set()))matched++;
  return typed.length-matched+Math.max(0,cost.length-typed.length-(units.length-matched))<=1;
 };
 for(const foe of field(enemy)){
  if(hp(foe)<=0)continue;
  const units=runtime.energyUnits(foe);
  for(const a of runtime.record(foe)?.attacks||[]){
   const p=a.plan;
   if(!p||!near(a.cost,units)&&!p.costOverride)continue;
   let damage=0;
   if(p.mechanic==='ATTACK_SPLASH_DAMAGE')damage=p.benchDamage;
   else if(p.mechanic==='ACTIVE_AND_BENCH_DAMAGE')damage=boardDamageEstimate(enemy,own,foe,a,runtime).damage;
   else if(p.mechanic==='ATTACK_SPLASH_OWN_BENCH')continue;
   else if(['ATTACK_COIN_PER_TARGET','ATTACK_OPTIONAL_TYPED_BENCH_SPREAD','ATTACK_RETURN_ENERGY_SPREAD'].includes(p.mechanic))damage=p.amount;
   else if(p.mechanic==='ATTACK_NAMED_STADIUM_SPREAD')damage=p.amount; // a future stadium is possible, not certain
   else if(p.mechanic==='ATTACK_SELECTED_ENERGY_DAMAGE')damage=p.amount??(units.filter(u=>!p.type||u.includes(p.type)).length+1)*p.unit;
   else if(p.mechanic==='ATTACK_REPEAT_TARGET_DAMAGE')damage=p.unit*(p.count??p.amount??Infinity);
   else if(p.mechanic==='ATTACK_ZONE_DISCARD_DAMAGE'&&p.mode==='optionalEnergyTarget')damage=Infinity; // unknown hand; do not assert exact damage
   // BENCH_COUNT_DAMAGE hits the active Pokemon, so it earns no shield credit.
   if(!(damage>0))continue;
   const wide=['ATTACK_COIN_PER_TARGET','ATTACK_NAMED_STADIUM_SPREAD','ATTACK_OPTIONAL_TYPED_BENCH_SPREAD'].includes(p.mechanic);
   if(damage>=40||targets.some(c=>{const unavoidable=(abilities(c).length?checkup:0)+rivalTransfer;return hp(c)>unavoidable&&hp(c)<=damage+unavoidable;})||ready===0||wide&&damage*targets.length>30*ready)return true;
  }
 }
 return false;
}
function conserveProtectionBench(input,runtime){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||
    !legalActions.some(a=>a.type==='end_turn')||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return input;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active)return input;
 const filtered=legalActions.filter(a=>a.type!=='bench_basic'||supportDeploymentNeeded(g,own,enemy,own.hand.find(c=>id(c)===a.cardId),runtime));
 return filtered.length===legalActions.length?input:{...input,legalActions:filtered};
}
// Preparation credit for the first two distinct counter-transfer roles.
function counterDevelopment(own,target,runtime){
 if(!target||!runtime.record?.(target)?.abilities?.some(a=>a.plan?.mechanic==='ADRENA_BRAIN'&&!a.plan.ownRocket))return false;
 const profile=own.strategyDeckProfile;
 const brain=c=>runtime.record(c)?.abilities?.some(a=>a.plan?.mechanic==='ADRENA_BRAIN'&&!a.plan.ownRocket);
 const checkup=field(own).some(c=>runtime.record(c)?.abilities?.some(a=>a.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'));
 const synergy=checkup||profile?.openingRoles?.checkup>0||profile?.openingRoles?.control>0;
 const supply=profile?.energy?.['悪']||own.hand.filter(c=>c.kind==='energy'&&c.energyType==='悪'&&!c.isSpecial).length;
 return synergy&&supply>=2&&field(own).filter(c=>brain(c)&&runtime.energyUnits(c).some(u=>u.includes('悪'))&&hp(c)>0).length<2;
}

function conserveSearchBench(input,runtime){
  const {observation:g,legalActions}=input;
  if(!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||
    !legalActions.some(a=>a.type==='end_turn'))return input;
  const own=g.players.find(p=>p.id===g.turnPlayer);
  if(!own||own.deckCount>2||!own.hand.length||own.bench.filter(c=>hp(c)>0).length<2)return input;
  const filtered=legalActions.filter(a=>{
    if(a.type!=='bench_basic')return true;
    const card=own.hand.find(c=>id(c)===a.cardId);
    if(!card||card.attacks?.some(move=>move.cost?.length===0)||
      own.hand.some(c=>c.evolvesFrom===(card.species||card.name)))return true;
    const abilities=runtime.record(card)?.abilities||[];
    return !abilities.length||!abilities.every(({plan})=>plan?.commands?.includes('SEARCH_DECK')&&
      plan.commands.includes('ADD_TO_HAND')&&plan.commands.every(c=>
        ['SEARCH_DECK','REVEAL','ADD_TO_HAND','SHUFFLE_DECK','RETURN_TO_DECK'].includes(c)));
  });
  return filtered.length===legalActions.length?input:{...input,legalActions:filtered};
}

// Marginal role readiness, shared with the existing typed-attack attachment
// comparison. Require visible counter accumulation and counter-transfer roles
// before giving the lock attacker or counter holder a development premium.
// Forecast only canonical public pass/direct attack paths, not an opponent's hidden hand.
function futureCounterReadyAfterPublicReply(reply,actor,holderId,runtime,expired){
  if(expired()||!reply?.referenceEffectValidation||reply.pendingReferenceChoice||reply.pendingPrizeSelection||
     reply.turnPlayer===actor||Object.hasOwn(reply,'referenceRngState')||
     reply.players.some(p=>p.deck?.length||p.prizeCards?.length||p.hand?.length||p.strategyDeckProfile))return false;
  const foe=reply.players.find(p=>p.id===reply.turnPlayer);
  const own=reply.players.find(p=>p.id===actor);
  if(!foe?.active||!own?.active)return false;
  const options=runtime.pokemonActions(reply,foe.id,foe.active.id||foe.active.cardId).filter(o=>o.kind==='attack');
  if(options.length>6)return false;
  const moves=[{type:'end_turn'}];
  for(const o of options){
    if(expired())return false;
    const check=runtime.preflight(reply,foe.id,o.action);
    if(!check?.handled)return false;
    // Canonical preflight checks attack payment before target selection.
    // An unaffordable attack is not a public reply even if it has requests.
    if(check.errors.length===1&&check.errors[0]==='INSUFFICIENT_VERIFIED_ENERGY')continue;
    if(o.requests?.length||o.action?.referenceTrainerCoinStart||
       o.referenceEffect?.plan?.mechanic?.includes('COIN'))return false;
    if(!check.errors.length)moves.push(o.action);
  }
  for(const action of moves){
    if(expired())return false;
    const result=runtime.previewAITerminal(reply,foe.id,action,{includeReply:true});
    if(expired()||!result?.reply||result.outcome||result.reply.turnPlayer!==actor||
       !runtime.publicCounterTransferReady(result.reply,actor,holderId))return false;
  }
  return !expired();
}

function roleAttachmentGain(g,own,enemy,a,target,energy,runtime,expired){
 if(!energy||energy.kind!=='energy'||energy.isSpecial||energy.special||energy.cardType==='SPECIAL_ENERGY'||expired())return 0;
 const abilities=c=>runtime.record(c)?.abilities||[];
 const board=field(own);
 const engine=board.some(c=>abilities(c).some(x=>x.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'&&x.plan.target==='bothWithAbility'));
 const transfer=board.some(c=>abilities(c).some(x=>x.plan?.mechanic==='ADRENA_BRAIN'&&!x.plan.ownRocket));
 const before=runtime.energyUnits(target);
 const after=runtime.energyUnits({...target,energyCards:[...(target.energyCards||[]),energy]});
 // Verified prospects are priced first: a counter transfer that
 // becomes usable right after this attachment, or after the
 // turn-end checkup and the public reply, keeps its full price
 // regardless of any stockpiling value the same attachment has.
 // (The stockpile branch used to return before these were ever
 // evaluated, so a prospect and a prospect-less stock were priced
 // identically.)
 if(engine&&transfer){
 if(target===own.active&&hp(target)<=30&&abilities(target).some(x=>x.plan?.mechanic==='BENCH_NON_RULE_PROTECTION')){
   const next=runtime.previewAITransition(g,own.id,a,{tactical:true});
   if(next&&!expired()){
     // Only prioritize an attachment for retreat if a visible attack is
     // already payable and lethal. Check whether the replacement survives.
     const reply=futureTurn(g,enemy.id,1);
     const hits=runtime.previewAIOptions(reply,enemy.id,{attacks:8,preparations:0,publicEnergyMove:true}).moves
       .map(m=>runtime.previewAIAttack(reply,enemy.id,m,{evaluateKnockout:true,publicEnergyMove:true}));
     const threat=hits.length&&hits.every(h=>h.exact&&Number.isFinite(h.damage))&&Math.max(...hits.map(h=>h.damage))>=hp(target);
     if(threat&&!expired()){
       const moves=runtime.previewAIOptions(next,own.id,{preparations:12,attacks:0,includeEffects:true,tactical:true}).next;
       const max=Math.max(...hits.map(h=>h.damage));
       if(moves.some(m=>m.type==='retreat'&&own.bench.some(c=>id(c)===m.benchInstanceId&&hp(c)>max&&prizes(c)<=prizes(target))))return 140;
     }
   }
 }
 if(energy.energyType==='悪'&&!before.some(u=>u.includes('悪'))&&after.some(u=>u.includes('悪'))&&
    abilities(target).some(x=>x.plan?.mechanic==='ADRENA_BRAIN'&&!x.plan.ownRocket)){
   const next=runtime.previewAITransition(g,own.id,a,{tactical:true});
   if(next&&!expired()&&runtime.publicCounterTransferReady(next,own.id,id(target))&&!runtime.publicCounterTransferReady(g,own.id,id(target)))return 100;
   // Forecast actual canonical checkup instead of awarding a blanket bonus
   // for any card that prints a counter-transfer ability. Suppression and
   // unavailable post-checkup positions remain unproven.
   if(next&&!expired()&&!board.some(c=>abilities(c).some(x=>x.plan?.mechanic==='ADRENA_BRAIN'&&!x.plan.ownRocket)&&runtime.energyUnits(c).some(u=>u.includes('悪')))){
     const end=runtime.previewAITerminal(next,own.id,{type:'end_turn'},{includeReply:true});
     if(end?.reply&&!end.outcome&&futureCounterReadyAfterPublicReply(end.reply,own.id,id(target),runtime,expired))return 90;
   }
 }
 // A one-energy retreat lock is valuable when the public opposing active
 // has no attached energy. Do not award the bonus for redundant attachments.
 if(before.length===0&&after.length===1&&runtime.energyUnits(enemy.active).length===0&&
    runtime.record(target)?.attacks?.some(m=>m.plan?.mechanic==='RETREAT_LOCK_ATTACK'&&m.cost?.length===1&&after[0].includes(m.cost[0])))return 65;
 }
 // Stockpiling fuel for a counter-transfer holder, priced by
 // whether the fuel can ever be spent rather than by an open stock
 // slot: it keeps only a banking-level price, and only when
 // counters to move already exist on our field or a checkup holder
 // will create them by next turn. A second holder earns nothing
 // while the first fueled holder has never reached a usable state:
 // the stock is counted by usability, not by open slots.
 if(energy.energyType==='悪'&&target!==own.active&&counterDevelopment(own,target,runtime)&&!before.some(u=>u.includes('悪'))&&after.some(u=>u.includes('悪'))&&hp(target)>30&&!earlyCounterExposure(g,own,enemy,target,runtime,expired)){
   const fueled=board.filter(c=>c!==target&&abilities(c).some(x=>x.plan?.mechanic==='ADRENA_BRAIN'&&!x.plan.ownRocket)&&runtime.energyUnits(c).some(u=>u.includes('悪')));
   if(fueled.some(c=>typeof runtime.publicCounterTransferReady!=='function'||!runtime.publicCounterTransferReady(g,own.id,id(c))))return 0;
   const source=board.some(c=>(c.damage||0)>0)||[...board,...field(enemy)].some(c=>abilities(c).some(x=>x.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'&&x.plan.target==='bothWithAbility'));
   if(!source)return 0;
   return 15;
 }
 return 0;
}

// Only consider a retreat for the protection role when a public, payable
// opposing attack can KO it after checkup, and a verified alternative
// survives the same public direct attack options. Do not infer a hidden
// energy attachment, or claim that this rules out gust/other replies.
function protectionRetreatRisk(state,actor,runtime,expired){
 if(expired())return null;
 const end=runtime.previewAITerminal(state,actor,{type:'end_turn'},{includeReply:true});
 if(expired()||end?.outcome||!end?.reply)return null;
 const reply=end.reply,own=reply.players.find(s=>s.id===actor),foe=reply.players.find(s=>s.id!==actor);
 if(!own?.active||!foe?.active)return null;
 const moves=runtime.previewAIOptions(reply,foe.id,{attacks:8,preparations:0,publicEnergyMove:true}).moves;
 let lethal=false;
 for(const m of moves){
   if(expired())return null;
   const hit=runtime.previewAIAttack(reply,foe.id,m,{evaluateKnockout:true,publicEnergyMove:true});
   if(!hit.exact||!Number.isFinite(hit.damage))return null;
   if(hit.damage>=hp(own.active))lethal=true;
 }
 return {lethal,remaining:hp(own.active),prizes:prizes(own.active)};
}
function chooseProtectionRetreat(input,normal,runtime,expired){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(expired()||normal?.type!=='end_turn'||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),foe=g.players.find(p=>p.id!==actor);
 if(!own?.active||!foe?.active||own.prizes<=2||foe.prizes<=2||!runtime.record(own.active)?.abilities?.some(x=>x.plan?.mechanic==='BENCH_NON_RULE_PROTECTION'))return normal;
 if(legalActions.some(a=>a.type==='attack_turn')||!legalActions.some(a=>a.type==='retreat'))return normal;
 const base=protectionRetreatRisk(g,actor,runtime,expired);
 if(!base?.lethal)return normal;
 let best=null;
 for(const a of legalActions.filter(a=>a.type==='retreat').slice(0,10)){
   if(expired())return normal;
   const next=runtime.previewAITransition(g,actor,a,{tactical:true});
   if(!next)continue;
   const risk=protectionRetreatRisk(next,actor,runtime,expired);
   if(!risk||risk.lethal||risk.prizes>base.prizes)continue;
   if(!best||risk.remaining>best.remaining)best={a,remaining:risk.remaining};
 }
 return expired()?normal:best?.a||normal;
}
// Public single-ability exposure of an early reserve. No unknown evolution,
// attachment, or opponent hand identity is credited. This is a soft planning
// penalty, never a proof of defeat or a reason to bypass the terminal gate.
function earlyCounterExposure(g,own,enemy,target,runtime,expired){
 if(target===own.active||hp(target)<=0||hp(target)>130||expired())return false;
 const reply=futureTurn(g,enemy.id,1);
 for(const holder of field(enemy)){
  for(const effect of runtime.record(holder)?.abilities||[]){
   if(expired())return false;
   const p=effect.plan;
   if(p?.mechanic==='MASS_PLACE_COUNTERS'&&p.selfKnockout===true&&p.target==='choice'&&!p.predicate&&!p.discardSourceEnergy&&p.amount*10>=hp(target)){
    const a={type:'use_ability',sourceInstanceId:id(holder),abilityId:effect.effectId,selections:{target:[id(target)]}};
    const checked=runtime.preflight(reply,enemy.id,a);
    if(checked.handled&&!checked.errors.length)return true;
   }
   if(p?.mechanic==='ADRENA_BRAIN'&&!p.ownRocket&&hp(target)<=30){
    for(const source of field(enemy)){
     const count=Math.min(3,Math.floor((source.damage||0)/10));
     if(count*10<hp(target)||expired())continue;
     const a={type:'use_ability',sourceInstanceId:id(holder),abilityId:effect.effectId,selections:{source:[id(source)],target:[id(target)],count}};
     const checked=runtime.preflight(reply,enemy.id,a);
     if(checked.handled&&!checked.errors.length)return true;
    }
   }
  }
 }
 return false;
}
function chooseMainAttackAttachment(input,normal,runtime,expired){
  const g=input.observation,actor=g?.turnPlayer;
  if(!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||
     !['attach_energy','attach_tool','attack_turn','end_turn'].includes(normal?.type)||
     !input.legalActions.includes(normal)||Object.hasOwn(g,'referenceRngState')||
     g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active||own.prizes<=2||enemy.prizes<=2||expired())return normal;
  if(!input.legalActions.some(a=>a.type==='attach_energy'||a.type==='attach_tool'))return normal;
  const strat=strategyFor(g,own,enemy,runtime,input.priorStrategy);
  const line=strat.line,plan=strat.plan;
  const name=c=>c.species||c.name;
  const visible=field(own).concat(own.hand.filter(c=>c.kind==='pokemon'));
  const descriptor=c=>({name:name(c),from:c.evolvesFrom||null,stage:c.stage??(c.basic?0:1),
    tera:runtime.record(c)?.facts?.teraBenchProtection===true,
    attacks:(c.attacks||[]).filter(a=>Array.isArray(a.cost)&&a.cost.length<=5&&printedDamageEstimate(a).damage>=120&&!a.plan?.costOverride).map(a=>({cost:a.cost,damage:printedDamageEstimate(a).damage}))});
  const routes=(own.strategyDeckProfile?.prebattle?[]:visible.map(descriptor)).concat(own.strategyDeckProfile?.attackRoutes||[]);
  const jam=runtime.record(g.stadium)?.mainPlan?.mechanic==='JAMMING';
  const discount=tools=>jam?0:(tools||[]).reduce((n,t)=>{const p=runtime.record(t)?.mainPlan;return n+(p?.mechanic==='TOOL_TERA_ANY_COST_DISCOUNT'?p.amount:0)},0);
  function missing(cost,units){
    const typed=cost.filter(t=>!colorless(t));let best=cost.length,maxMatched=0;
    function visit(i,pool,matched){
      if(i===typed.length){best=Math.min(best,typed.length-matched+Math.max(0,cost.length-typed.length-pool.length));maxMatched=Math.max(maxMatched,matched);return}
      visit(i+1,pool,matched);
      pool.forEach((unit,j)=>{if(unit.includes(typed[i]))visit(i+1,pool.filter((_,k)=>j!==k),matched+1)});
    }
    visit(0,units,0);return {total:best,typed:typed.length-maxMatched};
  }
  function distance(target,r){
    if(r.name===name(target))return 0;
    if(r.from===name(target)&&r.stage>(target.stage??0))return 1;
    if(r.stage===2&&(target.stage??0)===0&&routes.some(m=>m.stage===1&&m.name===r.from&&m.from===name(target)))return 2;
    return Infinity;
  }
  const accessTurns=retreatAccessShortage(g,own,enemy,runtime,input.legalActions);
  function score(a){
    const energy=a.type==='attach_energy'?own.hand[a.cardIndex]:null;
    const tool=a.type==='attach_tool'?own.hand.find(c=>id(c)===a.cardId):null;
    const target=tool?field(own).find(c=>id(c)===a.targetInstanceId):a.target==='active'?own.active:own.bench[a.target];
    if(!target||energy&&(!energy.energyType||energy.isSpecial||energy.special||energy.cardType==='SPECIAL_ENERGY')||
       !energy&&!tool||tool&&runtime.record(tool)?.mainPlan?.mechanic!=='TOOL_TERA_ANY_COST_DISCOUNT')return 0;
    // A self-knockout role is spent for its Ability, so Energy parked on
    // it for a hypothetical evolution is lost with it. Only a known
    // evolution in hand (or paying its retreat) justifies the attachment.
    const selfKnockout=runtime.record(target)?.abilities?.some(x=>x.plan?.selfKnockout===true);
    if(selfKnockout&&!own.hand.some(c=>c.kind==='pokemon'&&c.evolvesFrom===(target.species||target.name))
       &&Math.max(0,...(target.attacks||[]).map(x=>boardDamageEstimate(own,enemy,target,x,runtime).damage||0))<80){
      const retreatPayable=energy&&target===own.active&&retreatCostOf(target,runtime)>runtime.energyUnits(target).length
        &&runtime.energyUnits(target).length+1>=retreatCostOf(target,runtime)
        &&own.bench.some(c=>(c.attacks||[]).some(a=>Array.isArray(a.cost)
          &&attackMissing(a.cost,resolvedUnits(c,runtime))===0
          &&((boardDamageEstimate(own,enemy,c,a,runtime).damage||0)>=80||DISRUPTION_BASE[a.plan?.mechanic])));
      if(!retreatPayable)return 0;
    }
    let best=0,before,after;
    for(const r of routes){
      if(expired())return 0;
      const steps=distance(target,r);if(!Number.isFinite(steps))continue;
      if(steps&&(target.energyCards||[]).some(e=>e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'))continue;
      before??=runtime.energyUnits(target);
      after??=energy?runtime.energyUnits({...target,energyCards:[...(target.energyCards||[]),energy]}):before;
      for(const move of r.attacks){
        if(!move.cost.every(t=>colorless(t)||['草','炎','水','雷','超','闘','悪','鋼'].includes(t)))continue;
        const d=r.tera?discount(target.tools):0;
        const nd=r.tera?discount(tool?[...(target.tools||[]),tool]:target.tools):0;
        const beforeMissing=missing(move.cost,before),afterMissing=missing(move.cost,after);
        const old=Math.max(0,beforeMissing.total-d),next=Math.max(0,afterMissing.total-nd);
        if(next>=old)continue;
        // Readiness is measured in turns until the attack can be used:
        // one evolution step and one manual attachment can be prepared in
        // parallel, so the binding wait is max(steps, missing). The gain
        // is the share of the attack's value unlocked by shortening that
        // wait, which leaves no valley between missing 2 -> 1 and 1 -> 0.
        // An attachment that only banks Energy behind an evolution
        // bottleneck (the wait is unchanged) keeps a small fraction.
        const access=target===own.active?0:accessTurns;
        const turnsBefore=Math.max(steps,old+access),turnsAfter=Math.max(steps,next+access);
        // An attachment that fills only a colorless slot while the
        // attack's typed requirements stand exactly as unmet as before
        // has not shortened the real wait: the typed Energy is the
        // bottleneck (a specific type, in limited copies), and any
        // later attachment could have filled the colorless slot just
        // as well. It earns the banking fraction, not a turn of
        // progress, however large the total-cost reduction looks.
        const typedStalled=afterMissing.typed>=beforeMissing.typed&&afterMissing.typed>0;
        let gain=!typedStalled&&turnsAfter<turnsBefore?
          Math.min(300,move.damage)*(turnsBefore-turnsAfter)/(turnsBefore+1):
          Math.min(300,move.damage)*0.05;
        if(steps>0){
          // A route whose final and intermediate stages are both in hand
          // is a known route, not a speculative one; value it slightly
          // higher, but never as a flat bonus that can outrank readiness
          // progress on the plan's main attacker.
          const held=own.hand.filter(c=>c.kind==='pokemon');
          const finalHeld=held.some(c=>name(c)===r.name&&c.evolvesFrom===r.from);
          const intermediate=steps===1||held.some(c=>name(c)===r.from&&c.evolvesFrom===name(target));
          if(finalHeld&&intermediate&&hp(target)>30)gain*=1.15;
          // Without the remaining stages in hand (or a stage-skipping
          // card that reaches the final stage directly), the route's
          // evolution steps cannot be scheduled: they wait on future
          // draws, so readiness progress on the route is speculative.
          // It keeps only the banking fraction instead of a full turn
          // of progress, however ready the Energy side looks.
          const skipHeld=steps===2&&own.hand.some(c=>{const p=runtime.record(c)?.mainPlan;
            return p?.mechanic==='TRAINER_STAGE_CHANGE'&&p?.mode==='skip'});
          if(!finalHeld||!intermediate&&!skipHeld)
            gain=Math.min(gain,Math.min(300,move.damage)*0.05);
        }
        // Connect the pre-battle plan: developing the primary route is
        // worth more than the same progress on a reserve route, and a
        // reserve or unplanned route overtakes the primary only when its
        // readiness gain is clearly larger.
        const role=plan?.primary&&plan.primary.targetId===id(target)&&plan.primary.destination===r.name?1.5:
          plan?.backup&&plan.backup.targetId===id(target)&&plan.backup.destination===r.name?1.2:1;
        gain*=role*(target===own.active?1.15:1);
        best=Math.max(best,gain);
      }
    }
    const role=roleAttachmentGain(g,own,enemy,a,target,energy,runtime,expired);
    // An attachment that lets a stranded Active retreat earns the
    // shared release value: the better of the promotion it unlocks
    // and the attack that promotion can immediately make, discounted
    // because the retreat itself is a later action. The value is
    // prorated by the share of the shortage this attachment covers,
    // so the first step toward a multi-Energy retreat also earns
    // its share instead of nothing (learning record rowid 56).
    // The release is ADDED to the Active's own attack-readiness
    // progress instead of being maxed against it: the one Energy
    // does both jobs at once (it charges the Active's own attack
    // while it buys down the retreat that unlocks the ready Bench
    // attacker), and pricing only the larger of the two still let
    // Bench development outrank the combined value, so the stranded
    // Active in record rowid 56 was never released. The role price
    // stays an alternative, not a third summand: it prices the same
    // attachment's special-purpose prospect, not a separate job.
    let release=0;
    if(energy&&target===own.active){
      const cost=retreatCostOf(target,runtime),units=runtime.energyUnits(target).length;
      if(cost>0&&units<cost){
        const strat=strategyFor(g,own,enemy,runtime);
        const activeAttacks=cardAttacks(target,runtime);
        const dualPurpose=activeAttacks.some(m=>Array.isArray(m.cost)&&attackMissing(m.cost,after)<attackMissing(m.cost,before)&&
          ((boardDamageEstimate(own,enemy,target,m,runtime).damage||0)>0||DISRUPTION_BASE[m.plan?.mechanic]));
        release=retreatReleaseValue(own,enemy,strat,runtime,target,g,after.length-before.length,dualPurpose);
      }
    }
    const value=Math.max(best+release,role);
    const alignment=value>0&&energy?lineAdjustment(line,own,enemy,a,runtime):0;
    if(value>0&&energy&&target!==own.active&&earlyCounterExposure(g,own,enemy,target,runtime,expired))return value*0.2;
    return Math.max(0,value+alignment);
  }
  const direct=input.legalActions.filter(a=>a.type==='attack_turn').slice(0,8);let damage=0;const knockouts=[];
  for(const a of direct){
    if(expired())return normal;
    const h=runtime.previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true});
    if(!h.exact||h.win)return normal;
    if(h.damage>=hp(enemy.active))knockouts.push({move:a,hit:h});
    damage=Math.max(damage,h.damage||0);
  }
  const ranked=input.legalActions.filter(a=>['attach_energy','attach_tool'].includes(a.type)).map(a=>({a,s:score(a)})).filter(x=>x.s>0).sort((a,b)=>b.s-a.s);
  const top=ranked[0];if(!top||top.a===normal||top.s<=(ranked.find(x=>x.a===normal)?.s??0)+0.001||expired())return normal;
  function immediate(a){
    const next=runtime.previewAITransition(g,actor,a,{tactical:true});
    if(!next)return null;
    let best=0,win=false,keptKO=knockouts.length===0;
    // previewAIOptions deliberately omits attacks requiring selection,
    // including counter allocations. Revalidate the ORIGINAL public attack
    // selections on the isolated successor through canonical preflight.
    const moves=runtime.previewAIOptions(next,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves.slice();
    for(const move of direct){
      if(expired())return null;
      const check=runtime.preflight(next,actor,move);
      if(check.handled&&!check.errors.length&&!moves.some(m=>JSON.stringify(m)===JSON.stringify(move)))moves.push(move);
    }
    for(const move of moves){
      if(expired())return null;
      const h=runtime.previewAIAttack(next,actor,move,{evaluateKnockout:true,publicEnergyMove:true});
      if(h.exact){best=Math.max(best,h.damage||0);win=win||h.win===true;
        if(knockouts.some(k=>JSON.stringify(k.move)===JSON.stringify(move)&&h.damage>=k.hit.damage&&(h.prizes??0)>=(k.hit.prizes??0)))keptKO=true;}
    }
    return {damage:best,win,keptKO};
  }
  const next=immediate(top.a);
  if(!next||!next.keptKO||next.damage<damage||expired())return normal;
  if(['attach_energy','attach_tool'].includes(normal.type)){
    const old=immediate(normal);
    if(!old||old.win&&!next.win||old.damage>next.damage)return normal;
  }
  return top.a;
}
// Choose among the enumerated distributions of one damage-counter
// allocation attack. Prizes and knockouts come from the canonical
// terminal preview; the distribution of counters left on surviving
// opponents is progress toward their knockout, discounted by what ready
// counter-transfer holders on the opponent's side can move back onto
// our field on their next turn (the family's per-use amount times the
// holders that survive the attack). A survivor newly left within one
// hit of an attack the player can use next turn also earns a setup
// bonus (a fraction of its prize value, capped at one prize overall):
// bringing two targets into range at once can beat overkilling one.
// A variant whose previewed knockout count disagrees with the public
// arithmetic (guards, recoil, other unmodelled effects) is not trusted.
function chooseCounterAllocation(input,normal,runtime,expired){
 const g=input.observation,actor=g?.turnPlayer;
 if(expired()||normal?.type!=='attack_turn'||!normal.selections?.allocation||
    !input.legalActions.includes(normal)||!g?.referenceEffectValidation||
    g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active)return normal;
 const variants=input.legalActions.filter(a=>a.type==='attack_turn'&&a.attackIndex===normal.attackIndex&&
   a.toolAttackId===normal.toolAttackId&&a.evolutionAttackId===normal.evolutionAttackId&&
   a.selections?.allocation&&JSON.stringify(a.targetIds||null)===JSON.stringify(normal.targetIds||null));
 if(variants.length<2)return normal;
 // Counter pressure the opponent can answer with before our next turn,
 // derived from the effect classification of the Pokemon in play —
 // never from a family or card name (#542's return discount, in the
 // general form of base audit H10):
 //  - transfer holders: an opposing Pokemon whose Ability plan moves
 //    damage counters across to our side (MOVE_DAMAGE_COUNTERS with
 //    routing that leaves the owner's side; a plan that routes inside
 //    its owner's side, plan.ownRocket, never reaches us). The per-use
 //    bound is the maximum the Ability declares, in its plan or in its
 //    text, falling back to the command family's request bound of
 //    three. A holder already in play counts whether or not its
 //    declared Energy gate is attached yet: the reply this function
 //    prices is the opponent's next turn, and one ordinary hand
 //    attachment readies the holder for it. A Basic holder in the
 //    opponent's discard pile (public information) can likewise be
 //    recovered, benched and readied in one ordinary turn, so it
 //    counts toward the same capacity — but only in the concrete
 //    shape where the revived holder's bound alone could finish one
 //    of our Pokemon; below that, the conversion is progress damage
 //    and parking counters keeps its value (2026-12-29 match B4: four
 //    counters parked on a surviving ex were moved onto a 30-HP Bench
 //    Pokemon by a holder recovered from the discard pile on the
 //    reply turn, for the first prize of a four-prize comeback).
 //  - checkup engines: a passive plan on either side that places
 //    counters on a whole class of Pokemon during Pokemon Checkup
 //    (PLACE_DAMAGE_COUNTERS with a class target: bothWithAbility or
 //    opponentBasic). Counters landing on our Pokemon are forecast
 //    harm; counters landing on a target we just placed on are
 //    forecast help toward its knockout.
 const transferBound=(ability,plan)=>{
  const declared=Number(plan.maxCounters??plan.counterMax);
  if(Number.isFinite(declared)&&declared>0)return declared;
  const m=/ダメカンを(\d+)個まで/.exec(ability.text||'');
  return m?Number(m[1]):3;
 };
 const transferBoundOf=card=>{
  let bound=0;
  for(const ability of runtime.record(card)?.abilities||[]){
   const p=ability.plan;
   if(!p||p.ownRocket||!(p.commands||[]).includes('MOVE_DAMAGE_COUNTERS'))continue;
   bound+=transferBound(ability,p);
  }
  return bound;
 };
 const holders=new Map();
 for(const c of field(enemy)){
  const bound=transferBoundOf(c);
  if(bound>0)holders.set(id(c),bound);
 }
 // Counter-transfer capacity waiting in the opponent's discard pile:
 // Basic holders only (an Evolution holder cannot be readied the turn
 // it is recovered), one per free Bench slot, and only when the bound
 // could finish one of our Pokemon outright.
 let trashCapacity=0;
 {
  const room=Math.max(0,6-field(enemy).length);
  let counted=0;
  for(const c of enemy.discard||[]){
   if(counted>=room)break;
   if(!runtime.record(c)?.facts?.basic)continue;
   const bound=transferBoundOf(c);
   if(bound>0){trashCapacity+=bound;counted++;}
  }
  if(trashCapacity>0&&!field(own).some(c=>hp(c)<=trashCapacity*10))trashCapacity=0;
 }
 const engines=[];
 for(const side of [own,enemy])for(const c of field(side)){
  for(const ability of runtime.record(c)?.abilities||[]){
   const p=ability.plan;
   if(!p||!(p.commands||[]).includes('PLACE_DAMAGE_COUNTERS')||
     (p.target!=='bothWithAbility'&&p.target!=='opponentBasic')||!(Number(p.amount)>0))continue;
   if(p.activeOnly&&side.active!==c)continue;
   engines.push({holder:id(c),ownSide:side===own,plan:p});
  }
 }
 // Checkup counters each Pokemon will take while the engines that
 // survive this variant (their holder not knocked out by it) run.
 const incomingFor=down=>{
  const incoming=new Map();
  for(const e of engines){
   if(!e.ownSide&&down.has(e.holder))continue;
   const affected=e.plan.target==='bothWithAbility'
     ?[...field(own),...field(enemy)].filter(c=>{
       const r=runtime.record(c);
       return (r?.abilities||[]).length>0&&r?.name!==e.plan.exceptName;})
     :field(e.ownSide?enemy:own).filter(c=>runtime.record(c)?.facts?.basic);
   for(const c of affected){
    if(down.has(id(c)))continue;
    incoming.set(id(c),(incoming.get(id(c))||0)+Number(e.plan.amount));
   }
  }
  return incoming;
 };
 // Returned counters land where they hurt us most: value one counter on
 // our most exposed Pokemon (prize value times its share of remaining HP).
 const ownCounterValue=Math.max(0,...field(own).map(c=>100*prizes(c)*10/Math.max(1,hp(c))));
 // Damage values of the player's own attacks: a surviving opponent at
 // or below one of them is one hit from a knockout next turn.
 const ownDamage=new Set();
 for(const c of field(own))for(const atk of runtime.record(c)?.attacks||[]){
  const d=boardDamageEstimate(own,enemy,c,atk,runtime)?.damage;
  if(Number.isFinite(d)&&d>0)ownDamage.add(d);
 }
 const ordered=[normal,...variants.filter(a=>a!==normal)];
 let best=normal,bestScore=-Infinity;
 for(const variant of ordered.slice(0,32)){
  if(expired())return normal;
  const term=runtime.previewAITerminal(g,actor,variant);
  if(!term||term.outcome==='loss'||term.outcome==='draw')continue;
  if(term.outcome==='win')return variant;
  const hit=runtime.previewAIAttack(g,actor,variant,{evaluateKnockout:true});
  if(!hit?.exact)continue;
  const activeDown=hit.damage>=hp(enemy.active)?1:0;
  let counterDown=0,score=100*(term.taken||0),setup=0;
  const placed=[],down=new Set(activeDown?[id(enemy.active)]:[]);
  const placements=[];
  for(const [targetId,count] of Object.entries(variant.selections.allocation)){
   if(!Number.isInteger(count)||count<=0)continue;
   const before=field(enemy).find(c=>id(c)===targetId);
   if(!before)continue;
   if(count*10>=hp(before)){counterDown++;down.add(targetId);continue;}
   placements.push({before,count,per:100*prizes(before)*10/Math.max(1,hp(before))});
  }
  if(term.knockouts!==activeDown+counterDown)continue;
  const incoming=incomingFor(down);
  const placedIds=new Set();
  for(const {before,count,per} of placements){
   const targetId=id(before);placedIds.add(targetId);
   const extra=incoming.get(targetId)||0,eff=count+extra;
   if(extra&&eff*10>=hp(before)){
    // The checkup counters finish this target before the opponent can
    // answer: credit the prize and keep its counters out of the
    // transfer pool, since they leave play with it.
    score+=100*prizes(before);down.add(targetId);continue;
   }
   for(let k=0;k<count;k++)placed.push(per);
   score+=per*eff;
   const after=hp(before)-eff*10;
   if(after>0&&[...ownDamage].some(d=>after<=d&&hp(before)>d))setup+=30*prizes(before);
  }
  // Checkup counters also land on opposing Pokemon we did not place on.
  for(const c of field(enemy)){
   const extra=incoming.get(id(c))||0;
   if(!extra||down.has(id(c))||placedIds.has(id(c)))continue;
   if(extra*10>=hp(c)){score+=100*prizes(c);down.add(id(c));continue;}
   score+=100*prizes(c)*10/Math.max(1,hp(c))*extra;
  }
  score+=Math.min(100,setup);
  // Forecast harm: the checkup counters landing on our own Pokemon.
  for(const c of field(own)){
   const extra=incoming.get(id(c))||0;
   if(extra)score-=Math.min(extra,hp(c)/10)*100*prizes(c)*10/Math.max(1,hp(c));
  }
  if((holders.size||trashCapacity>0)&&placed.length){
   let capacity=trashCapacity;
   for(const [holderId,bound] of holders){
    if(down.has(holderId))continue;
    const holder=field(enemy).find(c=>id(c)===holderId);
    // A holder the checkup itself knocks out never gets its turn.
    if(holder&&(incoming.get(holderId)||0)*10>=hp(holder))continue;
    capacity+=bound;
   }
   const returned=Math.min(placed.length,capacity);
   if(returned>0){
    placed.sort((a,b)=>b-a);
    let removed=0;for(let k=0;k<returned;k++)removed+=placed[k];
    score-=removed+returned*ownCounterValue;
   }
  }
  if(score>bestScore+0.001){bestScore=score;best=variant;}
 }
 return best;
}
// A deterministic once-per-turn basic-Energy recovery from the public
// discard pile has no hand cost, no draw/coin outcome and does not end
// the turn. Keep this deliberately narrow: other acceleration mechanics
// can spend resources, change positions, or resolve uncertain effects.
function freeDiscardAcceleration(plan){
 return plan?.mechanic==='MASS_ENERGY_ROUTE'&&plan.zone==='discard'&&plan.limit===1&&
   !plan.multi&&!plan.anyEnergy&&!plan.topWindow&&!plan.windowCount&&!plan.selfKnockout&&
   !plan.repeated&&!plan.heal&&!plan.oneEach&&!plan.allHolders&&!plan.opponentEnergyLimit&&
   plan.commands?.join(',')==='ATTACH_ENERGY';
}
function freeAccelerationValue(own,target,energy,runtime){
 if(!target||energy?.kind!=='energy'||energy.isSpecial||!energy.energyType)return 0;
 const before=resolvedUnits(target,runtime),gain=attachedEnergyGain(target,energy,runtime);
 if(!gain.length)return 0;
 const after=[...before,...gain];
 const scoreAttacks=attacks=>Math.max(0,...attacks.filter(a=>Array.isArray(a.cost)&&!a.plan?.costOverride).map(a=>{
   const prev=attackMissing(a.cost,before),next=attackMissing(a.cost,after);
   if(next>=prev)return 0;
   const damage=printedDamageEstimate(a).damage||0;
   const lock=DISRUPTION_BASE[a.plan?.mechanic]||0;
   return Math.max(damage,lock)*(next===0?1:0.45/(1+next));
 }));
 let value=scoreAttacks(cardAttacks(target,runtime));
 const species=target.species||target.name;
 for(const card of own.hand){
   if(card.kind==='pokemon'&&card.evolvesFrom===species)
     value=Math.max(value,scoreAttacks(cardAttacks(card,runtime))*.75);
 }
 const routes=own.strategyDeckProfile?.planningRoutes||own.strategyDeckProfile?.attackRoutes||[];
 let names=new Set([species]);
 for(let depth=1;depth<=2;depth++){
   const next=routes.filter(r=>names.has(r.from)&&r.name&&!names.has(r.name));
   for(const r of next)value=Math.max(value,scoreAttacks(r.attacks||[])*(depth===1?.5:.3));
   names=new Set(next.map(r=>r.name));
 }
 if(gain.flat().some(t=>!before.some(u=>u.includes(t))&&cardPlans(target,runtime).some(p=>
   p.mechanic==='ADRENA_BRAIN'&&t==='悪'||p.requiresEnergyType===t)))value=Math.max(value,65);
 if(target===own.active&&retreatCostOf(target,runtime)>before.length&&
    own.bench.some(b=>cardAttacks(b,runtime).some(a=>Array.isArray(a.cost)&&!attackMissing(a.cost,resolvedUnits(b,runtime))&&(printedDamageEstimate(a).damage||0)>=80)))
   value=Math.max(value,after.length>=retreatCostOf(target,runtime)?100:38);
 return value;
}
function chooseFreeAccelerationBeforeClosing(input,normal,runtime,expired){
 const {observation:g,legalActions:menu}=input,actor=g?.turnPlayer;
 if(expired()||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
   !['attack_turn','end_turn'].includes(normal?.type)||!menu.includes(normal)||
   Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active||own.prizes<=2||enemy.prizes<=2)return normal;
 const candidates=[];
 for(const a of menu){
   if(a.type!=='use_ability'||!freeDiscardAcceleration(effectPlan(own,a,runtime)))continue;
   const plan=effectPlan(own,a,runtime);
   const energy=own.discard.find(c=>id(c)===a.selections?.energy?.[0]);
   const target=field(own).find(c=>id(c)===(plan.target==='self'?a.sourceInstanceId:a.selections?.attachTo0?.[0]));
   const value=freeAccelerationValue(own,target,energy,runtime);
   if(value>=35)candidates.push({a,target,value});
 }
 if(!candidates.length)return normal;
 const hit=normal.type==='attack_turn'?runtime.previewAIAttack(g,actor,normal,{evaluateKnockout:true}):null;
 if(hit&&(!hit.exact||hit.win))return normal;
 for(const {a,target} of candidates.sort((a,b)=>b.value-a.value)){
   if(expired())return normal;
   const next=runtime.previewAITransition(g,actor,a,{tactical:true});
   if(!next||expired())continue;
   const side=next.players.find(p=>p.id===actor),changed=field(side).find(c=>id(c)===id(target));
   if(!changed||id(side.active)!==id(own.active)||resolvedUnits(changed,runtime).length<=resolvedUnits(target,runtime).length||
      side.hand.length!==own.hand.length||side.prizes!==own.prizes)continue;
   if(hit){
     const after=runtime.previewAIAttack(next,actor,normal,{evaluateKnockout:true});
     if(!after?.exact||after.damage<hit.damage||(after.prizes||0)<(hit.prizes||0))continue;
   }
   // Preserve the existing terminal check; an added public attachment must
   // not introduce a direct reply win where the old closing action had none.
   const old=runtime.previewAITerminal(g,actor,normal,{includeReply:true});
   const future=runtime.previewAITerminal(next,actor,normal,{includeReply:true});
   if(expired()||old&&old.outcome!==future?.outcome||future?.outcome==='loss')continue;
   if(old?.reply&&future?.reply&&runtime.previewAIReplyThreat(future.reply,enemy.id,{expired,limit:12})==='win'&&
      runtime.previewAIReplyThreat(old.reply,enemy.id,{expired,limit:12})!=='win')continue;
   if(!expired())return a;
 }
 return normal;
}

// A paid Supporter is worthwhile before a non-winning attack only if
// the public discard attachment actually completes a meaningful reserve
// attack, the original legal attack is unchanged, and no known reply
// loss is introduced. This is not a generic "use every Supporter" rule.
function chooseDiscardAccelerationBeforeClosing(input,normal,runtime,expired){
 const {observation:g,legalActions:menu}=input,actor=g?.turnPlayer;
 if(expired()||normal?.type!=='attack_turn'||!menu.includes(normal)||!g.referenceEffectValidation||
    g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active||own.prizes<=2||enemy.prizes<=2)return normal;
 const choices=menu.filter(a=>a.type==='play_supporter'&&effectPlan(own,a,runtime)?.mechanic==='ROSA'&&a.selections?.cards?.length>0);
 if(!choices.length)return normal;
 const hit=runtime.previewAIAttack(g,actor,normal,{evaluateKnockout:true});
 const old=runtime.previewAITerminal(g,actor,normal,{includeReply:true});
 if(expired()||!hit?.exact||hit.win||!old||old.outcome||!old.reply)return normal;
 for(const a of choices.slice(0,2)){
  if(expired())return normal;
  const target=own.bench.find(c=>id(c)===a.selections.attachTo?.[0]);
  if(!target)continue;
  const next=runtime.previewAITransition(g,actor,a,{tactical:true});
  if(expired()||!next)continue;
  const afterOwn=next.players.find(p=>p.id===actor),charged=afterOwn.bench.find(c=>id(c)===id(target));
  if(!charged||id(afterOwn.active)!==id(own.active)||afterOwn.hand.length!==own.hand.length-1||
     afterOwn.prizes!==own.prizes||resolvedUnits(charged,runtime).length<=resolvedUnits(target,runtime).length)continue;
  const before=resolvedUnits(target,runtime),after=resolvedUnits(charged,runtime);
  if(!cardAttacks(target,runtime).some(m=>Array.isArray(m.cost)&&!m.plan?.costOverride&&
     attackMissing(m.cost,before)>0&&attackMissing(m.cost,after)===0&&
     boardDamageEstimate(afterOwn,enemy,charged,m,runtime).damage>=100))continue;
  const nextHit=runtime.previewAIAttack(next,actor,normal,{evaluateKnockout:true});
  const future=runtime.previewAITerminal(next,actor,normal,{includeReply:true});
  if(expired()||!nextHit?.exact||nextHit.damage<hit.damage||!future||future.outcome||future.taken!==old.taken||!future.reply)continue;
  if(runtime.previewAIReplyThreat(future.reply,enemy.id,{expired,limit:12})==='win'||expired())continue;
  return a;
 }
 return normal;
}

function chooseReconBeforeClosing(input,normal,runtime,expired){
  const g=input.observation,actor=g?.turnPlayer;
  if(expired()||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
     !['attack_turn','end_turn'].includes(normal?.type)||!input.legalActions.includes(normal)||
     Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active||own.prizes<=2||enemy.prizes<=2||own.hand.length>=8||!Number.isInteger(own.deckCount)||own.deckCount<5)return normal;
  // Preserve proven wins and opaque attacks. The real draw/selection is
  // dispatched by the canonical gateway; no hidden deck is inspected.
  for(const action of input.legalActions.filter(a=>a.type==='attack_turn')){
    if(expired())return normal;
    const hit=runtime.previewAIAttack(g,actor,action,{evaluateKnockout:true,publicEnergyMove:true});
    if(!hit.exact||hit.win)return normal;
  }
  return input.legalActions.find(a=>{
    if(a.type!=='use_ability'||a.referenceTrainerCoinStart||Object.keys(a.selections||{}).length)return false;
    const plan=effectPlan(own,a,runtime);
    return plan?.mechanic==='RECON'&&plan.commands?.join(',')==='SEARCH_DECK,ADD_TO_HAND,RETURN_TO_DECK';
  })||normal;
}


// Retreat is irreversible for this turn. Even without a direct attack,
// staying and passing can be better than promoting a Pokemon into a
// proven multi-KO loss. Check the actual legal direct endings, rather than
// assuming a weak attack always beats staying. Optional hand cards do not
// make this check inapplicable; they are not assumed to resolve a threat.
// A hidden/unknown continuation never counts as a proven loss.
function guardPublicRetreatReply(input,normal,runtime,expired,forecast){
 const {observation:g,legalActions}=input,actor=g.turnPlayer;
 if(expired())return normal;
 const direct=legalActions.filter(a=>['attack_turn','end_turn'].includes(a.type));
 if(!direct.length||direct.length>9)return normal;
 const next=runtime.previewAITransition(g,actor,normal,{tactical:true});
 if(expired()||!next)return normal;
 const side=next.players.find(p=>p.id===actor);
 if(!side?.active)return normal;
 const options=runtime.pokemonActions(next,actor,id(side.active));
 if(expired())return normal;
 // Do not declare every ending losing if a payable selection attack
 // cannot be completely evaluated. Check the canonical menu, including
 // counter allocations, and treat an incomplete preview as unknown.
 const moves=options.filter(o=>o.kind==='attack'&&o.action.type==='attack_turn');
 if(moves.length>8||moves.some(o=>o.requests?.length&&
   !runtime.preflight(next,actor,o.action).errors.includes('INSUFFICIENT_VERIFIED_ENERGY')))return normal;
 const endings=[...moves.filter(o=>!o.requests?.length).map(o=>o.action)
   .filter(a=>!runtime.preflight(next,actor,a).errors.length),{type:'end_turn'}];
 for(const a of endings){
  const v=forecast(next,a);
  if(expired()||!['win','loss'].includes(v))return normal;
 }
 let best=null;
 for(const a of direct){
  const v=forecast(g,a);
  if(expired())return best?.a||normal;
  if(v==='own_win')return a;
  if(v==='no_direct_win_found'){
   const p=runtime.previewAITerminal(g,actor,a);
   const hit=a.type==='attack_turn'?runtime.previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true}):null;
   if(expired())return best?.a||normal;
   const rank=1000*(p?.taken||0)+(hit?.exact&&Number.isFinite(hit.damage)?hit.damage:0);
   if(!best||rank>best.rank)best={a,rank};
  }
 }
 return best?.a||normal;
}

 // Four or more Prizes can disappear in one reply as well. Only open the
// bounded canonical search when a visible multi-target effect can threaten
// multiple bodies. This is a scheduling hint, not proof of a knockout:
// every veto still requires the exact reply forecast below.
function publicMultiPrizeReplyWindow(g,actor,runtime){
 const own=g?.players?.find(p=>p.id===actor),rival=g?.players?.find(p=>p.id!==actor);
 if(!own?.active||!rival?.active)return false;
 if(rival.prizes<=3)return true;
 const victims=field(own).filter(c=>hp(c)>0);
 if(victims.length<2||victims.reduce((n,c)=>n+prizes(c),0)<rival.prizes)return false;
 const counterEffect=p=>p?.commands?.some(c=>c==='PLACE_DAMAGE_COUNTERS'||c==='MOVE_DAMAGE_COUNTERS');
 const multiAttack=p=>counterEffect(p)||/SPLASH_DAMAGE|ACTIVE_AND_BENCH_DAMAGE|SPREAD|COIN_PER_TARGET|SELECTED_ENERGY_DAMAGE|REPEAT_TARGET_DAMAGE/.test(p?.mechanic||'');
 for(const c of field(rival)){
  if(hp(c)<=0)continue;
  for(const a of runtime.record(c)?.attacks||[]){
   if(!multiAttack(a.plan)||!Array.isArray(a.cost)||attackMissing(a.cost,resolvedUnits(c,runtime))>1&&!a.plan.costOverride)continue;
   const main=Math.max(0,printedDamageEstimate(a).damage||0);
   const secondary=Math.max(60,a.plan.benchDamage||0,a.plan.amount||0,10*(a.plan.count||0));
   // A multi-target print with unknown/variable quantities is allowed
   // through when damaged reserves are present, but never asserts risk.
   if(victims.some(v=>hp(v)<=secondary)&&victims.filter(v=>hp(v)<=Math.max(main*2,secondary)).reduce((n,v)=>n+prizes(v),0)>=rival.prizes)return true;
  }
  if(cardPlans(c,runtime).some(counterEffect)&&victims.some(v=>hp(v)<=60))return true;
 }
 return false;
}

// END-MXNXT-001: a bounded last-stage veto of a proven public reply win.
function choosePublicNextTurnSafety(input,normal,runtime,expired=()=>false,trace=null){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(expired()||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    !['attack_turn','end_turn','retreat'].includes(normal?.type)||!legalActions.includes(normal)||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const rival=g.players.find(p=>p.id!==actor);
 if(!rival?.active||!publicMultiPrizeReplyWindow(g,actor,runtime))return normal;
 const forecast=(state,a)=>{
  if(expired())return 'unknown';
  const hit=runtime.previewAITerminal(state,actor,a,{includeReply:true});
  if(expired())return 'unknown';
  if(hit?.outcome==='win')return 'own_win';
  if(hit?.outcome==='loss')return 'loss';
  if(!hit?.reply)return 'unknown';
  const threat=runtime.previewAIReplyThreat(hit.reply,rival.id,{expired});
  return expired()?'unknown':threat;
 };
 if(normal.type==='retreat'){
  const guarded=guardPublicRetreatReply(input,normal,runtime,expired,forecast);
  if(trace&&guarded!==normal){trace.escape=true;trace.status='reply_avoided';trace.transitions++;trace.maxDepth=1;}
  return guarded;
 }
 const baseline=forecast(g,normal);
 if(trace&&baseline!=='win'&&baseline!=='loss')return normal;
 if(baseline!=='win'&&baseline!=='loss')return chooseConditionalGustAlternative(input,normal,runtime,expired,baseline);
 const endings=legalActions.filter(a=>a.type==='attack_turn'||a.type==='end_turn');
 const alternatives=[];
 for(const a of endings){
  if(expired())return normal;
  if(a===normal)continue;
  const v=forecast(g,a);if(v==='own_win')return a;
  if(v==='no_direct_win_found')alternatives.push(a);
 }
 if(alternatives.length)return alternatives[0];
 // Prioritize immediate defensive field changes over ordinary attachments.
 const rank=a=>({retreat:0,play_item:1,play_supporter:1,use_ability:2,evolve:3,attach_energy:4})[a.type]??9;
 const preparations=legalActions.filter(a=>rank(a)<9).sort((a,b)=>rank(a)-rank(b));
 if(trace)trace.status='reply_search';
 for(const a of preparations.slice(0,12)){
  if(trace)trace.transitions++;
  if(expired())return normal;
  const next=runtime.previewAITransition(g,actor,a,{tactical:true});
  if(expired())return normal;
  if(!next)continue;
  const moves=runtime.previewAIOptions(next,actor,{attacks:4,preparations:0,publicEnergyMove:true}).moves;
  if(expired())return normal;
  for(const m of [...moves,{type:'end_turn'}]){
   const v=forecast(next,m);
   if(trace)trace.maxDepth=1;
   if(v==='own_win'||v==='no_direct_win_found'){
    if(trace){trace.escape=true;trace.status='reply_avoided';}
    return a;
   }
  }
 }
 return normal;
}

// Conditional risk can break attack ties or justify a verified defensive preparation,
// but never passing or sacrificing prizes solely on a guessed hand.
function chooseConditionalGustAlternative(input,normal,runtime,expired,baseline){
 if(expired()||baseline!=='no_direct_win_found'||normal?.type!=='attack_turn'||typeof runtime.previewAIConditionalGustThreat!=='function'||typeof runtime.previewAIConditionalEvolutionThreat!=='function')return normal;
 const {observation:g,legalActions}=input,actor=g.turnPlayer,rival=g.players.find(p=>p.id!==actor);
 const endings=legalActions.filter(a=>a!==normal&&a.type==='attack_turn');
 const own=g.players.find(p=>p.id===actor);
 // A 4+ Prize threat may require removing a damaged reserve rather than
 // selecting another attack. No conditional risk justifies abandoning an
 // otherwise available attack or speculating about a hidden hand.
 const defense=rival.prizes>3?legalActions.filter(a=>a.type==='evolve'||['play_item','play_supporter','use_ability'].includes(a.type)&&effectPlan(own,a,runtime)?.commands?.some(c=>['HEAL','RETURN_TO_HAND','MOVE_DAMAGE_COUNTERS','SWITCH','FORCE_SWITCH'].includes(c))).slice(0,8):[];
 if(!endings.length&&!defense.length)return normal;
 const first=runtime.previewAITerminal(g,actor,normal,{includeReply:true});
 if(expired()||first?.outcome||!first?.reply||!Number.isFinite(first.taken))return normal;
 const conditional=(reply)=>{
  const gust=runtime.previewAIConditionalGustThreat(reply,rival.id,{expired});
  if(expired()||gust==='conditional_win')return expired()?'unknown':gust;
  const evolution=runtime.previewAIConditionalEvolutionThreat(reply,rival.id,{expired});
  if(expired()||evolution==='conditional_win')return expired()?'unknown':evolution;
  if(['no_gust_win_found','not_applicable'].includes(gust)&&['no_evolution_win_found','not_applicable'].includes(evolution))return 'no_tested_conditional_win_found';
  return 'unknown';
 };
 const risk=conditional(first.reply);
 if(expired()||risk!=='conditional_win')return normal;
 for(const a of endings.slice(0,4)){
  if(expired())return normal;
  const hit=runtime.previewAITerminal(g,actor,a,{includeReply:true});
  if(expired())return normal;
  if(hit?.outcome==='win')return a;
  if(hit?.outcome||!hit?.reply||hit.taken<first.taken||!Number.isFinite(hit.taken))continue;
  if(runtime.previewAIReplyThreat(hit.reply,rival.id,{expired})!=='no_direct_win_found'||expired())continue;
  const alt=conditional(hit.reply);
  if(expired())return normal;
  if(alt==='no_tested_conditional_win_found')return a;
 }
 const originalAttack=defense.length?runtime.previewAIAttack(g,actor,normal,{evaluateKnockout:true,publicEnergyMove:true}):null;
 for(const a of defense){
  if(expired()||!originalAttack?.exact)return normal;
  const next=runtime.previewAITransition(g,actor,a,{tactical:true});
  if(expired()||!next)continue;
  for(const m of runtime.previewAIOptions(next,actor,{attacks:4,preparations:0,publicEnergyMove:true}).moves){
   if(expired())return normal;
   const hit=runtime.previewAITerminal(next,actor,m,{includeReply:true});
   if(hit?.outcome==='win')return a;
   if(hit?.outcome||!hit?.reply||!Number.isFinite(hit.taken)||hit.taken<first.taken)continue;
   const damage=runtime.previewAIAttack(next,actor,m,{evaluateKnockout:true,publicEnergyMove:true});
   if(!damage.exact||damage.damage<originalAttack.damage)continue;
   if(runtime.previewAIReplyThreat(hit.reply,rival.id,{expired})!=='no_direct_win_found'||expired())continue;
   if(conditional(hit.reply)==='no_tested_conditional_win_found'&&!expired())return a;
  }
 }
 return normal;
}

// Upper bound only: unknown prizes and unknown deck contents are not observable.
// Printed starting energy counts minus known cards must never be called an exact deck count.
function publicEnergyReserveUpper(own,type){
 const profile=own.strategyDeckProfile;
 if(profile?.size!==60||!Number.isInteger(profile.energy?.[type]))return null;
 const known=[...own.hand,...own.discard,...field(own).flatMap(c=>c.energyCards||[])];
 const counted=new Set(known.filter(c=>c.kind==='energy'&&c.energyType===type).map(id));
 return Math.max(0,Math.min(own.deckCount??60,profile.energy[type]-counted.size));
}
function isDeckEvolutionAcceleration(plan){
 return plan?.origin==='evolve'&&plan.mechanic==='MASS_ENERGY_ROUTE'&&plan.zone==='deck'&&
   ['self','own'].includes(plan.target)&&!!plan.type&&!plan.anyEnergy&&!plan.topWindow&&!plan.windowCount&&!plan.heal&&
   plan.commands?.join(',')==='SEARCH_DECK,ATTACH_ENERGY,SHUFFLE_DECK';
}
function protectEvolutionAcceleration(input,runtime){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return input;
 const own=g.players.find(p=>p.id===actor);
 if(!own||!legalActions.some(a=>a.type==='end_turn'))return input;
 const kept=legalActions.filter(a=>{
   if(a.type!=='use_ability')return true;
   const plan=effectPlan(own,a,runtime);
   return !isDeckEvolutionAcceleration(plan)||publicEnergyReserveUpper(own,plan.type)!==0;
 });
 return kept.length===legalActions.length?input:{...input,legalActions:kept};
}
function chooseExpiringEvolutionAcceleration(input,normal,runtime,expired){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(expired()||!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 // Initial scope: protect established terminal safety in late positions.
 if(!own?.active||!enemy?.active||own.prizes<=2||enemy.prizes<=2||own.deckCount<=0)return normal;
 const candidates=[];let window=false;
 for(const a of legalActions){
   if(expired())return normal;
   if(a.type!=='use_ability'||a.referenceTrainerCoinStart||Object.keys(a.selections||{}).length)continue;
   const plan=effectPlan(own,a,runtime),holder=field(own).find(c=>id(c)===a.sourceInstanceId);
   if(!holder||plan?.origin!=='evolve'||plan.mechanic!=='MASS_ENERGY_ROUTE'||plan.zone!=='deck'||
      !['self','own'].includes(plan.target)||!plan.type||plan.anyEnergy||plan.topWindow||plan.windowCount||plan.heal||
      plan.commands?.join(',')!=='SEARCH_DECK,ATTACH_ENERGY,SHUFFLE_DECK')continue;
   window=true;
   if(publicEnergyReserveUpper(own,plan.type)===0)continue;
   const eligible=field(own).filter(c=>(plan.target!=='self'||c===holder)&&(!plan.team||(c.species||c.name).startsWith(plan.team+'の'))&&(!plan.holderType||c.types?.includes(plan.holderType)));
   const value=eligible.reduce((best,c)=>{
     const supply=runtime.energyUnits(c).filter(u=>u.includes(plan.type)).length;
     const need=Math.max(0,...(c.attacks||[]).map(m=>Array.isArray(m.cost)?m.cost.filter(t=>t===plan.type).length-supply:0));
     return Math.max(best,need*(c===own.active?2:1));
   },0);
   if(value>0)candidates.push({a,value});
 }
 if(!window)return normal;
 // Resolve public terminal outcomes, including deterministic splash damage.
 // An unresolved attack is not assumed harmless.
 let uncertain=false;
 for(const move of legalActions.filter(a=>a.type==='attack_turn')){
   if(expired())return normal;
   const hit=runtime.previewAIAttack(g,actor,move,{evaluateKnockout:true,publicEnergyMove:true});
   const terminal=runtime.previewAITerminal(g,actor,move);
   if(terminal?.outcome==='win'||hit.exact&&hit.win)return move;
   if(!hit.exact&&!terminal)uncertain=true;
 }
 return expired()||uncertain||!candidates.length?normal:candidates.sort((a,b)=>b.value-a.value)[0].a;
}
// Hold only an evolution with a known, expiring deck-acceleration ability
// that would become a checkup-counter target, when it cannot take over the
// attack this turn and does not need the additional HP to survive checkup.
// Do not apply this policy to ordinary evolution/draw abilities.
function holdCounterEvolution(input,runtime){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return input;
 const own=g.players.find(p=>p.id===actor),foe=g.players.find(p=>p.id!==actor);
 if(!own?.active||!foe?.active||own.prizes<=2||foe.prizes<=2||!legalActions.some(a=>a.type==='end_turn'))return input;
 const engine=field(own).filter(c=>runtime.record(c)?.abilities?.some(a=>a.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'&&a.plan.target==='bothWithAbility'));
 if(!engine.length||!field(own).some(c=>runtime.record(c)?.abilities?.some(a=>a.plan?.mechanic==='ADRENA_BRAIN'&&!a.plan.ownRocket)))return input;
 // If a visible switching effect is legal, leave that possible attack line
 // to the normal evaluator. Hidden search results never establish a route.
 const switching=legalActions.some(a=>a.type==='retreat'||['play_item','play_supporter','use_ability','use_stadium'].includes(a.type)&&effectPlan(own,a,runtime)?.commands?.includes('SWITCH'));
 if(switching)return input;
 const kept=legalActions.filter(a=>{
   if(a.type!=='evolve')return true;
   const target=field(own).find(c=>id(c)===a.targetInstanceId),next=own.hand.find(c=>id(c)===a.cardId);
   if(!target||!next||target===own.active||hp(target)<=60||runtime.record?.(target)?.abilities?.length)return true;
   const plan=runtime.record(next)?.abilities?.find(x=>isDeckEvolutionAcceleration(x.plan))?.plan;
   if(!plan||plan.target!=='own'||!plan.team||plan.limit<2||plan.holderType||plan.holderTypes||plan.holderNames)return true;
   // Restrict to the counter setup with no other demonstrated switching line.
   return false;
 });
 return kept.length===legalActions.length?input:{...input,legalActions:kept};
}

// MID-MXO7-001/003: conservative public control-route candidate.
// No hidden switching cards or future attachment are assumed absent.
// Scope: already payable lock, or one legal retreat followed by an attack.
function choosePublicControlRoute(input,normal,runtime,expired=()=>false){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(expired()||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    !legalActions.includes(normal)||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active)return normal;
 const abilities=c=>runtime.record(c)?.abilities||[];
 const checkup=c=>abilities(c).some(x=>x.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'&&x.plan.target==='bothWithAbility');
 const transfer=c=>abilities(c).some(x=>x.plan?.mechanic==='ADRENA_BRAIN'&&!x.plan.ownRocket);
 const board=field(own);
 if(!board.some(checkup)||!board.some(c=>transfer(c)&&runtime.energyUnits(c).some(u=>u.includes('悪'))))return normal;
 const boss=a=>a?.type==='play_supporter'&&effectPlan(own,a,runtime)?.mechanic==='BOSS';
 if(!['attack_turn','end_turn'].includes(normal.type)&&!boss(normal))return normal;
 const opts={evaluateKnockout:true,publicEnergyMove:true};
 const moves=s=>runtime.previewAIOptions(s,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves;
 // Never replace a known strong/KO line or an unproved attack with control.
 const direct=(state,actions)=>{
  const target=state.players.find(p=>p.id!==actor).active;
  return actions.some(a=>{
   if(expired())return true;
   const hit=runtime.previewAIAttack(state,actor,a,opts);
   return !hit.exact||!Number.isFinite(hit.damage)||hit.win||hit.damage>=hp(target)||hit.damage>=100;
  });
 };
 const attacks=legalActions.filter(a=>a.type==='attack_turn');
 if(attacks.length>8||direct(g,attacks)||expired())return normal;
 if(boss(normal)){
  const next=runtime.previewAITransition(g,actor,normal,{tactical:true});
  if(!next||direct(next,moves(next))||expired())return normal;
 }
 // Only a publicly visible checkup engine target with zero attached
 // energy and at least two printed attack costs is a candidate in v1.
 // A switch card, evolution, or acceleration in a hidden hand is unknown.
 const targetSuitable=c=>{
  const r=runtime.record(c),a=r?.attacks||[];
  return !!c&&checkup(c)&&runtime.energyUnits(c).length===0&&a.length>0&&
   a.every(x=>Array.isArray(x.cost)&&x.cost.length>=2&&!x.plan?.costOverride);
 };
 const lockProof=(state,a)=>{
  if(expired()||a.type!=='attack_turn')return false;
  const p=state.players.find(s=>s.id===actor),o=state.players.find(s=>s.id!==actor);
  if(!targetSuitable(o.active)||a.toolAttackId||a.evolutionAttackId||
     runtime.record(p.active)?.attacks?.[a.attackIndex]?.plan?.mechanic!=='RETREAT_LOCK_ATTACK')return false;
  const hit=runtime.previewAIAttack(state,actor,a,opts);
  if(!hit.exact||!Number.isFinite(hit.damage)||hit.damage>=hp(o.active))return false;
  const end=runtime.previewAITerminal(state,actor,a,{includeReply:true});
  if(expired()||end?.outcome||!end?.reply)return false;
  const rp=end.reply.players.find(s=>s.id===actor),ro=end.reply.players.find(s=>s.id!==actor);
  if(!rp?.active||!ro?.active||id(rp.active)!==id(p.active)||id(ro.active)!==id(o.active)||
     ro.active.referenceCannotRetreatTurn!==end.reply.turnNumber||
     ro.prizes!==o.prizes||rp.prizes!==p.prizes||field(rp).length!==field(p).length)return false;
  if(runtime.previewAIReplyThreat(end.reply,ro.id,{expired,limit:12})!=='no_direct_win_found'||expired())return false;
  // Check the actual checkup projection, then verify that counter
  // transfer can be used next turn from the public board.
  const following=futureTurn(end.reply,actor,1);
  following.players=following.players.map(s=>({...s,hand:[]}));
  return field(rp).some(c=>transfer(c)&&runtime.publicCounterTransferReady(following,actor,id(c)))&&!expired();
 };
 if(own.prizes>enemy.prizes){
  // Prefer the already available target over spending a supporter.
  for(const a of attacks)if(lockProof(g,a))return a;
  if(expired())return normal;
  const candidates=legalActions.filter(boss);
  for(const a of candidates.slice(0,8)){
   if(expired())return normal;
   const state=runtime.previewAITransition(g,actor,a,{tactical:true});
   if(!state)continue;
   const o=state.players.find(p=>p.id!==actor);
   if(id(o.active)===id(enemy.active)||!targetSuitable(o.active))continue;
   if(moves(state).some(m=>lockProof(state,m))&&!expired())return a;
  }
 }
 // A stranded control deck may retreat to a payable attack. Restrict
 // this first candidate to a pass with no payable active attack.
 // Existing generic MID-MXNXT-001 exchange logic is not duplicated.
 if(normal.type!=='end_turn'||attacks.length||expired())return normal;
 const seen=new Set();
 for(const a of legalActions){
  if(expired())return normal;
  if(a.type!=='retreat'||!a.benchInstanceId||seen.has(a.benchInstanceId))continue;
  seen.add(a.benchInstanceId);if(seen.size>5)break;
  const state=runtime.previewAITransition(g,actor,a,{tactical:true});
  if(!state)continue;
  for(const move of moves(state)){
   if(expired())return normal;
   if(own.prizes>enemy.prizes&&lockProof(state,move))return a;
   const hit=runtime.previewAIAttack(state,actor,move,opts);
   if(!hit.exact||!Number.isFinite(hit.damage)||hit.damage<100&&!hit.win)continue;
   const end=runtime.previewAITerminal(state,actor,move,{includeReply:true});
   if(expired())return normal;
   if(end?.outcome==='win')return a;
   if(end?.outcome||!end?.reply)continue;
   if(runtime.previewAIReplyThreat(end.reply,enemy.id,{expired,limit:12})==='no_direct_win_found'&&!expired())return a;
  }
 }
 return normal;
}

// MID-MXO7-002: rank already-legal nonlethal counter transfers for a
// checkup engine. Existing terminal/bench-KO logic remains authoritative.
// The next checkup is projected by the canonical runtime; later opposing
// choices are estimates, never fabricated hidden-hand actions.
function choosePublicCounterEngine(input,closing,normal,runtime,expired=()=>false){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(expired()||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    !legalActions.includes(closing)||!legalActions.includes(normal)||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active)return normal;
 const abilities=c=>runtime.record(c)?.abilities||[];
 const engine=c=>abilities(c).some(a=>a.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'&&a.plan.target==='bothWithAbility');
 const brain=c=>abilities(c).some(a=>a.plan?.mechanic==='ADRENA_BRAIN'&&!a.plan.ownRocket);
 const powered=c=>brain(c)&&runtime.energyUnits(c).some(u=>u.includes('悪'));
 if(!field(own).some(engine)||!field(own).some(powered))return normal;
 const opts={evaluateKnockout:true,publicEnergyMove:true};
 const attacks=legalActions.filter(a=>a.type==='attack_turn');
 if(attacks.length>8)return normal;
 for(const a of attacks){
  if(expired())return normal;
  const h=runtime.previewAIAttack(g,actor,a,opts);
  if(!h.exact||h.win||!Number.isFinite(h.damage))return normal;
 }
 // The tree can already select a counter ability. Rank its target
 // against the same best visible exact attack (or pass) rather than
 // skipping the engine policy simply because the tree chose a preparation.
 if(!['attack_turn','end_turn'].includes(closing.type)){
  const plan=effectPlan(own,closing,runtime);
  if(closing.type!=='use_ability'||plan?.mechanic!=='ADRENA_BRAIN'||plan.ownRocket||closing.referenceTrainerCoinStart)return normal;
  let best=null;
  for(const a of attacks){
   if(expired())return normal;
   const h=runtime.previewAIAttack(g,actor,a,opts);
   const value=attackReward(h,enemy.active,own.prizes);
   if(!best||value>best.value)best={a,value};
  }
  closing=best?.a||legalActions.find(a=>a.type==='end_turn');
  if(!closing)return normal;
 }
 const baseHit=closing.type==='attack_turn'?runtime.previewAIAttack(g,actor,closing,opts):null;
 const base=runtime.previewAITerminal(g,actor,closing,{includeReply:true});
 if(expired()||base?.outcome==='win'||!base)return normal;
 const parse=a=>{
  if(a?.type!=='use_ability'||a.referenceTrainerCoinStart)return null;
  const plan=effectPlan(own,a,runtime),s=a.selections;
  if(plan?.mechanic!=='ADRENA_BRAIN'||plan.ownRocket||plan.commands?.join(',')!=='MOVE_DAMAGE_COUNTERS'||
     s?.source?.length!==1||s?.target?.length!==1||!Number.isInteger(s.count)||s.count<1||s.count>3)return null;
  const from=field(own).find(c=>id(c)===s.source[0]),to=field(enemy).find(c=>id(c)===s.target[0]),holder=field(own).find(c=>id(c)===a.sourceInstanceId);
  if(!from||!to||!holder||!powered(holder)||from.damage<s.count*10)return null;
  return {a,from,to,holder,n:s.count*10,lethal:hp(to)<=s.count*10};
 };
 const current=parse(normal);
 // Do not replace an existing verified knockout or unrelated preparation.
 if(normal!==closing&&(!current||current.lethal))return normal;
 const lock=base.reply?.players.find(p=>p.id!==actor)?.active;
 const keepLock=own.prizes>enemy.prizes&&id(lock)===id(enemy.active)&&
   lock?.referenceCannotRetreatTurn===base.reply?.turnNumber;
 const enemyCapacity=Math.min(3,field(enemy).filter(powered).length)*30;
 const ownCapacity=Math.min(3,field(own).filter(powered).length)*30;
 // This is only a ranking heuristic; actual enabled checkup amounts and
 // survival are subsequently verified against a canonical reply projection.
 const printedCheckup=field(own).concat(field(enemy)).reduce((sum,c)=>sum+abilities(c).filter(a=>a.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'&&a.plan.target==='bothWithAbility').reduce((n,a)=>n+Math.max(0,Number(a.plan.amount)||0)*10,0),0);
 const rows=[];
 for(const a of legalActions){
  if(expired())return normal;
  const row=parse(a);if(!row||row.lethal)continue;
  const {from,to,n}=row;
  if(keepLock&&to===enemy.active)continue;
  const nearKO=hp(from)<=printedCheckup+enemyCapacity&&hp(from)+n>printedCheckup+enemyCapacity;
  const heal=n*(powered(from)?1.5:1)+(nearKO?90+20*prizes(from):0);
  const focus=powered(to)?45:brain(to)?25:0;
  const finish=hp(to)-n<=ownCapacity+printedCheckup?25:0;
  const attackSetup=baseHit&&to===enemy.active&&baseHit.damage<hp(to)&&baseHit.damage+n>=hp(to)?100:0;
  rows.push({...row,score:heal+n+focus+finish+attackSetup-(to===enemy.active&&baseHit?.damage>=hp(to)?60:0)});
 }
 rows.sort((a,b)=>b.score-a.score);
 const evaluate=row=>{
  if(expired())return null;
  const next=runtime.previewAITransition(g,actor,row.a,{tactical:true});
  if(!next||expired())return null;
  const p=next.players.find(x=>x.id===actor),o=next.players.find(x=>x.id!==actor);
  if(!p?.active||!o?.active||id(p.active)!==id(own.active)||id(o.active)!==id(enemy.active)||p.prizes!==own.prizes||o.prizes!==enemy.prizes||
     field(p).length!==field(own).length||field(o).length!==field(enemy).length)return null;
  if(field(own).some(c=>field(p).find(x=>id(x)===id(c))?.damage!==c.damage-(c===row.from?row.n:0))||
     field(enemy).some(c=>field(o).find(x=>id(x)===id(c))?.damage!==c.damage+(c===row.to?row.n:0)))return null;
  const check=runtime.preflight(next,actor,closing);
  if(!check.handled||check.errors.length)return null;
  if(baseHit){
   const hit=runtime.previewAIAttack(next,actor,closing,opts);
   if(!hit.exact||!Number.isFinite(hit.damage)||hit.damage<baseHit.damage||
      baseHit.damage>=hp(enemy.active)&&(hit.prizes??0)<(baseHit.prizes??0))return null;
  }
  const end=runtime.previewAITerminal(next,actor,closing,{includeReply:true});
  if(expired()||!end||end.outcome==='loss'||end.outcome==='draw')return null;
  if(end.outcome==='win')return 100000;
  if(!end.reply)return null;
  const rp=end.reply.players.find(x=>x.id===actor),ro=end.reply.players.find(x=>x.id!==actor);
  if(!rp?.active||!ro?.active)return null;
  if(keepLock&&(id(ro.active)!==id(enemy.active)||ro.active.referenceCannotRetreatTurn!==end.reply.turnNumber))return null;
  if(base.reply){
   const bp=base.reply.players.find(x=>x.id===actor);
   if(!bp||bp.prizes<rp.prizes||field(bp).some(c=>!field(rp).some(x=>id(x)===id(c))))return null;
  }
  if(runtime.previewAIReplyThreat(end.reply,enemy.id,{expired,limit:12})!=='no_direct_win_found'||expired())return null;
  // Account for the next legal holder on a fresh decision, rather than
  // spending the same ability twice or assuming the opponent passes.
  return row.score;
 };
 let best=normal,bestScore=0;
 if(current){
  const row=rows.find(x=>x.a===normal);
  if(row)bestScore=evaluate(row)??0;
  else if(!keepLock||current.to!==enemy.active)return normal;
 }
 for(const row of rows.slice(0,8)){
  if(expired())return normal;
  if(row.a===normal)continue;
  const value=evaluate(row);
  if(value!==null&&value>bestScore+5){best=row.a;bestScore=value;}
  if(bestScore>=100000)break;
 }
 return expired()?normal:best;
}

// MID-MXO7-003: compare a closing attack with one visible retreat route.
// No future opponent action is claimed known. Use the canonical end-turn
// projection, including checkup and prize resolution, rather than printed
// damage for splash attacks or an assumed successful retreat.
function choosePublicControlExit(input,normal,runtime,expired=()=>false,allowPromotionReplies=false){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(expired()||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    !legalActions.includes(normal)||!['attack_turn','end_turn','retreat'].includes(normal.type)||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active||!own.bench.length)return normal;
 const abilities=c=>runtime.record(c)?.abilities||[];
 const engine=c=>abilities(c).some(a=>a.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'&&a.plan.target==='bothWithAbility');
 const powered=c=>abilities(c).some(a=>a.plan?.mechanic==='ADRENA_BRAIN'&&!a.plan.ownRocket)&&runtime.energyUnits(c).some(u=>u.includes('悪'));
 const controlBoard=field(own).some(engine)&&field(own).some(powered);
 const opts={evaluateKnockout:true,publicEnergyMove:true};
 const attacks=legalActions.filter(a=>a.type==='attack_turn');
 const retreats=legalActions.filter(a=>a.type==='retreat');
 if(!retreats.length||attacks.length>8||retreats.length>12)return normal;
 const attackOption=(state,a)=>{
  const p=state.players.find(x=>x.id===actor);
  return runtime.pokemonActions(state,actor,id(p.active)).find(x=>x.kind==='attack'&&x.action.attackIndex===a.attackIndex&&
   (x.action.toolAttackId||null)===(a.toolAttackId||null)&&(x.action.evolutionAttackId||null)===(a.evolutionAttackId||null));
 };
 // Preserve other disruption mechanisms (e.g. item lock) and unknown
 // attack effects; this is not a blanket printed-damage override.
 const optionsFor=state=>{
  const p=state.players.find(x=>x.id===actor),out=[];
  for(const option of runtime.pokemonActions(state,actor,id(p.active))){
   if(expired()||out.length>=8)break;
   if(option.kind!=='attack'||option.requests?.some(q=>q.hiddenUntilActivation))continue;
   const plan=option.referenceEffect?.plan;
   if(!plan)continue;
   if(!option.requests?.length||plan.mechanic==='ATTACK_SPLASH_DAMAGE'&&option.requests.length===1&&option.requests[0].kind==='POKEMON'){
    const a=runtime.completeAction(state,actor,option);
    if(!runtime.preflight(state,actor,a).errors.length)out.push(a);
    // Include each visible splash target, bounded by the same menu cap.
    if(plan.mechanic==='ATTACK_SPLASH_DAMAGE')for(const c of option.requests?.[0]?.candidates||[]){
     if(expired()||out.length>=8)break;
     const target=c.instanceId||id(c);
     if(!target)continue;
     const alt={...a,targetIds:[target]};
     if(!out.some(x=>JSON.stringify(x)===JSON.stringify(alt))&&!runtime.preflight(state,actor,alt).errors.length)out.push(alt);
    }
   }
  }
  return out;
 };
 const evaluate=(state,a,payment=0)=>{
  if(expired())return null;
  const option=a.type==='attack_turn'?attackOption(state,a):null;
  const mechanic=option?.referenceEffect?.plan?.mechanic;
  if(a.type==='attack_turn'&&!mechanic)return null;
  if(a.type==='attack_turn'&&!['RETREAT_LOCK_ATTACK','VANILLA_DAMAGE','ATTACK_SPLASH_DAMAGE'].includes(mechanic))return null;
  if(a.type==='attack_turn'&&mechanic!=='ATTACK_SPLASH_DAMAGE'){
   const h=runtime.previewAIAttack(state,actor,a,opts);
   if(!h.exact||!Number.isFinite(h.damage))return null;
  }
  const end=runtime.previewAITerminal(state,actor,a,{includeReply:true,includePromotionReplies:allowPromotionReplies});
  if(expired()||!end||end.outcome==='loss'||end.outcome==='draw')return null;
  if(end.outcome==='win')return {win:true,taken:end.taken||0,damage:0,locked:false,score:100000};
  const replies=end.reply?[end.reply]:allowPromotionReplies?end.promotionReplies:null;
  if(!replies?.length)return null;
  const rows=[];
  for(const reply of replies){
  if(expired())return null;
  const p=reply.players.find(x=>x.id===actor),o=reply.players.find(x=>x.id!==actor);
  if(!p?.active||!o?.active)return null;
  const before=state.players.find(x=>x.id!==actor);
  const taken=state.players.find(x=>x.id===actor).prizes-p.prizes;
  if(taken<0||taken!==(end.taken??taken))return null;
  if(runtime.previewAIReplyThreat(reply,enemy.id,{expired,limit:12})!=='no_direct_win_found'||expired())return null;
  const damage=field(before).reduce((v,c)=>{
   const after=field(o).find(x=>id(x)===id(c));
   return v+Math.max(0,after?after.damage-c.damage:hp(c));
  },0);
  const ownLoss=enemy.prizes-o.prizes;
  if(ownLoss>0||field(own).some(c=>!field(p).some(x=>id(x)===id(c))))return null;
  const locked=controlBoard&&own.prizes>enemy.prizes&&mechanic==='RETREAT_LOCK_ATTACK'&&
   id(o.active)===id(before.active)&&o.active.referenceCannotRetreatTurn===reply.turnNumber&&
   runtime.energyUnits(o.active).length===0&&
   (runtime.record(o.active)?.attacks||[]).length>0&&
   runtime.record(o.active).attacks.every(x=>Array.isArray(x.cost)&&x.cost.length>=2&&!x.plan?.costOverride)&&
   field(p).some(powered);
  rows.push({win:false,taken,damage,locked,score:90*taken+Math.min(300,damage)*0.45-payment*12});
  }
  return rows.reduce((worst,row)=>row.score<worst.score?row:worst);
 };
 // Never displace any directly proven winning attack, even when the
 // upstream tree returned a different nonterminal action.
 for(const a of attacks){
  if(expired())return normal;
  const h=runtime.previewAIAttack(g,actor,a,opts);
  if(h.exact&&h.win)return a;
 }
 const current=normal.type==='retreat'?null:evaluate(g,normal);
 if(normal.type!=='retreat'&&!current)return normal;
 if(current?.win)return normal;
 // Outside a checkup-control deck, this supplemental rule only addresses
 // a stranded active on a pass; generic attack exchanges belong to prior work.
 if(!controlBoard&&normal.type!=='end_turn')return normal;
 let stay=current,stayAction=normal;
 if(controlBoard&&normal.type==='retreat'){
  for(const a of attacks){
   if(expired())return normal;
   const row=evaluate(g,a);
   if(row?.win)return a;
   if(row?.locked&&(!stay||row.score>stay.score)){stay=row;stayAction=a;}
  }
  if(!stay?.locked)return normal;
 }
 let best=null;
 for(const a of retreats){
  if(expired())return normal;
  const state=runtime.previewAITransition(g,actor,a,{tactical:true});
  if(!state)continue;
  for(const move of optionsFor(state)){
   if(expired())return normal;
   const row=evaluate(state,move,a.energyIds?.length||0);
   if(!row)continue;
   if(row.win)return a;
   if(stay?.locked){
    // Keep the proven lock in a losing prize race unless the attack
    // route yields at least two additional prizes now.
    if(row.taken<stay.taken+2)continue;
   }else if(row.taken<=stay.taken&&row.damage<stay.damage+100)continue;
   if(row.score>stay.score+20&&(!best||row.score>best.score))best={a,...row};
  }
 }
 if(expired())return normal;
 return best?.a||stayAction;
}

// MID-MXNXT-001: compare a legal retreat and its actually payable attack
// against the best visible direct attack. Do not relax the generic tree guard.
function choosePublicMidRetreat(input,normal,runtime,expired){
  const {observation:g,legalActions}=input,actor=g?.turnPlayer;
  if(expired()||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
     !['attack_turn','end_turn'].includes(normal?.type)||!legalActions.includes(normal)||
     Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active)return normal;
  const retreats=legalActions.filter(a=>a.type==='retreat'&&Array.isArray(a.energyIds));
  const direct=legalActions.filter(a=>a.type==='attack_turn');
  if(!retreats.length||!direct.length||direct.length>8)return normal;
  const opts={evaluateKnockout:true,publicEnergyMove:true};
  const assess=(state,move)=>{
    if(expired()||runtime.preflight(state,actor,move).errors.length)return null;
    const hit=runtime.previewAIAttack(state,actor,move,opts);
    if(!hit.exact||!Number.isFinite(hit.damage))return null;
    const proof=runtime.previewAITerminal(state,actor,move);
    if(!proof||proof.outcome==='loss'||proof.outcome==='draw')return null;
    const rival=state.players.find(p=>p.id!==actor);
    const ko=hit.damage>=hp(rival.active);
    const taken=Math.max(0,proof.taken||0,ko?(hit.prizes||0):0);
    // Count only proven additional prizes from bench effects, not guessed KOs.
    const extra=Math.max(0,(proof.taken||0)-(ko?(hit.prizes||0):0));
    const score=proof.outcome==='win'?10000:publicExchange(state,actor,{...hit,win:false},runtime,{probes:4,terminalThreats:true})+52*extra;
    return {score,taken,ko,win:proof.outcome==='win'};
  };
  let base=null, directKO=false, directTaken=0;
  for(const move of direct){
    const row=assess(g,move);
    if(!row||expired()||row.win)return normal;
    directKO=directKO||row.ko;directTaken=Math.max(directTaken,row.taken);
    if(!base||row.score>base.score)base=row;
  }
  const strategy = strategyFor(g,own,enemy,runtime,input.priorStrategy);
  const midgame = strategy.phase === 'exchange' ? midgameEvaluator(own,enemy,strategy,runtime) : null;
  let best=base.score+20,choice=normal;
  // Fixed bound: at most six legal payment/target alternatives.
  for(const a of retreats.slice(0,6)){
    if(expired())return choice;
    const state=runtime.previewAITransition(g,actor,a,{tactical:true});
    if(!state)continue;
    const active=state.players.find(p=>p.id===actor).active;
    const options=runtime.pokemonActions(state,actor,id(active)).filter(o=>o.action.type==='attack_turn').slice(0,8);
    for(const option of options){
      if(expired())return choice;
      const requests=option.requests||[];
      if(requests.length&&(option.referenceEffect?.plan?.mechanic!=='PHANTOM'||requests.some(r=>r.hiddenUntilActivation||r.key!=='allocation')))continue;
      const move=runtime.completeAction(state,actor,option);
      const row=assess(state,move);
      if(!row||expired())continue;
      if(row.win)return a;
      // A direct knockout is not traded for the same number of prizes.
      if(directKO&&row.taken<=directTaken)continue;
      const score=row.score-24*a.energyIds.length +
        (midgame && Math.abs(row.score)<500 ? midgame(state.players.find(p=>p.id===actor)) : 0);
      if(score>best&&score>-600){best=score;choice=a;}
    }
  }
  return choice;
}

// Preserve a verified item-lock attack over a retreat to an unready attacker.
function avoidRedundantControlAttachment(input,normal,runtime,expired){
 const g=input.observation,actor=g?.turnPlayer;
 if(expired()||normal?.type!=='attach_energy'||normal.target!=='active'||!input.legalActions.includes(normal)||
    !g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor),target=own?.active;
 if(!target||!enemy?.active||!own.strategyDeckProfile||own.strategyDeckProfile.size!==60)return normal;
 const record=runtime.record(target),energy=own.hand[normal.cardIndex];
 if(!record||retreatCostOf(target,runtime)!==0||record.abilities?.length||!record.attacks?.length||
    !record.attacks.every(a=>a.cost?.length===0&&a.plan?.mechanic==='ITEM_LOCK')||
    own.strategyDeckProfile.evolutionLines?.[target.species||target.name]||
    energy?.kind!=='energy'||energy.isSpecial||energy.special||energy.cardType==='SPECIAL_ENERGY')return normal;
 // Unknown or shared energy routes are not redundant. Do not spend the
 // resource merely because manual attachment is still legal.
 if([...field(own),...own.hand].some(c=>{
   const r=runtime.record(c);
   return [r?.mainPlan,...(r?.attacks||[]).map(a=>a.plan),...(r?.abilities||[]).map(a=>a.plan)].some(p=>p?.commands?.includes('MOVE_ENERGY'));
 }))return normal;
 const lock=input.legalActions.find(a=>a.type==='attack_turn'&&!a.toolAttackId&&!a.evolutionAttackId&&record.attacks[a.attackIndex]?.plan?.mechanic==='ITEM_LOCK');
 if(!lock)return normal;
 const proof=runtime.previewAITerminal(g,actor,lock,{includeReply:true});
 if(!proof||expired()||proof.outcome==='loss'||proof.outcome==='draw')return normal;
 if(proof.outcome==='win')return lock;
 if(!proof.reply||!proof.reply.referenceItemLock?.some(x=>x.playerId===enemy.id&&x.turnNumber===proof.reply.turnNumber))return normal;
 if(runtime.previewAIReplyThreat(proof.reply,enemy.id,{expired,limit:24})!=='no_direct_win_found'||expired())return normal;
 // Other development choices were already compared by the normal policy.
 // Preserve a safe attack if this selected attachment has no proven purpose.
 return lock;
}

function preserveItemLockAttack(input,normal,runtime,expired){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(expired()||normal?.type!=='retreat'||!legalActions.includes(normal)||!g?.referenceEffectValidation||
    g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active)return normal;
 const lock=legalActions.find(a=>a.type==='attack_turn'&&!a.toolAttackId&&!a.evolutionAttackId&&
   LOCK_ATTACK_VALUE[runtime.record(own.active)?.attacks?.[a.attackIndex]?.plan?.mechanic]);
 if(!lock)return normal;
 const next=runtime.previewAITransition(g,actor,normal,{tactical:true});
 if(!next||expired())return normal;
 const active=next.players.find(p=>p.id===actor)?.active;
 if(!active)return normal;
 const mechanic=runtime.record(own.active)?.attacks?.[lock.attackIndex]?.plan?.mechanic;
 let lockTaken=0;
 if(mechanic==='ITEM_LOCK'){
  const proof=runtime.previewAITerminal(g,actor,lock,{includeReply:true});
  if(expired()||!proof||proof.outcome==='loss'||proof.outcome==='draw')return normal;
  if(proof.outcome==='win')return lock;
  if(!proof.reply||!proof.reply.referenceItemLock?.some(x=>x.playerId===enemy.id&&x.turnNumber===proof.reply.turnNumber))return normal;
  // Only a proven direct win in the reply abandons the lock; an exhausted
  // proof budget ('unknown') is not evidence of danger.
  if(runtime.previewAIReplyThreat(proof.reply,enemy.id,{expired,limit:24})==='win'||expired())return normal;
  lockTaken=proof.taken||0;
 }
 const lockHit=runtime.previewAIAttack(g,actor,lock,{evaluateKnockout:true});
 if(!lockHit?.exact)return normal;
 // A legal attack is not necessarily a strategic reason to abandon control.
 // Compare full exchange values (damage, prizes, the public reply, bench
 // counters and the lock itself) instead of raw damage: promoting a main
 // attacker that cannot yet pay its main attack only buys a small attack,
 // which rarely repays losing a turn of disruption.
 const lockScore=exchangeWithPlan(g,actor,lockHit,lock,runtime,{probes:5,terminalThreats:true});
 const payment=(normal.energyIds||[]).length*24;
 const options=runtime.pokemonActions(next,actor,id(active));
 for(const o of options){
  if(expired())return normal;
  if(o.kind!=='attack'||o.action.type!=='attack_turn')continue;
  if(!o.requests?.length&&runtime.preflight(next,actor,o.action).errors.length)continue;
  // The damage preview does not verify energy payment for every mechanic;
  // an attack the promoted Pokemon cannot pay must not beat the lock.
  const promotedAttack=runtime.record(active)?.attacks?.[o.action.attackIndex];
  if(!promotedAttack||!Array.isArray(promotedAttack.cost)||attackMissing(promotedAttack.cost,runtime.energyUnits(active))>0)continue;
  let hit=runtime.previewAIAttack(next,actor,o.action,{evaluateKnockout:true});
  if(o.requests?.length&&(!hit||!hit.exact)){
   // Selection attacks (counter allocation) preview as unknown; estimate
   // from printed damage so a ready main attack still beats the lock.
   const attack=runtime.record(active)?.attacks?.[o.action.attackIndex];
   if(!attack||!Array.isArray(attack.cost)||attackMissing(attack.cost,runtime.energyUnits(active))>0)continue;
   const estimate=boardDamageEstimate(next.players.find(p=>p.id===actor),next.players.find(p=>p.id!==actor),active,attack,runtime);
   if(!estimate.damage)continue;
   let damage=estimateDamageAgainst(next,active,enemy.active,attack,estimate.damage,runtime);
   hit={damage,exact:estimate.kind==='fixed'&&!(attack.text||'').includes('コイン'),prizes:damage>=hp(enemy.active)?prizes(enemy.active):0};
  }
  const result=runtime.previewAITerminal(next,actor,o.action);
  if(!hit?.exact)return normal;
  // A missing terminal proof is unknown, not a reason to abandon the lock:
  // fall through to the exchange comparison below.
  if(result?.outcome==='win')return normal;
  if(result?.outcome==='loss'||result?.outcome==='draw')continue;
  if((result?.taken||0)>lockTaken)return normal;
  const score=exchangeWithPlan(next,actor,hit,o.action,runtime,{probes:5,terminalThreats:true})-payment;
  if(score>lockScore+12)return normal;
 }
 return lock;
}


// For fixed public splash attacks, the scalar attack preview can be unknown
// even though the canonical terminal transition can prove the outcome.
// Only redirect an existing bench attachment of the SAME basic energy to a
// newly usable counter-transfer role, without sacrificing a payable attack.
function preservePublicSplashRoleAttachment(input,normal,runtime,expired){
 const {observation:g,legalActions}=input,actor=g?.turnPlayer;
 if(expired()||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    normal?.type!=='attach_energy'||normal.target==='active'||!legalActions.includes(normal)||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 const old=own?.bench[normal.target],energy=own?.hand[normal.cardIndex];
 if(!old||!own.active||!enemy?.active||own.prizes<=2||enemy.prizes<=2||!energy||energy.kind!=='energy'||
    energy.isSpecial||energy.special||energy.cardType==='SPECIAL_ENERGY')return normal;
 const record=runtime.record(old),units=runtime.energyUnits(old);
 if(!record||record.abilities?.length||!record.facts?.basic||!units.length||
    units.length<retreatCostOf(old,runtime)||
    !record.attacks?.length||record.attacks.some(m=>!['VANILLA_DAMAGE','RETREAT_LOCK_ATTACK'].includes(m.plan?.mechanic)))return normal;
 const payable=(cost,pool)=>{
  if(!Array.isArray(cost)||cost.length>4)return false;
  const typed=cost.filter(t=>!colorless(t));
  const match=(i,left)=>i===typed.length?left.length>=cost.length-typed.length:
    left.some((u,j)=>u.includes(typed[i])&&match(i+1,left.filter((_,k)=>j!==k)));
  return match(0,pool);
 };
 const added=runtime.energyUnits({...old,energyCards:[...(old.energyCards||[]),energy]});
 if(!record.attacks.some(m=>payable(m.cost,units))||
    record.attacks.some(m=>!payable(m.cost,units)&&payable(m.cost,added))||
    own.strategyDeckProfile?.evolutionLines?.[old.species||old.name]||
    own.hand.some(c=>c.evolvesFrom===(old.species||old.name)))return normal;
 const direct=legalActions.filter(a=>a.type==='attack_turn');
 if(!direct.length||direct.length>8||!direct.every(a=>{
   const plan=runtime.record(own.active)?.attacks?.[a.attackIndex]?.plan;
   return plan?.mechanic==='ATTACK_SPLASH_DAMAGE'&&plan.commands?.join(',')==='DAMAGE'&&!a.referenceTrainerCoinStart;
 }))return normal;
 if(!direct.some(a=>!runtime.previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true}).exact))return normal;
 const before=runtime.previewAITransition(g,actor,normal,{tactical:true});
 if(!before||expired())return normal;
 const results=direct.map(a=>runtime.previewAITerminal(before,actor,a,{includeReply:true}));
 if(expired()||results.some(r=>!r||r.outcome))return normal;
 for(const a of legalActions.filter(a=>a.type==='attach_energy'&&a.target!=='active'&&a!==normal&&a.cardIndex===normal.cardIndex).slice(0,5)){
   if(expired())return normal;
   const target=own.bench[a.target];
   if(!target)continue;
   const gain=roleAttachmentGain(g,own,enemy,a,target,energy,runtime,expired);
   if(gain!==90&&gain!==100)continue;
   const next=runtime.previewAITransition(g,actor,a,{tactical:true});
   if(!next||runtime.publicCounterTransferReady(g,actor,id(target)))continue;
   if(gain===100&&!runtime.publicCounterTransferReady(next,actor,id(target)))continue;
   if(gain===90&&runtime.publicCounterTransferReady(next,actor,id(target)))continue;
   let safe=true;
   for(let i=0;i<direct.length;i++){
     if(expired())return normal;
     const move=direct[i],pre=runtime.preflight(next,actor,move);
     const hit=runtime.previewAITerminal(next,actor,move,{includeReply:true}),base=results[i];
     if(!pre.handled||pre.errors.length||!hit||hit.outcome!==base.outcome||hit.taken!==base.taken||hit.knockouts!==base.knockouts||Boolean(hit.reply)!==Boolean(base.reply)){safe=false;break;}
     if(gain===90&&(!hit.reply||!futureCounterReadyAfterPublicReply(hit.reply,actor,id(target),runtime,expired))){safe=false;break;}
     if(hit.reply){
       const shape=x=>x.players.map(p=>[p.id,p.prizes,field(p).map(c=>[id(c),c.damage,c.hp])]);
       if(JSON.stringify(shape(hit.reply))!==JSON.stringify(shape(base.reply))||
          runtime.previewAIReplyThreat(hit.reply,enemy.id,{expired})!=='no_direct_win_found'){safe=false;break;}
     }
   }
   if(safe&&!expired())return a;
 }
 return normal;
}

// Estimate prize clocks only after resolving both attacks and the intervening
// turn. Printed damage determines turns to KO, never a direct score bonus.
function raceSide(side,rival,runtime){
  let next=8,force=0;
  for(const card of field(side)){
    const units=resolvedUnits(card,runtime);
    let delay=6;
    for(const move of card.attacks||[]){
      const {damage}=boardDamageEstimate(side,rival,card,move,runtime);
      if(!(damage>0))continue;
      const wait=Math.max(0,attackMissing(move.cost||[],units)-1);
      delay=Math.min(delay,wait);
      next=Math.min(next,wait+Math.ceil(hp(rival.active)/damage)+Number(card!==side.active));
    }
    force+=1/(1+delay)+.25*(card.stage||0)+.3*Number(!!card.abilities?.length);
  }
  const turns=next+Math.ceil(Math.max(0,side.prizes-prizes(rival.active))/2);
  const reserves=side.hand.reduce((sum,c)=>sum+(c.kind==='energy'||c.evolvesFrom||c.cardType==='SUPPORTER'?2:1),0)
    +field(side).reduce((sum,c)=>sum+(c.energyCards?.length||0)*2,0);
  return {turns,next,force,reserves};
}
function raceOutcome(game,seat,runtime){
  const me=game.players.find(p=>p.id===seat),opp=game.players.find(p=>p.id!==seat);
  const terminal=game.status==='finished';
  const a=terminal?null:raceSide(me,opp,runtime),b=terminal?null:raceSide(opp,me,runtime);
  return {
    result:terminal?(game.winner==null?0:game.winner===seat?1:-1):0,
    prizes:opp.prizes-me.prizes,
    clock:terminal?0:a.turns<b.turns?1:-1, // opponent moves next
    turns:terminal?0:b.turns-a.turns,
    nextPrize:terminal?0:b.next-a.next,
    development:terminal?0:a.force-b.force,
    resources:terminal?0:a.reserves-b.reserves
  };
}
function raceValue(v){
  return 10000*v.result+32*v.prizes+18*v.clock+6*v.turns+4*v.nextPrize+5*v.development+v.resources;
}

// One comparison window per turn, including aborted searches. Wait until
// an attack or a development decision is available. Reserve 5s for later moves.
// Per the owner's 2026-12-28 specification the Pro may think 15-20s per turn:
// the cumulative turn frame is 20s and the window may use up to 14s of it, so
// a window turn totals roughly 15-20s including the probe and later moves.
chooseTeacherProCandidate.windowFor=function(g,actions,spent,menuMs,last){
  const remaining=Math.max(0,20000-spent);
  const eligible=g.referenceEffectValidation&&!g.pendingPrizeSelection&&!g.pendingReferenceChoice&&
    last!==g.turnNumber&&actions.length>1&&menuMs<=600&&
    actions.some(a=>['attack_turn','attach_energy','evolve'].includes(a.type));
  const cap=Math.min(14000,14800-menuMs,remaining-5000);
  const compare=!!eligible&&cap>=1800;
  return {compare,ms:Math.max(0,Math.min(remaining,14800-menuMs,compare?cap:950))};
};

// Stable public board instance tag for diagnostics, without logging raw IDs.
function investmentTag(card){
  if(!id(card))return;
  let hash=0;
  for(const ch of String(id(card)))hash=(Math.imul(hash,31)+ch.charCodeAt(0))>>>0;
  return hash.toString(36);
}
function investmentTarget(own,a){
  if(a.type==='evolve')return field(own).find(c=>id(c)===a.targetInstanceId);
  if(a.type==='attach_energy')return a.target==='active'?own.active:own.bench[a.target];
}
chooseTeacherProCandidate.remember=function(g,action,receipt,prior){
  const own=g.players.find(p=>p.id===g.turnPlayer);
  if(g.pendingPrizeSelection||g.pendingReferenceChoice||!own)return {intent:prior};
  const investment=investmentTag(investmentTarget(own,action));
  const live=prior?.target&&field(own).some(c=>investmentTag(c)===prior.target);
  const route=receipt.route||(live||!prior?.target?prior?.route:undefined);
  const target=receipt.route?investment:live?prior.target:undefined;
  const plan=receipt.strategy?.plan;
  const destination=(receipt.route?plan?.[route]?.destination:live&&prior.destination)||
    plan?.primary?.destination||(live||!prior?.target?prior?.destination:undefined);
  return {investment,reinvested:!!investment&&investment===prior?.lastInvestment,
    intent:{destination,route,target,lastInvestment:investment||prior?.lastInvestment}};
};

// Private, offline teacher only. Rebuild every continuation from the gateway's
// current legal menu. Only action kinds and public route labels leave the tree.
chooseTeacherProCandidate.compareLines=function(root,input,incumbent,expired){
  if(expired()||root.pendingPrizeSelection||root.pendingReferenceChoice||root.onlineSeatSymmetric)return;
  const g=input.observation,seat=g.turnPlayer,runtime=require('./pokeca_reference_effect_runtime');
  const own=g.players.find(p=>p.id===seat),enemy=g.players.find(p=>p.id!==seat);
  const strategy=strategyFor(g,own,enemy,runtime,input.priorStrategy);
  function kind(a){
    if(a.type==='attach_energy'||a.type==='evolve'){
      const target=investmentTarget(own,a);
      if(target&&id(target)===strategy.plan?.backup?.targetId)return 'backup';
      if(target&&id(target)===strategy.plan?.primary?.targetId)return 'primary';
      return 'develop';
    }
    if(a.type==='attack_turn')return 'pressure';
    if(a.type==='retreat')return 'switch';
    if(a.type==='end_turn')return 'conserve';
    return a.type;
  }
  const roots=[incumbent],seen=new Set([kind(incumbent)]);
  const ranked=input.legalActions.filter(a=>a!==incumbent&&a.type!=='end_turn').map(a=>({
    a,rank:a.type==='attack_turn'?150:preparationRank(g,own,enemy,a,strategy,runtime)
  })).sort((x,y)=>y.rank-x.rank);
  for(const {a,rank} of ranked){
    if(rank<=0||seen.has(kind(a)))continue;
    roots.push(a);seen.add(kind(a));
    if(roots.length===2)break;
  }
  if(roots.length<2)return;
  const {teacherMenu}=require('./pokeca_ai_port');
  const {executeCanonicalAction}=require('./pokeca_canonical_controller');
  const menu=teacherMenu(root,seat);
  const lines=[];
  for(const first of roots){
    if(expired())break;
    let game=JSON.parse(JSON.stringify(root));
    game.referenceRngState=(0x41bc67^g.turnNumber)>>>0;
    const steps=[[],[],[]];
    let complete=false;
    // Snapshot the position at every depth so a line that runs out of
    // time can still be compared: level 1 = the first action resolved,
    // 2 = my turn over, 3 = the opponent's turn over, 4 = the final
    // position of a completed line. Both lines are always read with the
    // same ruler, at the deepest level they share.
    const marks=new Map();
    let lastPhase=0;
    const snapshot=level=>{
      const outcome=raceOutcome(game,seat,runtime);
      marks.set(level,{outcome,value:raceValue(outcome)});
    };
    for(let i=0;i<27&&!expired();i++){
      const phase=game.turnNumber-g.turnNumber;
      if(phase>2){complete=true;break;}
      if(phase>lastPhase){snapshot(lastPhase+2);lastPhase=phase;}
      const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
      const q=i===0?menu:teacherMenu(game,actor);
      if(!q.legalActions.length||expired())break;
      const a=i===0?first:q.legalActions.length===1?q.legalActions[0]:
        chooseTacticalCandidate({observation:q.observation,legalActions:q.legalActions});
      const action=q.choices.get(JSON.stringify(a))?.action;
      if(!action||!executeCanonicalAction(game,actor,action).ok)break;
      steps[phase].push(a.type);
      if(i===0)snapshot(1);
      if(game.status==='finished'||game.turnNumber>g.turnNumber+2){complete=true;break;}
    }
    if(complete)snapshot(4);
    lines.push({first,kind:kind(first),steps,complete,marks});
    if(!marks.size)return;
  }
  if(lines.length<2)return;
  const shared=[...lines[0].marks.keys()].filter(level=>lines[1].marks.has(level));
  if(!shared.length)return;
  const level=Math.max(...shared);
  const partial=level<4;
  for(const line of lines){
    const mark=line.marks.get(level);
    line.outcome=mark.outcome;line.value=mark.value;
  }
  const prior=input.priorStrategy;
  // An action kind alone (e.g. attack) does not identify the same line.
  // Keep the public choice on ties. A live investment raises the cost of
  // leaving its target, but cannot force a repeat investment by itself.
  const [anchor,alternative]=lines;
  const follows=line=>prior?.target?investmentTag(investmentTarget(own,line.first))===prior.target:
    !!prior?.route&&line.kind===prior.route;
  const switching=follows(anchor)&&!follows(alternative);
  const closes=alternative.first.type==='attack_turn'&&anchor.first.type!=='attack_turn';
  const baseMargin=(alternative.kind==='backup'||closes?64:32)+(switching?32:0);
  // A partial comparison reads the position before the lines have played
  // out, so it must clear a higher bar before it may overturn the choice.
  const margin=partial?Math.max(baseMargin,96):baseMargin;
  const gain=alternative.value-anchor.value;
  const best=gain>=margin?alternative:anchor;
  const rejected=lines.filter(l=>l!==best).map(line=>{
    if(line.value>best.value)return {kind:line.kind,steps:line.steps,reason:'continuity_margin'};
    const reason=Object.keys(best.outcome).find(k=>best.outcome[k]>line.outcome[k])||'tie';
    return {kind:line.kind,steps:line.steps,reason};
  });
  const reason='teacher_race';
  return {action:best.first,reason,privateEvaluated:true,strategy:strategicDecisionSummary(input,best.first,runtime,reason),
    route:best.kind,gain,margin,partial,phase:level,retained:follows(best),steps:best.steps,rejected,opponentPlayed:lines.some(l=>l.steps[1].length>0)};
};

function chooseTeacherProCandidate(input,options){
  input=planForPlay(input);
  const previous=decisionStrategies,oldRuntime=standardRuntime;
  // Cache previews for this decision only. No standard win-line weights.
  decisionStrategies=new WeakMap();
  standardRuntime=previewScope(require('./pokeca_reference_effect_runtime'));
  const trace={status:'before_tree',transitions:0,maxDepth:0};
  let last;
  try{
    const result=teacherDecision(filterAttachments(input,standardRuntime),{...options,onProgress:(action,detail)=>{
      last={action,detail};
      options.onProgress(action,{...detail,search:{...trace}});
    }},trace);
    if(last?.action===result&&trace.status!=='before_tree')
      options.onProgress(result,{...last.detail,search:{...trace}});
    return result;
  }finally{decisionStrategies=previous;standardRuntime=oldRuntime;}
}

function teacherDecision(input,{expired,onProgress,onEvaluate},trace){
  // Leave room for a synchronous preview to return and the final safety
  // comparison to run before the Worker discards a late decision.
  const clock=()=>typeof performance!=='undefined'?performance.now():Date.now();
  const safetyDeadline=expired, started=clock();
  const publish=onProgress;
  onProgress=(action,detail)=>{
    try{const receipt=strategicDecisionSummary(input,action,standardRuntime,detail?.reason);
      if(receipt){strategicReceipts.set(action,receipt);detail={...detail,strategy:receipt};}
    }catch{}
    publish(action,detail);
  };
  const runtime=standardRuntime;
  input=holdCounterEvolution(protectEvolutionAcceleration(conserveSearchBench(holdPrematureSelfKO(avoidLastPokemonSelfKO(input,runtime),runtime),runtime),runtime),runtime);
  // Mandatory bounded direct-win check before the optional search deadline.
  // Use only the public legal menu and canonical terminal proof; never guess a win.
  const direct=input.legalActions.filter(a=>a.type==='attack_turn').slice(0,8);
  const proven=require('./pokeca_ai_port').publicTerminalSafety(input.observation,input.observation.turnPlayer,direct);
  if(proven.win){onProgress(proven.win,{reason:'public_terminal_win',transitions:0,depth:0});return proven.win;}
  input=conserveProtectionBench(input,runtime);
  const ending=input.legalActions.find(a=>a.type==='attack_turn')||input.legalActions.find(a=>a.type==='end_turn');
  const earlyAcceleration=chooseFreeAccelerationBeforeClosing(input,ending,runtime,expired);
  if(earlyAcceleration!==ending){onProgress(earlyAcceleration,{reason:'free_acceleration_before_closing',transitions:0,depth:0});return earlyAcceleration;}
  // Bound follow-up simulations after ranking every first move. Publish
  // that ranking before the outer deadline can force an unplanned pass.
  const rankingDeadline=()=>safetyDeadline()||clock()-started>=610;
  const normal=preserveItemLockAttack(input,chooseStrategicCandidate(input,true,rankingDeadline),runtime,expired);
  const urgent=input.observation.players.some(p=>p.prizes<=2||!p.bench?.length);
  expired=()=>safetyDeadline()||(!urgent&&clock()-started>=830);
  onProgress(normal,{reason:'public_strategy',transitions:0,depth:0});
  if(normal?.type==='retreat'&&publicMultiPrizeReplyWindow(input.observation,input.observation.turnPlayer,runtime)){
    const guarded=choosePublicNextTurnSafety(input,normal,runtime,safetyDeadline,trace);
    if(guarded!==normal){
      onProgress(guarded,{reason:'public_next_turn_loss_avoidance',transitions:trace.transitions,depth:1});
      return guarded;
    }
  }
  if(normal?.type==='use_ability'&&expiringEntryAbility(input.observation,
    input.observation.players.find(p=>p.id===input.observation.turnPlayer),[normal],runtime))return normal;
  if(normal?.type==='evolve'&&evolveActiveBeforeAttack(input.observation,
    input.observation.players.find(p=>p.id===input.observation.turnPlayer),
    input.observation.players.find(p=>p.id!==input.observation.turnPlayer),[normal],runtime))return normal;
  if(safetyDeadline())return normal;
  // A publicly proven loss takes precedence over optional draw/development.
  // Reuse the canonical reply search, including preparation -> attack/pass.
  const opponent=input.observation.players.find(p=>p.id!==input.observation.turnPlayer);
  if(opponent&&publicMultiPrizeReplyWindow(input.observation,input.observation.turnPlayer,runtime)&&['attack_turn','end_turn'].includes(normal?.type)){
    const escape=choosePublicNextTurnSafety(input,normal,runtime,safetyDeadline,trace);
    if(escape!==normal&&trace.escape){
      onProgress(escape,{reason:'teacher_tree',transitions:trace.transitions,depth:1});
      return escape;
    }
  }
  const freeAcceleration=chooseFreeAccelerationBeforeClosing(input,normal,runtime,expired);
  if(freeAcceleration!==normal){onProgress(freeAcceleration,{reason:'free_acceleration_before_closing',transitions:0,depth:0});return freeAcceleration;}
  const expiring=chooseExpiringEvolutionAcceleration(input,normal,runtime,expired);
  if(expiring!==normal){onProgress(expiring,{reason:'expiring_evolution_acceleration',transitions:0,depth:0});return expiring;}
  // Evaluate free development searches before a non-winning attack or pass.
  const g=input.observation,actor=g.turnPlayer;
  if(!g.pendingReferenceChoice&&!g.pendingPrizeSelection&&!Object.hasOwn(g,'referenceRngState')&&
     !g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile))&&
     ['attack_turn','end_turn'].includes(normal?.type)){
    const own=g.players.find(p=>p.id===actor),rival=g.players.find(p=>p.id!==actor);
    const plan=runtime.record(g.stadium)?.mainPlan;
    const search=input.legalActions.find(a=>a.type==='use_stadium'&&a.sourceInstanceId===id(g.stadium));
    if(search&&own?.active&&rival?.active&&own.prizes>2&&rival.prizes>2&&own.deckCount>2&&
       plan?.mechanic==='STADIUM_ACTIVE'&&plan.mode==='marnieSearch'&&!plan.endTurn&&
       plan.commands?.every(c=>['SEARCH_DECK','REVEAL','ADD_TO_HAND','SHUFFLE_DECK'].includes(c))&&
       field(own).some(c=>c.stage<2&&own.strategyDeckProfile?.evolutionLines?.[c.species||c.name]>own.discard.filter(d=>d.evolvesFrom===(c.species||c.name)).length&&
         !own.hand.some(h=>h.evolvesFrom===(c.species||c.name)))){
      const hit=normal.type==='attack_turn'?runtime.previewAIAttack(g,actor,normal,{evaluateKnockout:true}):null;
      if(!expired()&&(!hit||hit.exact&&!hit.win)){
        onProgress(search,{reason:'free_stadium_development',transitions:0,depth:0});
        return search;
      }
    }
  }
  const beforeEvolution=chooseBeforeEvolutionDraw(input,normal,runtime,expired);
  if(beforeEvolution!==normal){onProgress(beforeEvolution,{reason:'draw_before_evolution',transitions:0,depth:0});return beforeEvolution;}
  const information=chooseFreeDrawBeforeSpend(input,normal,runtime);
  if(information!==normal){
    onProgress(information,{reason:'free_information_before_spending',transitions:0,depth:0});
    return information;
  }
  const prepared=chooseMainAttackAttachment(input,normal,runtime,expired);
  if(prepared!==normal)onProgress(prepared,{reason:'typed_main_attack_development',transitions:0,depth:0});
  if(!expired()&&prepared?.type==='attach_energy'){
    const first=chooseFreeDrawBeforeSpend(input,prepared,runtime);
    if(first!==prepared){
      onProgress(first,{reason:'early_recon_before_attachment',transitions:0,depth:0});
      return first;
    }
  }
  const mid=choosePublicMidRetreat(input,prepared,runtime,expired);
  if(mid!==prepared)onProgress(mid,{reason:'public_mid_retreat',transitions:0,depth:0});
  const until=clock()+450;
  const selected=chooseTreeCandidate(input,mid,runtime,{expired:()=>expired()||clock()>=until,evaluate:weightedEvaluator(input.observation,runtime),onProgress,onEvaluate,trace});
  const recon=chooseReconBeforeClosing(input,selected,runtime,expired);
  if(recon!==selected)onProgress(recon,{reason:'free_recon_before_closing',transitions:0,depth:0});
  const counter=choosePublicCounterBeforeAttack(input,recon,runtime,expired);
  if(counter!==recon)onProgress(counter,{reason:'public_counter_before_attack',transitions:0,depth:0});
  const engineCounter=choosePublicCounterEngine(input,recon,counter,runtime,expired);
  if(engineCounter!==counter)onProgress(engineCounter,{reason:'public_counter_engine',transitions:0,depth:0});
  const control=choosePublicControlRoute(input,engineCounter,runtime,expired);
  if(control!==engineCounter)onProgress(control,{reason:'public_control_route',transitions:0,depth:0});
  const exit=choosePublicControlExit(input,control,runtime,expired);
  if(exit!==control)onProgress(exit,{reason:'public_control_exit',transitions:0,depth:0});
  const sheltered=chooseProtectionRetreat(input,exit,runtime,expired);
  if(sheltered!==exit)onProgress(sheltered,{reason:'protection_role_retreat',transitions:0,depth:0});
  const preserved=preserveItemLockAttack(input,sheltered,runtime,expired);
  if(preserved!==sheltered)onProgress(preserved,{reason:'public_item_lock_preservation',transitions:0,depth:0});
  const role=preservePublicSplashRoleAttachment(input,preserved,runtime,expired);
  if(role!==preserved)onProgress(role,{reason:'public_splash_role_attachment',transitions:0,depth:0});
  const conserved=avoidRedundantControlAttachment(input,role,runtime,expired);
  if(conserved!==role)onProgress(conserved,{reason:'avoid_redundant_control_attachment',transitions:0,depth:0});
  const allocated=chooseCounterAllocation(input,conserved,runtime,expired);
  if(allocated!==conserved)onProgress(allocated,{reason:'counter_allocation_choice',transitions:0,depth:0});
  const discardAcceleration=chooseDiscardAccelerationBeforeClosing(input,allocated,runtime,safetyDeadline);
  if(discardAcceleration!==allocated)onProgress(discardAcceleration,{reason:'discard_typed_acceleration',transitions:0,depth:0});
  const safe=choosePublicNextTurnSafety(input,discardAcceleration,runtime,safetyDeadline);
  if(safe!==discardAcceleration)onProgress(safe,{reason:'public_next_turn_loss_avoidance',transitions:0,depth:0});
  return safe;
}

// The species set of the evolution line containing n: the closure of
// the stage links (name/from) in the given routes. A field stack at
// any stage of the line counts as that line being deployed, so a
// completed line's Basic is never priced as an undeployed first body.
function evolutionLineSet(routes, n) {
 const set = new Set([n]); let grew = true;
 while (grew) { grew = false;
  for (const r of routes || []) {
   if (r.from && set.has(r.name) && !set.has(r.from)) { set.add(r.from); grew = true; }
   if (r.from && set.has(r.from) && !set.has(r.name)) { set.add(r.name); grew = true; }
  } }
 return set;
}

// Called privately during action completion. Only eligible unordered candidates
// enter this scorer. Never serialize the pool or its scores into policy input.
function rankSearchPool(pool, field, held, profile, {record, energyUnits, space, turn, bench, stadium, foes, supporterPlayableThisTurn, deckCount}) {
 const name=c=>c.species||c.name;
 const routes=profile.attackRoutes||[];
 const follows=(line,n)=>line.name===n||line.from===n||
   routes.some(mid=>mid.from===n&&mid.name===line.from);
 const plans=c=>[...(record(c)?.abilities||c.abilities||[]),...(record(c)?.attacks||c.attacks||[])].map(a=>a.plan).filter(Boolean);
 const draw=c=>plans(c).some(p=>p.commands?.includes('DRAW')||/RECON|DRAW/.test(p.mechanic));
 const control=c=>plans(c).some(p=>/LOCK|DISRUPT|PREVENT_ITEM/.test(p.mechanic));
 // A draw attack spends the attack/turn: it is not a working draw
 // engine and must not suppress the search for a development Supporter.
 // A Supporter already in hand that really draws also fills that need.
 const turnDraw=c=>(record(c)?.abilities||c.abilities||[]).some(a=>
  a.plan?.commands?.includes('DRAW')||/RECON|DRAW/.test(a.plan?.mechanic||''));
 const heldDraw=c=>turnDraw(c)||c.kind!=='pokemon'&&record(c)?.mainPlan?.commands?.includes('DRAW');
 const needDraw=!field.some(turnDraw)&&!held.some(heldDraw);
 const needControl=!field.some(control)&&!held.some(control);
 // A Supporter candidate (by card category, never by name) whose
 // first playable turn is next turn: the search that fetches it
 // spent this turn's Supporter play itself, or the slot was
 // already used. Callers report the slot through
 // supporterPlayableThisTurn; deck-top placements always land on
 // the delayed side (the card is a future draw, never playable
 // this turn). Callers that do not report it keep the historical
 // behavior exactly.
 const isSupporter=c=>c.cardType==='SUPPORTER'||record(c)?.category==='supporter';
 const delayed=c=>supporterPlayableThisTurn===false&&isSupporter(c);
 // Next-turn form of the draw need: judged on the hand as it will
 // stand next turn. A hand that is already sufficient (more than
 // five cards, the same line the development judgments use) is
 // not expected to need a draw Supporter next turn.
 const needDrawNext=needDraw&&held.length<=5;
 const energy=new Map();
 let maxShortage=0;
 for(const mon of field){
  const units=energyUnits(mon);
  for(const line of routes){
   if(!follows(line,name(mon)))continue;
   for(const attack of line.attacks||[]){
    const available=units.concat(held.filter(c=>c.kind==='energy').map(c=>[c.energyType]));
    const missing=[];
    for(const t of attack.cost.filter(t=>!colorless(t))){
     const i=available.findIndex(u=>u.includes(t));
     if(i<0)missing.push(t);else available.splice(i,1);
    }
    // The deepest unit shortage any route on the field has: a
    // shortage of two or more cannot be closed by next turn's
    // single hand attachment alone, which is what the delayed
    // Supporter checks below use.
    const shortage=attackMissing(attack.cost,units.concat(held.filter(c=>c.kind==='energy').map(c=>[c.energyType])));
    if(shortage>maxShortage)maxShortage=shortage;
    for(const t of missing)energy.set(t,Math.max(energy.get(t)||0,
      80+Math.min(30,attack.damage/10)+units.length*4-missing.length*5+(line.name===name(mon)?12:0)));
   }
  }
 }
 // A gust (FORCE_SWITCH) Trainer is worth fetching ahead of time only
 // when the opponent's Bench already holds the concrete target it
 // would be fetched for: a Pokemon an attack route of ours can knock
 // out for Prizes once the route is ready, or a grown main attacker
 // (two or more Prizes, a 120+ damage print) worth dragging out
 // before it is finished. The value is the target's, not the card's:
 // with no such target the card earns no more than any other Trainer,
 // so a strong card is never fetched merely for being strong
 // (playtest rule, 2026-12-22). Holding a gust card already earns no
 // second copy a pre-fetch value either.
 // Evolution lines and their top damage, for the line-start
 // judgment in the Pokemon branch below: a line is the closure of
 // the stage links (name/from) in the deck's attack routes, and its
 // top damage is the strongest attack printed anywhere in it.
 const lineSet = n => evolutionLineSet(routes, n);
 const lineTop = n => { const set = lineSet(n);
   return Math.max(0, ...routes.filter(r => set.has(r.name))
     .flatMap(r => r.attacks || []).map(a => a.damage || 0)); };
 const strongestTop = Math.max(0, ...routes.map(r => lineTop(r.name)));
 const foeBench=(foes||[]).slice(1);
 const holdsGust=held.some(c=>(record(c)?.mainPlan?.commands||[]).includes('FORCE_SWITCH'));
 let gustFetch=0;
 if(foeBench.length&&!holdsGust){
  // The damage a pre-fetched gust can convert is not the line's
  // top print. It is the damage of a route that can actually
  // attack by the first turn the fetched card can be played.
  // That turn is computed from the search source and the
  // Supporter slot (supporterPlayableThisTurn): this turn when
  // the slot is still open for the fetched card, next turn when
  // the search itself spent the slot or the slot was already
  // used. Callers that do not report the slot keep the
  // historical next-turn premise.
  // A route counts only when a Pokemon of its line stands on the
  // field and is ready now, or can be ready by then from hand and
  // field resources alone: at most one evolution step away with
  // that evolution card in hand, and at most one Energy short of
  // the attack's cost (one hand attachment covers one more unit).
  // A Basic that merely starts the line earns nothing here:
  // pricing the finisher by paper damage ranked it first in
  // almost every search while the attacker was nowhere near
  // ready, and the fetched card usually went unplayed
  // (playtest diagnosis, 2026-12-29).
  const playableOffset=supporterPlayableThisTurn===undefined?1:(supporterPlayableThisTurn?0:1);
  const heldEnergy=held.filter(c=>c.kind==='energy').map(c=>[c.energyType]);
  const stageChain=(fromSpecies,toSpecies)=>{
   if(fromSpecies===toSpecies)return [];
   const chain=[];let cur=toSpecies;const seen=new Set();
   while(cur&&cur!==fromSpecies&&!seen.has(cur)){
    seen.add(cur);
    const link=routes.find(r=>r.name===cur);
    if(!link?.from)return null;
    chain.unshift(link.name);cur=link.from;
   }
   return cur===fromSpecies?chain:null;
  };
  const readyDamage=Math.max(0,...field.flatMap(mon=>{
   const units=energyUnits(mon);
   return routes.filter(line=>follows(line,name(mon)))
    .flatMap(line=>(line.attacks||[]).map(attack=>{
     const chain=stageChain(name(mon),line.name);
     if(!chain||chain.length>1)return 0;
     if(chain.length===1&&!held.some(h=>name(h)===chain[0]&&
       ((record(h)?.facts||h).evolvesFrom===name(mon))))return 0;
     // When the fetched card is playable this turn, only the
     // rest of this turn remains: a Pokemon that entered this
     // turn cannot still evolve, so a one-step route through
     // it is next-turn readiness, not this-turn readiness.
     if(chain.length===1&&playableOffset===0&&mon.enteredTurn!=null&&
       mon.enteredTurn>=turn)return 0;
     const available=units.concat(heldEnergy);
     let missing=0;
     for(const t of attack.cost||[]){
      if(t==='無')continue;
      const i=available.findIndex(u=>u.includes(t));
      if(i<0)missing++;else available.splice(i,1);
     }
     const shortBy=Math.max(missing,(attack.cost||[]).length-(units.length+heldEnergy.length));
     return shortBy<=1?(printedDamageEstimate(attack).damage||0):0;
    }));
  }));
  const foeSide={active:foes[0],bench:foeBench,discard:[]};
  for(const target of foeBench){
   const targetPrizes=prizes(target),targetHp=hp(target);
   // The target must also be worth the finisher on the same
   // ruler the gust choice itself uses (#552): below the value
   // of a bare two-Prize body or an engine role on that ruler, a
   // low-HP Pokemon with no job is not a concrete target,
   // however easy it is to knock out.
   if(targetHp>0&&readyDamage>=targetHp&&
      gustTargetProfile(target,foeSide,{record,energyUnits}).value>=20)
    gustFetch=Math.max(gustFetch,30+14*(targetPrizes-1)+Math.min(14,readyDamage*0.05));
   const grown=Math.max(0,...(record(target)?.attacks||target.attacks||[])
    .map(a=>printedDamageEstimate(a).damage||0));
   if(targetPrizes>=2&&grown>=120)
    gustFetch=Math.max(gustFetch,18+10*(targetPrizes-1)+Math.min(12,grown*0.06));
  }
 }
 // Gaps a searching Trainer can fill: an evolution the field is
 // missing (its copies are part of the deck profile and none is in
 // hand) or an Energy type an attack route is short of.
 const evolutionGap=field.some(mon=>{const n=name(mon);
  return (profile.evolutionLines?.[n]||0)>0&&!held.some(h=>(record(h)?.facts||h).evolvesFrom===n);});
 const energyGap=energy.size>0||maxShortage>0;
 const scores=new Map();
 for(const c of pool){
  const n=name(c),facts=record(c)?.facts||c;
  const copies=held.filter(h=>name(h)===n).length;
  // Deployed means the candidate's whole evolution line: a stack at
  // any stage of the line (a Stage 1, the completed final stage)
  // counts, not only a stack whose top species matches exactly.
  const lineSpecies=lineSet(n);
  const present=field.filter(h=>lineSpecies.has(name(h))).length;
  const stranded=field[0]&&(field[0].retreatCost??record(field[0])?.facts?.retreatCost??0)>energyUnits(field[0]).length;
  let score=0;
  if(c.kind==='energy'){
   score=energy.get(c.energyType)||Math.max(0,(stranded?30:20)-held.filter(h=>h.energyType===c.energyType).length*15);
  }else if(c.kind==='pokemon'){
   const targets=field.filter(h=>name(h)===facts.evolvesFrom);
   const strong=routes.some(r=>follows(r,n)&&r.attacks?.length);
   const role=(strong?24:0)+(needDraw&&draw(c)?26:0)+(needControl&&control(c)?18:0);
   if(facts.evolvesFrom&&copies>0&&copies>=targets.length&&
      !held.some(h=>name(h)===facts.evolvesFrom)){
    // A further copy of an evolution whose pre-evolution stands
    // neither on the field nor in hand can only sit in the hand:
    // it starts nothing and evolves nothing, so it is priced below
    // every usable fetch. (Playtest 2026-12-29: a second copy of
    // the final stage was fetched while its line had no base on
    // the field at all, and the line never came online.)
    score=-50;
   }else if(targets.length>copies){
    const ready=targets.some(h=>turn>2&&h.enteredTurn<turn&&h.evolvedTurn!==turn);
    score=(ready?66:55)+role+Math.min(16,8*Math.max(...targets.map(h=>energyUnits(h).length)));
   }else if(facts.basic&&space){
    score=35+Math.min(profile.evolutionLines?.[n]||0,4)*3+role+
      (held.some(h=>(record(h)?.facts||h).evolvesFrom===n)?18:0)-present*28-copies*40;
    // Starting the deck's main line from zero: when no stage of
    // the strongest evolution line stands on the field, its base
    // is the lifeline every later stage depends on, and the flat
    // basic value underprices it next to completing a side line
    // whose pre-evolution already stands. (Playtest 2026-12-29:
    // with the main line absent, the search completed a side
    // evolution instead of starting the main line's base.)
    const line=lineSet(n);
    if(line.size>=2&&strongestTop>=100&&lineTop(n)>=strongestTop&&
       ![...line].some(m=>field.some(h=>name(h)===m)))score+=45;
   }else if(!stadium&&facts.evolvesFrom&&!copies){
    if(held.some(h=>name(h)===facts.evolvesFrom))score=42+role;
    else if(routes.some(r=>r.name===facts.evolvesFrom&&field.some(h=>name(h)===r.from)))score=30+role;
   }
  }else{
   const commands=record(c)?.mainPlan?.commands||[];
   // Beyond the flat base, a Trainer is worth what its plan does for
   // this board and win line: fetching the finisher for a target
   // that already waits, chaining into the card a real gap needs,
   // healing damage that is actually on the field, or attaching the
   // Energy a route is short of. A plan that fills nothing here
   // stays at the flat base.
   const reset=handResetProfile(record(c)?.mainPlan,record(c)?.text||c.text);
   // Distinguish real rebuilding capacity: a larger own redraw is worth
   // more than a small symmetric redraw when our hand is depleted. A
   // reset that discards a full hand is not automatically an upgrade.
   const knownDraw=reset&&reset.drawMe>0?Math.max(10,40+5*(reset.drawMe-4)-5*Math.max(0,held.length-3)):40;
   const drawBonus=needDraw&&commands.includes('DRAW')?knownDraw:0;
   const switchBonus=stranded&&commands.includes('SWITCH')?55:0;
   const gustBonus=commands.includes('FORCE_SWITCH')?gustFetch:0;
   const chainBonus=commands.includes('SEARCH_DECK')&&commands.includes('ADD_TO_HAND')&&
     (evolutionGap||energyGap)?22:0;
   const attachBonus=commands.includes('ATTACH_ENERGY')&&energyGap?16:0;
   let healBonus=0;
   if(commands.some(x=>x==='HEAL'||x==='HEAL_DAMAGE')){
    const damage=field.reduce((sum,mon)=>sum+(mon.damage||0),0);
    if(damage>=50)healBonus=Math.min(22,damage*0.12);
   }
   let planBonus=drawBonus+switchBonus+gustBonus+chainBonus+attachBonus+healBonus;
   if(delayed(c)){
    // This Supporter cannot be played until next turn, so its
    // plan value is next-turn value: each plan earns its bonus
    // only when the need it fills is still expected to be there
    // next turn, and the surviving sum is discounted onto the
    // same scale as cards usable this turn. The flat base (the
    // card simply being in hand) and the same-name holding
    // penalty are not plan value and are not discounted.
    // - DRAW: the hand must still be expected to need drawing
    //   next turn (needDrawNext), not merely lack a draw source
    //   right now.
    // - SEARCH chain: an evolution gap persists on its own; an
    //   Energy gap persists only when it is two or more units
    //   deep, since next turn's hand attachment closes a
    //   one-unit gap without any search.
    // - ATTACH_ENERGY: the same two-unit rule.
    // - FORCE_SWITCH: the readiness gate above already used
    //   the computed first playable turn; the price takes the
    //   same discount as every other delayed plan.
    // - SWITCH and HEAL price board states that persist by
    //   default; the discount covers the turn of drift.
    // When no next turn can come (the deck is empty once the
    // fetched card leaves it, so the next turn's draw fails
    // before the card could ever be played), a delayed plan is
    // worth nothing at all.
    const chainNext=commands.includes('SEARCH_DECK')&&commands.includes('ADD_TO_HAND')&&
      (evolutionGap||(energyGap&&maxShortage>=2))?22:0;
    const attachNext=commands.includes('ATTACH_ENERGY')&&energyGap&&maxShortage>=2?16:0;
    const nextBonus=(needDrawNext?drawBonus:0)+switchBonus+gustBonus+
      chainNext+attachNext+healBonus;
    planBonus=deckCount!=null&&deckCount<=0?0:nextBonus*0.7;
   }
   score=20+planBonus-copies*35;
  }
  scores.set(c,score);
 }
 // Re-evaluate marginal value after each pick, including earlier stages
 // selected in the same search. Stable ties keep canonical ID order.
 return (remaining,picked)=>{
  let best=null,value=-Infinity;
  for(const c of remaining){
   const from=(record(c)?.facts||c).evolvesFrom;
   const score=scores.get(c)+(from&&picked.some(h=>name(h)===from)?58:0)
     -picked.filter(h=>name(h)===name(c)).length*(bench?55:45);
   if(score>value){best=c;value=score;}
  }
  return {best,value};
 };
}

module.exports = { futureTypedEnergyValue, freeDiscardAcceleration, freeAccelerationValue, coinDamageProfile, coinDamageChance, applyWeaknessResistance, estimateDamageAgainst, previewDeck, analyzeDeck, classifyPrebattleEffect, rankSearchPool, strategicRoutePlan, avoidRedundantControlAttachment, preservePublicSplashRoleAttachment, getStrategicDecisionReceipt, strategicDecisionSummary, preserveItemLockAttack, supportDeploymentNeeded, conserveProtectionBench, counterDevelopment, earlyCounterExposure, discardResourceCost, discardOpportunityCost, chooseOpeningPlacement, openingRole, applyOpeningPlacement, choosePublicNextTurnSafety, chooseTeacherProCandidate, deckProfile, strategyFor, attackPotential, printedDamageEstimate, boardScaledCounts, boardDamageEstimate, knownEvolutionAttachmentGain, preparationRank, disruptionValue, handResetProfile, retreatRankValue, retreatReleaseValue, benchThreat, publicExchange, attackPlanBonus, exchangeWithPlan, bestReplyHit, choosePublicReplacement,

  chooseStrategicCandidate, chooseTacticalCandidate, choosePublicCopyCandidate, developmentContext, developmentBonus, reserveBeforeAttack, chooseBenchSearchOrder, chooseEnergyMoveRetreat, chooseTreeCandidate, repeatedEnergyMoveGain, filterRepeatedEnergyMoves, chooseRepeatedEnergyLookahead, diverseTreeBranches, chooseEarlyPreparationCandidate, visibleDevelopmentValue, chooseDevelopmentRoute, chooseRetreatExchange, projectAttackEnergy, afterDamage, chooseFieldEnergyAttack, chooseCounterAllocation, supporterEffectiveThisTurn, attachedEnergyGain, filterAttachments };
