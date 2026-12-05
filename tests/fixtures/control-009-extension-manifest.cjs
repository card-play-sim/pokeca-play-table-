'use strict';
module.exports=function(fixed,records,{catalog=null}={}){
 const manifest=JSON.parse(JSON.stringify(fixed)),category=c=>({goods:'item',support:'supporter'}[c]||c);
 for(const [i,deck]of manifest.decks.entries()){
  deck.id='control-009-reference-'+i;deck.name='共通効果拡張検証 '+(i+1);
  const pairs=new Set(records.filter(r=>r.mainPlan?.paired).map(r=>r.officialCardId));
  const bindHalves=()=>{deck.cards=deck.cards.filter(c=>c.count).flatMap(card=>{
   if(!pairs.has(card.referenceOfficialCardId))return [card];
   const left=Math.ceil(card.count/2);
   return [['left',left],['right',card.count-left]].filter(([,count])=>count).map(([referenceCombinedHalf,count])=>({...card,count,referenceCombinedHalf}));
  });};

  if(catalog){
   const assert=require('node:assert/strict'),protectedNames=new Set(),byName=new Map();
   const legal=catalog.filter(r=>r.category==='pokemon'&&r.attacks?.every(a=>a.plan)&&r.abilities?.every(a=>a.plan));
   for(const row of legal){if(!byName.has(row.name))byName.set(row.name,[]);byName.get(row.name).push(row);}
   // A lone stage-two print in an unrelated fixed deck may never evolve in
   // a completed AI match. Use a real legal mono-dark evolution deck when
   // this exact two-print Gengar candidate is the sole selected name.
   if(records.length===1&&records[0].name==='ゲンガーex'&&records[0].abilities?.some(a=>a.plan?.mode==='coinKnockout')){
    const target=records[0], other=catalog.find(r=>r.name===target.name&&r.officialCardId!==target.officialCardId&&['50688','50961'].includes(r.officialCardId)&&r.abilities?.some(a=>a.plan?.mode==='coinKnockout'));
    const pick=(id,name)=>{const row=catalog.find(r=>r.officialCardId===id&&r.name===name);assert(row,'MATCH_FOCUSED_PRINT_MISSING:'+id);return row;};
    const rows=[[pick('48262','ゴース'),4],[pick('48263','ゴースト'),4],[i===0?target:other||target,4],
      [pick('49465','基本悪エネルギー'),20],
      [pick('49600','ハイパーボール'),4],[pick('48273','ふしぎなアメ'),4],[pick('45403','なかよしポフィン'),4],
      [pick('50178','ヒカリ'),4],[pick('48253','リーリエの決心'),4],[pick('47496','夜のタンカ'),4],[pick('49602','ポケモンいれかえ'),4]];
    // Keep the selected exact print in both decks, while allowing the
    // other independently compiled print to appear in the opponent deck.
    if(i!==0&&other){rows[2]=[target,2];rows.push([other,2]);}
    assert.equal(rows.reduce((n,[,count])=>n+count,0),60);
    deck.cards=rows.map(([row,count])=>({name:row.name,category:row.category,count,referenceOfficialCardId:row.officialCardId}));
    continue;
   }
   if(records.length===1&&records[0].officialCardId==='49682'){
    const target=records[0];
    assert(target.abilities.some(a=>a.plan?.mechanic==='PASSIVE_ATTACK_KO_RETURN_POKEMON'));
    const pick=(id,name)=>{const row=catalog.find(r=>r.officialCardId===id&&r.name===name);assert(row,'MATCH_GENGAR_PRINT_MISSING:'+id);return row;};
    const rows=[[pick('48262','ゴース'),4],[pick('48263','ゴースト'),4],[target,4],
      [pick('49465','基本悪エネルギー'),20],[pick('49600','ハイパーボール'),4],
      [pick('48273','ふしぎなアメ'),4],[pick('45403','なかよしポフィン'),4],
      [pick('50178','ヒカリ'),4],[pick('48253','リーリエの決心'),4],
      [pick('47496','夜のタンカ'),4],[pick('49602','ポケモンいれかえ'),4]];
    assert.equal(rows.reduce((n,[,count])=>n+count,0),60);
    deck.cards=rows.map(([row,count])=>({name:row.name,category:row.category,count,referenceOfficialCardId:row.officialCardId}));
    continue;
 }
   if(records.length===1&&records[0].officialCardId==='50882'){
    const target=records[0];
    const parent=legal.find(r=>r.name===target.facts.evolvesFrom&&r.facts.basic);
    assert(parent,'MATCH_XATU_PARENT_MISSING');
    const types=[...new Set(target.attacks.flatMap(a=>a.cost).filter(t=>t!=='無色'))];
    assert(types.length===1,'MATCH_XATU_ATTACK_TYPES');
    const energy=catalog.find(r=>r.category==='energy'&&r.name==='基本'+types[0]+'エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
    assert(energy,'MATCH_XATU_ENERGY_MISSING');
    const pick=(id,name)=>{const r=catalog.find(r=>r.officialCardId===id&&r.name===name);assert(r,'MATCH_XATU_PRINT_MISSING:'+id);return r;};
    const rows=[[parent,4],[target,4],[energy,28],
      [pick('49600','ハイパーボール'),4],[pick('45403','なかよしポフィン'),4],
      [pick('50178','ヒカリ'),4],[pick('48253','リーリエの決心'),4],
      [pick('47496','夜のタンカ'),4],[pick('49602','ポケモンいれかえ'),4]];
    assert.equal(rows.reduce((n,[,count])=>n+count,0),60);
    deck.cards=rows.map(([row,count])=>({name:row.name,category:row.category,count,referenceOfficialCardId:row.officialCardId}));
    continue;
 }
   const total=name=>deck.cards.filter(c=>c.name===name).reduce((n,c)=>n+c.count,0);
   const add=(row,want)=>{
    protectedNames.add(row.name);
    const existing=total(row.name),basicEnergy=row.category==='energy'&&/^基本.エネルギー$/.test(row.name);
    const exact=deck.cards.find(c=>c.name===row.name&&String(c.referenceOfficialCardId)===String(row.officialCardId));
    if(!exact&&existing&&row.officialCardId){
     const prior=deck.cards.find(c=>c.name===row.name&&c.count>0&&!c.referenceOfficialCardId);
     if(prior){prior.count--;deck.cards.push({name:row.name,category:row.category,count:1,referenceOfficialCardId:row.officialCardId});}
    }
    for(let n=existing;n<want;n++){
     const donor=deck.cards.find(c=>c.count>0&&!protectedNames.has(c.name)&&['item','supporter'].includes(category(c.category)))||deck.cards.find(c=>c.count>0&&!protectedNames.has(c.name)&&category(c.category)===row.category&&c.name!==row.name);
     assert(donor,'MATCH_DECK_DONOR_UNAVAILABLE:'+row.name);
     donor.count--;
     const target=deck.cards.find(c=>c.name===row.name&&String(c.referenceOfficialCardId||'')===String(row.officialCardId||''));
     if(target)target.count++;else deck.cards.push({name:row.name,category:row.category,count:1,...(row.officialCardId?{referenceOfficialCardId:row.officialCardId}:{})});
    }
    assert(basicEnergy||total(row.name)<=4,'MATCH_DECK_NAME_LIMIT:'+row.name);
   };
   for(const row of records)protectedNames.add(row.name);
   for(const row of records){
    const pokemon=row.category==='pokemon',wantsEntry=row.abilities?.some(a=>a.plan?.origin==='activeEntry');
    const wantsRetreat=row.abilities?.some(a=>['PASSIVE_EMPTY_ENERGY_RETREAT','PASSIVE_TYPED_TEAM_RETREAT'].includes(a.plan?.mechanic));
    const wantsBenchProtection=row.abilities?.some(a=>a.plan?.mechanic==='PASSIVE_TEAM_ATTACK_PROTECTION'&&a.plan.maxAttackerEnergy!==undefined);
    const wantsMill=row.attacks?.some(a=>['COIN_UNTIL_TAILS_MILL','DECK_ORDER_SELECT'].includes(a.plan?.mechanic));
    const teamTool=row.mainPlan?.mechanic==='TOOL_NAMED_TEAM_MAX_HP'?row.mainPlan:null;
    const statusTool=row.mainPlan?.mechanic==='TOOL_STATUS_ATTACK_BOOST';
    add(row,row.mainPlan?.paired||statusTool?4:wantsBenchProtection?3:wantsEntry||wantsRetreat||wantsMill||teamTool?3:1);
    if(teamTool){
     const suitable=legal.filter(r=>r.facts.basic&&r.name.startsWith(teamTool.team+'の')&&r.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0));
     const names=[...new Map(suitable.map(r=>[r.name,r])).values()].slice(0,2);
     assert(names.length,'MATCH_TEAM_TOOL_RECIPIENT_MISSING:'+teamTool.team);
     for(const holder of names){
      add(holder,3);
      const types=new Set(holder.attacks.flatMap(a=>a.cost||[]).filter(t=>['草','炎','水','雷','超','闘','悪','鋼'].includes(t)));
      for(const type of types){
       const energy=catalog.find(r=>r.category==='energy'&&r.name==='基本'+type+'エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
       assert(energy,'MATCH_TEAM_TOOL_ENERGY_MISSING:'+type);add(energy,4);
      }
     }
    }
    if(pokemon){
     let child=row;
     while(child.facts?.stage>0){
      const parent=(byName.get(child.facts.evolvesFrom)||[]).find(r=>r.facts?.stage===child.facts.stage-1);
      const fossil=child.facts.stage===1&&!parent?catalog.find(r=>r.category==='item'&&r.name===child.facts.evolvesFrom&&r.mainPlan?.mechanic==='TRAINER_FOSSIL_BASIC'):null;
      if(fossil){add(fossil,wantsBenchProtection?4:2);break;}
      assert(parent,'MATCH_EVOLUTION_PARENT_MISSING:'+child.name);
      add(parent,wantsEntry||wantsRetreat||wantsMill||wantsBenchProtection?4:2);child=parent;
     }
     const types=new Set([...row.attacks.flatMap(a=>a.cost||[]),...row.abilities.flatMap(a=>[a.plan?.type,a.plan?.energyType])].filter(t=>['草','炎','水','雷','超','闘','悪','鋼'].includes(t)));
     for(const type of types){
      const energy=catalog.find(r=>r.category==='energy'&&r.name==='基本'+type+'エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
      assert(energy?.officialCardId,'MATCH_BASIC_ENERGY_PRINT_MISSING:'+type);
      add(energy,wantsEntry||wantsRetreat||wantsMill||wantsBenchProtection?10:4);
     }
     if(wantsEntry){
      const swap=catalog.find(r=>r.category==='item'&&r.mainPlan?.mechanic==='SWITCH');
      assert(swap,'MATCH_SWITCH_ITEM_MISSING');
      add(swap,4);
     }
    }
   }
   bindHalves();
   continue;
  }
  for(const row of records){
   const count=row.mainPlan?.paired?2:1;
   for(let position=0;position<count;position++){
    const source=deck.cards.find(c=>category(c.category)===(row.category==='stadium'?'item':row.category)&&c.count&&!c.referenceOfficialCardId)||deck.cards.find(c=>['item','supporter'].includes(category(c.category))&&c.count&&!c.referenceOfficialCardId);
    if(!source)throw Error('FIXTURE_CATEGORY_UNAVAILABLE:'+row.category);
    source.count--;
   }
   deck.cards.push({name:row.name,category:row.category,count,referenceOfficialCardId:row.officialCardId});
  }
  bindHalves();
 }
 return manifest;
};
