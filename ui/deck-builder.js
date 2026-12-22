(() => {
'use strict';
const savedDecks = window.PokecaSavedDecks;
const KEY = savedDecks.key;
const storage = window.PokecaDeckStorage;
const params = new URLSearchParams(location.search);
const draftKey = 'pokeca.deck-draft.v1:' + (params.get('deck') || params.get('import') || 'new');
const api = window.PokecaDeckCodeImport;
const $ = id => document.getElementById(id);
const say = message => { $('message').textContent = message; $('picker-message').textContent = searching()?message:''; };
const fresh = () => ({id:crypto.randomUUID(),name:'新しいデッキ',cards:{}});
const copy = deck => JSON.parse(JSON.stringify(deck));
const {rows,blocked,total,compositionError} = savedDecks;
const categories = new Map([
  ['pokemon','ポケモン'], ['goods','グッズ'], ['tool','ポケモンのどうぐ'],
  ['support','サポート'], ['stadium','スタジアム'], ['energy','エネルギー'],
  ['unclassified','分類未確認'], ['blocked','未照合']
]);
let plans = new Map();
let loaded = false;
let editingScroll = 0;
const searching = () => location.hash === '#search';
function categoryOf(card, recorded) {
  const category = ({item:'goods',supporter:'support'})[card?.category] || card?.category;
  return categories.has(category) ? category : (categories.has(recorded) ? recorded : 'unclassified');
}
// Prints may share the 絵柄 chooser only when they are the same card in play:
// same name AND same performance. Same-name prints with different HP, attacks,
// abilities or other performance are different cards and get separate tiles.
// Boilerplate rule reminders printed on some eras (how to use a goods /
// supporter / stadium / tool, the ACE SPEC deck rule) are not performance,
// so they are stripped before comparing effect text.
const PRINT_BOILERPLATE = [
  'グッズは、自分の番に何枚でも使える',
  'サポートは、自分の番に1枚しか使えない',
  'スタジアムは、自分の番に1枚だけ出せる',
  '同じ名前のスタジアムは場に出せない',
  'ポケモンのどうぐは、',
  'ポケモン1匹につき1枚だけ',
  'ACE SPECのカードは、デッキに1枚しか入れられない',
  'ACESPECのカードは、デッキに1枚しか入れられない'
].map(sentence => sentence.replace(/\s+/g, ''));
function printTextKey(value) {
  const text = (Array.isArray(value) ? value.join('') : String(value ?? '')).replace(/\s+/g, '');
  return text.split('。').filter(sentence => sentence &&
    !PRINT_BOILERPLATE.some(boiler => sentence.startsWith(boiler))).join('。');
}
function printEffectKey(effect) {
  const plan = effect?.plan || {};
  return [effect?.name || '', (effect?.cost || []).join('/'), effect?.damage ?? '',
    printTextKey(effect?.text), plan.mechanic || '', (plan.commands || []).join('/')].join('\u0001');
}
function printPerformanceKey(card) {
  const record = plans.get(card.id);
  if (!record) return 'no-plan';
  const facts = record.facts || {};
  return JSON.stringify({
    hp: facts.hp ?? null, types: facts.types || null,
    weakness: facts.weakness || null, resistance: facts.resistance || null,
    retreatCost: facts.retreatCost ?? null, stage: facts.stage ?? null,
    evolvesFrom: facts.evolvesFrom ?? null,
    attacks: (record.attacks || []).map(printEffectKey),
    abilities: (record.abilities || []).map(printEffectKey),
    rules: printTextKey(record.rulesText), text: printTextKey(record.text),
    main: record.mainPlan?.mechanic || '',
    mainCommands: (record.mainPlan?.commands || []).join('/')
  });
}
function keepDraft() {
  try { sessionStorage.setItem(draftKey,JSON.stringify(current)); }
  catch { say('下書きを端末に保持できません。保存してください。'); }
}
function restoreDraft() {
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey));
    if (draft?.cards && typeof draft.name === 'string') current = draft;
  } catch {}
}
function drawHeader() {
  $('header-name').textContent = current.name || '名称未設定';
  const count = total(current);
  $('total').textContent = count + ' / 60枚';
  $('picker-total').textContent = count + ' / 60枚';
  $('deck-remaining').textContent = count<60 ? 'あと'+(60-count)+'枚' : count===60 ? (loaded && !savedDecks.diagnoseDeck(current,cards,plans).deckReady ? '60枚・対戦条件を確認' : '60枚そろいました') : (count-60)+'枚超過';
}
const trainer = new Set(['trainer','goods','item','tool','support','supporter','stadium']);
let cards = new Map();
let current = fresh();
let store = {decks:[]};
let storageReady = true;
const selectedPrints = new Map();
let refreshSearchCounts = () => {};



function deckStatus() {
  const diagnosis = savedDecks.diagnoseDeck(current,cards,plans);
  const unknown = diagnosis.issues.filter(item => !cards.has(item.id) ||
    !['NO_EFFECT_PLAN','PRINT_IDENTITY_CONFLICT'].includes(item.reason)).length;
  if (unknown) return 'BLOCKED · 公式印刷版を照合できないカードが' + unknown + '種類あります。';
  if (diagnosis.compositionError) return diagnosis.compositionError;
  if (diagnosis.issues.length) return '保存できます · 対戦未対応のカードが'+diagnosis.issues.length+'種類（下の原因一覧を確認）';
  if (diagnosis.openingError) return '対戦開始にはたねポケモンが必要です。';
  return '';
}

function drawDiagnostics() {
  const diagnosis = savedDecks.diagnoseDeck(current,cards,plans);
  const panel = $('battle-diagnostics');
  const issues = diagnosis.issues;
  panel.hidden = issues.length === 0 && !diagnosis.openingError && !diagnosis.compositionError;
  if(panel.hidden) { panel.open = false; return; }
  panel.open = true;
  $('battle-diagnostics-title').textContent = issues.length ?
    '対戦できないカード '+issues.length+'種類（名前・公式ID）' : '対戦開始前の確認';
  const list = $('battle-diagnostics-items');
  list.replaceChildren();
  for(const item of issues) {
    const li = document.createElement('li');
    li.textContent = item.name+' ×'+item.count+' [ID '+item.id+'] — '+savedDecks.diagnosisReason(item.reason);
    list.append(li);
  }
  if (diagnosis.compositionError) {
    const li = document.createElement('li');
    li.textContent = diagnosis.compositionError;
    list.append(li);
  }
  if (diagnosis.openingError) {
    const li = document.createElement('li');
    li.textContent = 'たねポケモンを1枚以上入れてください。';
    list.append(li);
  }
  // Never expose a deck report outside the device without an explicit click.
  $('battle-diagnostics-text').hidden = true;
}

function addImage(parent, card) {
  const img = document.createElement('img');
  img.src = card?.url || "ui/card-back.svg";
  img.alt = card?.name || "";
  img.loading = 'lazy';
  img.draggable = false;
  // Prevent Android's native image menu; use the app's own preview instead.
  img.addEventListener('contextmenu',event=>event.preventDefault());
  let hold;
  let activePointer = null;
  let startX = 0, startY = 0;
  let suppressNextClick = false;
  img.addEventListener('pointerdown',event=>{
    if(event.pointerType==='mouse' && event.button!==0)return;
    if(activePointer!==null)return;
    suppressNextClick=false;
    activePointer=event.pointerId;
    startX=event.clientX;startY=event.clientY;
    hold=setTimeout(()=>{suppressNextClick=true;showPreview(card);},500);
    // The preview can receive the release instead of the thumbnail.
    const endPress=release=>{
      if(release.pointerId!==activePointer)return;
      clearTimeout(hold);
      activePointer=null;
      window.removeEventListener('pointerup',endPress,true);
      window.removeEventListener('pointercancel',endPress,true);
    };
    window.addEventListener('pointerup',endPress,true);
    window.addEventListener('pointercancel',endPress,true);
  });
  img.addEventListener('pointermove',event=>{
    if(event.pointerId===activePointer&&Math.hypot(event.clientX-startX,event.clientY-startY)>12){
      clearTimeout(hold);
    }
  });
  img.addEventListener('click',event=>{
    if(suppressNextClick && event.detail){event.preventDefault();event.stopPropagation();suppressNextClick=false;}
  },true);
  img.addEventListener('dragstart',event=>event.preventDefault());
  parent.append(img);
}
const previewDialog=$('card-preview');
const previewDismiss=$('preview-dismiss');
let dismissPressed = null;
const dismissArea=target=>target===previewDialog?'backdrop':previewDismiss.contains(target)?'image':null;
previewDialog.addEventListener('contextmenu',event=>event.preventDefault());
previewDialog.addEventListener('dragstart',event=>event.preventDefault());
previewDialog.addEventListener('pointerdown',event=>{
  dismissPressed = dismissArea(event.target);
});
previewDialog.addEventListener('pointercancel',()=>{dismissPressed=null;});
previewDialog.addEventListener('click',event=>{
  const area=dismissArea(event.target);
  // Require a new press after opening, so a long-press release cannot dismiss.
  const shouldClose=area && (dismissPressed===area || (area==='image' && event.detail===0));
  dismissPressed=null;
  if(shouldClose)previewDialog.close();
});
previewDialog.addEventListener('close',()=>{$('preview-image').removeAttribute('src');});
function showPreview(card){
  if(!card?.url)return;
  const dialog=$('card-preview');
  $('preview-image').src=card.url;
  $('preview-image').alt=card.name;
  $('preview-title').textContent=card.name;
  if(!dialog.open){
    dismissPressed = null;
    dialog.showModal();
  }
}

function control(text, label, action) {
  const button = document.createElement('button');
  button.textContent = text;
  button.setAttribute('aria-label',label);
  button.onclick = action;
  return button;
}

function coverCandidates() {
  return rows(current).filter(([,count])=>count>0).map(([id])=>({id,card:cards.get(id)||cards.archive?.get(id)})).filter(({card})=>card?.url)
    .sort((a,b)=>Number(b.card.category==='pokemon')-Number(a.card.category==='pokemon'));
}

function drawCover() {
  const candidates=coverCandidates();
  if(current.coverCardId&&!candidates.some(({id})=>id===current.coverCardId))delete current.coverCardId;
  const button=$('deck-cover');
  const image=$('deck-cover-image');
  $('deck-cover-panel').hidden=candidates.length===0;
  const card=savedDecks.cover(current,cards);
  button.dataset.selectedId=current.coverCardId||'';
  $('deck-cover-name').textContent=(card?.name||'未選択')+(current.coverCardId?'':'（自動）');
  if(card?.url){
    image.src=card.url;
    image.alt=card.name;
    image.hidden=false;
  }else{
    image.removeAttribute('src');
    image.alt='';
    image.hidden=true;
  }
}

async function saveCoverOnly(id) {
 return storage.mutate(staged=>{
  // Never save the draft's name or composition implicitly. Read the latest
  // persisted deck and update only its cover, if that print is already in it.
  const latest=savedDecks.read(staged);
  const index=latest.decks.findIndex(deck=>deck.id===current.id);
  if(index<0 || (id && !(latest.decks[index].cards?.[id]>0)))return false;
  const deck={...latest.decks[index]};
  if(id)deck.coverCardId=id;
  else delete deck.coverCardId;
  const decks=latest.decks.slice();
  decks[index]=deck;
  const updated={...latest,decks};
  const raw=JSON.stringify(updated);
  staged.setItem(KEY,raw);
  if(staged.getItem(KEY)!==raw)throw Error('メインカードの保存内容を確認できません');
  store=updated;
  return true;
 });
}

async function selectCover(id) {
  if(id&&!coverCandidates().some(candidate=>candidate.id===id))return;
  if(id)current.coverCardId=id;
  else delete current.coverCardId;
  drawCover();
  keepDraft();
  const status=$('cover-save-status');
  try{
    status.textContent=(await saveCoverOnly(id))?'デッキ一覧に反映しました':'上の「保存」でデッキ一覧に反映します';
  }catch{
    status.textContent='一覧に反映できませんでした。上の「保存」で再試行してください';
  }
  $('cover-chooser').close();
}

function showCoverChooser() {
  const dialog=$('cover-chooser');
  if(dialog.open)return;
  const grid=$('cover-cards');
  grid.replaceChildren();
  $('cover-auto').setAttribute('aria-pressed',String(!current.coverCardId));
  for(const {id,card} of coverCandidates()){
    const selected=current.coverCardId===id;
    const button=control('',card.name+' #'+id+'をメインカードにする',()=>selectCover(id));
    button.type='button';
    button.className='cover-card';
    button.dataset.officialCardId=id;
    button.setAttribute('aria-pressed',String(selected));
    const image=document.createElement('img');
    image.src=card.url;
    image.alt=card.name;
    image.loading='lazy';
    image.draggable=false;
    image.addEventListener('contextmenu',event=>event.preventDefault());
    const label=document.createElement('span');
    label.className='cover-card-name';
    label.textContent=card.name;
    const mark=document.createElement('span');
    mark.className='cover-card-mark';
    mark.textContent='✓';
    mark.setAttribute('aria-hidden','true');
    mark.hidden=!selected;
    button.append(image,label,mark);
    grid.append(button);
  }
  dialog.showModal();
  dialog.scrollTop=0;
}

function drawDeck() {
  drawHeader();
  $('deck-name').value = current.name;
  const entries = [];
  for (const [id,count] of rows(current)) {
    const card = cards.get(id) || cards.archive?.get(id);
    entries.push({key:id,count,card,name:card?.name || 'カードID '+id,
      category:card?categoryOf(card,current.categories?.[id]):'blocked',
      change:delta=>change(id,delta)});
  }
  blocked(current).forEach((row,index) => entries.push({
    key:'blocked-'+index,count:row.count,name:row.name || 'カードID '+row.officialCardId,
    card:row.imageUrl?.startsWith('https://www.pokemon-card.com/assets/images/card_images/') ?
      {id:String(row.officialCardId),name:row.name,url:row.imageUrl,category:row.category} : null,
    reason:row.reason,category:'blocked',change:()=>{
      if (--row.count===0) current.blocked.splice(index,1);
      drawDeck();
      keepDraft();
    }
  }));
  drawCover();
  $('remove').disabled = !store.decks.some(deck=>deck.id===current.id);
  const overview = $('deck-overview'), list = $('deck-list');
  overview.replaceChildren();
  list.replaceChildren();
  overview.classList.toggle('is-empty',!entries.length);
  list.classList.toggle('is-empty',!entries.length);
  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'deck-empty-guide';
    const title = document.createElement('strong');
    title.textContent = 'まだカードがありません';
    const hint = document.createElement('span');
    hint.textContent = '上の「カードを追加」からデッキを作りましょう。';
    empty.append(title,hint);
    overview.append(empty);
  }
  for (const [category,title] of categories) {
    const group = entries.filter(entry=>entry.category===category);
    if (!group.length && ['unclassified','blocked'].includes(category)) continue;
    const heading = document.createElement('h2');
    heading.textContent = title+' '+group.reduce((sum,entry)=>sum+entry.count,0)+'枚';
    const section = document.createElement('div');
    section.className = 'builder-group'+(!group.length?' is-empty':'');
    const grid = document.createElement('div');
    grid.className = 'builder-card-grid';
    section.append(heading,grid);
    list.append(section);
    for (const entry of group) {
      const {key,name,card,count} = entry;
      const tile = document.createElement('article');
      tile.className = 'builder-card';
      tile.id = 'editing-card-'+key;
      tile.tabIndex = -1;
      const thumb = control('',name+' ×'+count+'の編集へ',()=>{
        tile.focus({preventScroll:true});
        tile.scrollIntoView({block:'start'});
      });
      addImage(thumb,card);
      const badge = document.createElement('span');
      badge.className = 'overview-count';
      badge.textContent = '×'+count;
      thumb.append(badge);
      overview.append(thumb);
      if(card?.url){
        const artButton=control('',name+'を拡大',()=>showPreview(card));
        artButton.className='edit-card-preview';
        addImage(artButton,card);
        tile.append(artButton);
      }else addImage(tile,card);
      const label = document.createElement('strong');
      label.textContent = name;
      const quantity = document.createElement('div');
      quantity.className = 'builder-quantity';
      const amount = document.createElement('span');
      amount.textContent = count;
      const plus = control('＋',name+'を1枚増やす',()=>entry.change(1));
      plus.disabled = !cards.has(key);
      quantity.append(control('−',name+'を1枚減らす',()=>entry.change(-1)),amount,plus);
      tile.append(label,quantity);
      if (entry.reason) {
        const note = document.createElement('small');
        note.textContent = entry.reason === 'OUT_OF_REGULATION' ?
          '対象外のレギュレーション（この版は使用不可）' :
          entry.reason === 'OFFICIAL_PRINT_UNVERIFIED' ?
          '画像確認済み・印刷版の照合待ち' : '公式カードの照合待ち';
        tile.append(note);
      }
      grid.append(tile);
    }
  }
  drawDiagnostics();
  say(deckStatus());
}

function change(id,delta) {
  if (!loaded) return;
  const count = (current.cards[id] || 0) + delta;
  const next = {...current,cards:{...current.cards}};
  if (count>0) next.cards[id] = count;
  else delete next.cards[id];
  if (delta>0) {
    if (!cards.has(id)) return;
    const problem = compositionError(next,cards,plans);
    if (problem) { say(problem); return; }
  }
  current = next;
  if (searching()) {
    drawHeader();
    const amount = document.getElementById('in-deck-'+id);
    if (amount) { amount.textContent = '×'+count; amount.hidden = count===0; }
    drawDeck();
    refreshSearchCounts();
    say(cards.get(id).name+'を追加しました。');
  } else drawDeck();
  keepDraft();
}

function showPrintChooser(variants, select) {
  const dialog = $('print-chooser');
  const grid = $('chooser-cards');
  $('chooser-title').textContent = variants[0].name + ' · 絵柄・収録版を選ぶ';
  grid.replaceChildren();
  for (const variant of variants) {
    const tile = document.createElement('article');
    tile.className = 'builder-card';
    const imageButton = control('',variant.name+' #'+variant.id+'を選択',()=>{
      select(variant);
      dialog.close();
    });
    imageButton.className = 'search-card-tap';
    addImage(imageButton,variant);
    const meta = document.createElement('small');
    meta.textContent = [variant.regulationMark || (variant.legacyStandard ? '旧版使用可' : '基本エネルギー'),variant.pack,variant.number,'#'+variant.id].filter(Boolean).join(' ');
    const effect = document.createElement('small');
    effect.textContent = plans.has(variant.id) ? '対戦対応' : '対戦未対応';
    const choose = control('この版を選ぶ',variant.name+' #'+variant.id+'を選ぶ',()=>{
      select(variant);
      dialog.close();
    });
    tile.append(imageButton,meta,effect,choose);
    grid.append(tile);
  }
  dialog.showModal();
}

// Normalize kana and full-width characters for searching and stable Japanese sorting.
const searchKey = value => String(value??'').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60));
// Use exact-print type evidence only. A same-name card can have a different type.
const typeOrder=['草','炎','水','雷','超','闘','悪','鋼','ドラゴン','無色','フェアリー'];
function pickerType(card){
  if(categoryOf(card)!=='pokemon')return [];
  const record=plans.get(card.id);
  if(record?.name!==card.name || record?.imageSourceUrl!==card.url || record.category!=='pokemon')return [];
  const types=record.facts?.types;
  return Array.isArray(types)?[...new Set(types.filter(t=>typeOrder.includes(t)))].sort((a,b)=>typeOrder.indexOf(a)-typeOrder.indexOf(b)):[];
}
function drawCards() {
  const query = searchKey($('query').value.trim());
  const category = $('category').value;
  const regulation = $('regulation').value;
  const matches = [...cards.values()].filter(card =>
    (!regulation || (regulation === 'basic' ? card.basicEnergy : card.regulationMark === regulation)) &&
    (!category || categoryOf(card,current.categories?.[card.id])===category) &&
    (searchKey(card.name).includes(query) || card.id.includes(query)));
  const categoryOrder = [...categories.keys()];
  const japanese = new Intl.Collator('ja', {numeric:true, sensitivity:'base'});
  const sort = $('card-sort').value;
  const rank = c=>!query?0:searchKey(c.name)===query||c.id===query?0:searchKey(c.name).startsWith(query)?1:2;
  const byName = (a,b)=>japanese.compare(searchKey(a.name),searchKey(b.name)) || japanese.compare(a.name,b.name);
  const byCategory = (a,b)=>categoryOrder.indexOf(categoryOf(a))-categoryOrder.indexOf(categoryOf(b));
  const byPrint = (a,b)=>japanese.compare(a.pack||'',b.pack||'') || japanese.compare(a.number||'',b.number||'') || japanese.compare(a.id,b.id);
  const typeById=new Map(sort==='type'?matches.map(c=>[c.id,pickerType(c)]):[]);
  const typeRank=c=>{const t=typeById.get(c.id)?.[0];return t?typeOrder.indexOf(t):typeOrder.length;};
  matches.sort((a,b)=>rank(a)-rank(b) ||
    (sort==='id-desc'?japanese.compare(b.id,a.id):sort==='name'?byName(a,b)||byCategory(a,b):
      byCategory(a,b)||(sort==='type'?typeRank(a)-typeRank(b):0)||byName(a,b)) || byPrint(a,b));
  // A visible result is a name/category/performance, not a single printing.
  // Never remove official print IDs: the chooser keeps every illustration and
  // reprint of the same performance, while prints whose performance differs
  // (e.g. ノコッチ HP60 vs HP70) become separate results.
  const groups = new Map();
  for (const card of matches) {
    const key = categoryOf(card) + '\u0000' + card.name + '\u0000' + printPerformanceKey(card) + (sort==='type'?'\u0000'+(typeById.get(card.id)||[]).join('/'):'');
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(card);
  }
  $('catalog-info').textContent = groups.size + '種類（公式印刷版 '+matches.length+'件）';
  const grid = $('cards');
  grid.replaceChildren();
  const counters = [];
  const fragment=document.createDocumentFragment();
  let sameNameCounts=new Map();
  const rebuildCounts=()=>{
    sameNameCounts=new Map();
    for(const [id,n] of Object.entries(current.cards)){
      const entry=cards.get(id);if(!entry)continue;
      const k=entry.category+'\u0000'+entry.name;
      sameNameCounts.set(k,(sameNameCounts.get(k)||0)+n);
    }
  };
  rebuildCounts();
  for (const [key,variants] of groups) {
    let card = variants.find(variant => variant.id === selectedPrints.get(key)) ||
      variants.find(variant => (current.cards[variant.id] || 0) > 0) ||
      variants.find(variant => plans.has(variant.id)) || variants[0];
    const tile = document.createElement('article');
    tile.className = 'builder-card compact-search-card';
    tile.dataset.sortId=variants[0].id;
    if(sort==='type'){
      tile.dataset.typeRank=String(typeRank(variants[0]));
      tile.dataset.cardTypes=(typeById.get(variants[0].id)||[]).join('/');
    }
    const imageButton = control('',card.name+'を拡大',()=>showPreview(card));
    imageButton.className = 'search-card-tap';
    const add = control('＋追加',card.name+'を追加',()=>change(card.id,1));
    add.className = 'add-card';
    add.disabled = !loaded;
    const art = document.createElement('span');
    art.className = 'search-card-art';
    const label = document.createElement('strong');
    label.className = 'search-card-name';
    label.textContent = card.name;
    const amount = document.createElement('span');
    amount.className = 'search-card-count';
    imageButton.disabled = !loaded;
    const updateCount = () => {
      const count=current.cards[card.id]||0;
      amount.textContent='×'+count;
      amount.hidden=count===0;
      const sameNameCount=sameNameCounts.get(card.category+'\u0000'+card.name)||0;
      imageButton.title=card.name+' #'+card.id+'・この版 '+count+'枚・同名 '+sameNameCount+'枚';
    };
    const selectPrint = selected => {
      card = selected;
      selectedPrints.set(key,selected.id);
      amount.id = 'in-deck-'+card.id;
      art.replaceChildren();
      addImage(art,card);
      art.append(amount);
      imageButton.dataset.officialCardId=card.id;
      imageButton.setAttribute('aria-label',card.name+'を拡大');
      add.setAttribute('aria-label',card.name+'を追加');
      updateCount();
    };
    imageButton.append(art,label);
    tile.append(imageButton,add);
    if (variants.length>1) {
      const chooser = control('絵柄 '+variants.length,card.name+'の絵柄・収録版を選ぶ',()=>showPrintChooser(variants,selectPrint));
      chooser.className = 'print-chooser-open';
      tile.append(chooser);
    }
    selectPrint(card);
    counters.push(updateCount);
    fragment.append(tile);
  }
  grid.append(fragment);
  refreshSearchCounts = () => { rebuildCounts(); counters.forEach(update => update()); };
}

let savingDeck=false;
window.addEventListener('beforeunload',event=>{
  if(savingDeck){event.preventDefault();event.returnValue='';}
});
async function persist(change) {
  if(savingDeck)return;
  savingDeck=true;
  $('save').disabled=true;
  $('remove').disabled=true;
  $('duplicate').disabled=true;
  say('保存中…');
  try {
    if (!storageReady) throw Error('保存形式が不正です');
    await storage.mutate(staged=>{
      const latest=savedDecks.read(staged);
      staged.setItem(KEY,JSON.stringify({...latest,decks:change(latest.decks)}));
    });
    try { sessionStorage.removeItem(draftKey); } catch {}
    savingDeck=false;
    location.href = './';
  } catch {
    savingDeck=false;
    $('save').disabled=$('remove').disabled=$('duplicate').disabled=false;
    say('保存データを更新できませんでした。');
  }
}

// Re-evaluate exact official IDs after a catalog update without changing a
// print to a different illustration or bypassing any engine-effect BLOCKED.
function refreshBlockedPrints() {
  const refreshed=savedDecks.refreshBlockedPrints(current,cards);
  if (refreshed!==current) { current=refreshed; keepDraft(); }
}

function loadImport() {
  const deckId = params.get('deck');
  if (deckId) {
    const deck = store.decks.find(entry => entry.id === deckId);
    if (!deck) throw Error('保存したデッキが見つかりません。');
    current = copy(deck);
    return;
  }
  const code = params.get('import');
  if (!code) return;
  const imported = api.readImports(storage.read).find(deck => deck.deckCode === code);
  if (!imported) throw Error('取り込んだレシピが見つかりません。');
  const id = 'official-' + code;
  const existing = store.decks.find(deck => deck.id === id);
  if (existing) { current = copy(existing); return; }
  const checked = api.matchCatalog(imported,cards);
  const deck = {id,name:imported.name || '取り込んだデッキ',cards:{},categories:{},blocked:[],sourceDeckCode:code};
  for (const row of checked.cards) {
    if (row.identityStatus === 'CONFIRMED') {
      deck.categories[row.officialCardId] = categoryOf(null,row.category);
      deck.cards[row.officialCardId] = (deck.cards[row.officialCardId] || 0) + row.count;
    } else deck.blocked.push(row);
  }
  current = deck;
}

$('deck-cover').onclick = showCoverChooser;
$('cover-auto').onclick = ()=>selectCover('');
$('deck-cover-image').onclick = showCoverChooser;
$('deck-name').oninput = event => { current.name = event.target.value; drawHeader(); keepDraft(); };
$('query').oninput = $('category').onchange = $('regulation').onchange = $('card-sort').onchange = () => { drawCards(); $('search-screen').scrollTop=0; };
$('category').add(new Option('すべて',''));
for(const [key,label] of categories) if(key!=='blocked') $('category').add(new Option(label,key));
$('save').onclick = () => {
  current.name = current.name.trim() || '名称未設定';
  try {
    const draft=copy(current);
    void persist(previous=>{
      const decks=previous.filter(deck=>deck.id!==draft.id);
      const index=previous.findIndex(deck=>deck.id===draft.id);
      decks.splice(index<0?decks.length:index,0,draft);
      return decks;
    });
  } catch { say('保存データを更新できませんでした。'); }
};
$('duplicate').onclick = () => {
  current = copy(current);
  current.id = crypto.randomUUID();
  current.name = current.name.slice(0,56) + ' コピー';
  drawDeck();
  keepDraft();
  say('複製しました。「保存」で一覧に追加します。');
};
$('remove').onclick = () => {
  if (!confirm('保存デッキを削除しますか？')) return;
  try { const id=current.id; void persist(decks=>decks.filter(deck=>deck.id!==id)); }
  catch { say('保存データを更新できませんでした。'); }
};
$('copy-battle-diagnostics').onclick = async () => {
  const report = savedDecks.diagnosticText(current,cards,plans);
  try {
    if (!navigator.clipboard?.writeText) throw Error('CLIPBOARD_UNAVAILABLE');
    await navigator.clipboard.writeText(report);
    say('診断情報をコピーしました。');
  } catch {
    const box = $('battle-diagnostics-text');
    box.value = report;
    box.hidden = false;
    box.focus();
    box.select();
    say('コピーできない端末では、下の選択済みテキストをコピーしてください。');
  }
};

$('export').onclick = () => {
  const blob = new Blob([JSON.stringify({schemaVersion:1,deck:current},null,2)],{type:'application/json'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'pokeca-deck.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
};

function route() {
  const search = searching();
  $('screen-name').textContent = search ? 'カード検索・追加' : 'デッキ編集';
  $('builder-back').textContent = search ? '‹ デッキ編集' : '‹ デッキ一覧';
  $('builder-back').href = search ? '#' : './';
  $('editor-screen').hidden = false;
  $('search-screen').hidden = !search;
  document.body.classList.toggle('deck-search-open',search);
  if (!loaded) return;
  if (search) { say(''); drawDeck(); drawCards(); }
  else { drawDeck(); window.scrollTo(0,editingScroll); }
}
$('editor-screen').querySelector('a[href="#search"]').onclick = event => {
  event.preventDefault();
  if (!loaded) return;
  editingScroll = window.scrollY;
  history.pushState({deckSearch:true},'', '#search');
  route();
};
$('builder-back').onclick = event => {
  if (!searching() || !history.state?.deckSearch) return;
  event.preventDefault();
  history.back();
};
$('close-picker').onclick = event => {
  event.preventDefault();
  if (history.state?.deckSearch) history.back();
  else { history.replaceState(null,'',location.pathname+location.search); route(); }
};
window.addEventListener('hashchange',route);
route();
$('catalog-info').textContent = 'カード台帳を読み込んでいます…';
Promise.all([savedDecks.loadCatalog(),storage.ready()]).then(([catalog]) => {
  store=savedDecks.read();
  cards = catalog.cards;
  plans = catalog.plans;
  loadImport();
  restoreDraft();
  refreshBlockedPrints();
  loaded = true;
  $('deck-name').disabled = $('save').disabled = false;
  drawHeader();
  route();
}).catch(error => { say(error.message); });
})();
