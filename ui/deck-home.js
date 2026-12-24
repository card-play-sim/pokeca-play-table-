(() => {
  'use strict';
  const saved = window.PokecaSavedDecks;
  const validationUI = new URLSearchParams(location.search).get('validation') === '1';
  // Temporarily pause the public AI training launchers without deleting their
  // implementation or any locally stored training/shared AI data. The explicit
  // test-only URL keeps the existing browser regression paths available.
  const showAITraining = new URLSearchParams(location.search).get('aiTraining') === '1';
  const $ = id => document.getElementById(id);
  const home = $('deck-home');
  const grid = $('deck-home-grid');
  const status = $('deck-home-status');
  const confirm = $('deck-home-confirm');
  let cards = new Map();
  let plans = null;
  let pending;
  let blindRandom = false;
  let preparing = false;
  let matchData;
  const opponentSelect = $('deck-home-opponent');
  const matchStatus = $('deck-home-match-status');
  const opponentList = $('deck-home-opponent-list');
  const opponentCurrent = $('deck-home-opponent-current');
  const opponentRandom = $('deck-home-opponent-random');
  if (!validationUI) {
    confirm.classList.add('opponent-list-mode');
    opponentSelect.hidden = true;
    opponentList.hidden = false;
    opponentCurrent.hidden = false;
    opponentRandom.hidden = false;
    $('deck-home-opponent-label').removeAttribute('for');
  }
  const startButton = $('deck-home-start');
  let chosen = null;
  // Group the existing AI launchers without changing their event handlers.
  const search=$('deck-home-search');
  search.placeholder='デッキ名やカード名を入力';
  const aiLaunchers=['ai-training-open','ai-deck-training-open','ai-deck-transfer-open'].map($).filter(Boolean);
  if(aiLaunchers.length){
    const details=document.createElement('details');details.id='deck-home-ai-tools';details.hidden=!showAITraining;
    const summary=document.createElement('summary');summary.id='deck-home-ai-toggle';
    const label=document.createElement('strong');label.textContent='AI育成';
    const hint=document.createElement('span');hint.textContent='練習・デッキ専用AI・共有';
    const chevron=document.createElement('span');chevron.className='deck-home-ai-chevron';chevron.setAttribute('aria-hidden','true');
    const options=document.createElement('div');options.className='deck-home-ai-options';options.append(...aiLaunchers);
    summary.append(label,hint,chevron);details.append(summary,options);home.insertBefore(details,grid);
  }
  const duel=$('ai-duel-open');if(duel)duel.hidden=!showAITraining;
  const listHeading=document.createElement('div');listHeading.className='deck-home-list-heading';
  const listTitle=document.createElement('h2');listTitle.id='deck-home-list-title';listTitle.textContent='保存済みデッキ';
  const listCount=document.createElement('span');listCount.id='deck-home-list-count';listCount.setAttribute('aria-live','polite');
  let managingDecks=false;
  const manageButton=document.createElement('button');
  manageButton.type='button';manageButton.id='deck-home-manage';
  manageButton.textContent='削除';
  manageButton.setAttribute('aria-pressed','false');
  manageButton.onclick=()=>{
    managingDecks=!managingDecks;
    manageButton.textContent=managingDecks?'削除終了':'削除';
    manageButton.setAttribute('aria-pressed',String(managingDecks));
    render();
  };
  const nav=home.querySelector('.deck-home-nav');
  nav.insertBefore(manageButton,nav.querySelector('.home-add'));
  listHeading.append(listTitle,listCount);home.insertBefore(listHeading,grid);grid.setAttribute('aria-labelledby',listTitle.id);

  async function json(path) {
    const response = await fetch(path);
    if (!response.ok) throw Error('対戦データを読み込めません。');
    return response.json();
  }
  const storage=window.PokecaDeckStorage;
  const catalog = Promise.all([saved.loadCatalog(),storage.ready()]).then(([result])=>result);
  // Delete only the selected saved-deck ID in the canonical storage transaction.
  // Complete the existing one-time import migration first so a deleted official
  // deck cannot be restored by the next launch. Source recipes remain intact.
  async function deleteDeck(deck,button) {
    if(!managingDecks || button.disabled || !window.confirm('「'+deck.name+'」を削除しますか？\n削除すると元に戻せません。'))return;
    button.disabled=true;
    try {
      const {cards:catalogCards}=await catalog;
      await storage.mutate(staged=>{
        window.PokecaDeckCodeImport.migrateImports(staged,catalogCards);
        const current=saved.read(staged);
        if(!current.decks.some(row=>row.id===deck.id))throw Error('対象のデッキが見つかりません。');
        staged.setItem(saved.key,JSON.stringify({...current,decks:current.decks.filter(row=>row.id!==deck.id)}));
      });
      render();
      status.textContent='「'+deck.name+'」を削除しました。';
    } catch(error) {
      status.textContent='削除できませんでした：'+error.message;
      button.disabled=false;
    }
  }
  function render() {
    if(!storage.isReady())return;
    grid.replaceChildren();
    const query = $('deck-home-search').value.trim().toLocaleLowerCase();
    let decks;
    try { decks = saved.read().decks; }
    catch (error) { status.textContent = error.message; return; }
    for (const deck of decks) {
      const matches = name => name?.toLocaleLowerCase().includes(query);
      if (query && !matches(deck.name) &&
          !saved.rows(deck).some(([id]) => matches((cards.get(id) || cards.archive?.get(id))?.name)) &&
          !saved.blocked(deck).some(row => matches(row.name))) continue;
      const tile = document.createElement('article');
      tile.className = 'deck-home-card';
      const card = saved.representative(deck,cards,plans);
      const image = document.createElement('img');
      image.src = card?.url || 'ui/card-back.svg';
      image.alt = card?.name || '';
      image.loading = 'lazy';
      const coverButton=document.createElement('button');
      coverButton.className='deck-cover';
      coverButton.setAttribute('aria-label',deck.name+'の内容を見る');
      coverButton.append(image);
      // Open the visual editor directly instead of the legacy text-only modal.
      coverButton.onclick=()=>{ location.href='deck-builder.html?deck='+encodeURIComponent(deck.id); };
      const title = document.createElement('h2');
      title.textContent = deck.name;
      const count = document.createElement('p');
      const total=saved.total(deck);
      count.className='deck-home-card-count';
      count.textContent = total + ' / 60枚';
      tile.dataset.complete=String(total===60);
      const edit = document.createElement('a');
      edit.className = 'home-button';
      edit.href = 'deck-builder.html?deck=' + encodeURIComponent(deck.id);
      edit.textContent = '編集する';
      const play = document.createElement('button');
      play.className = 'deck-home-play';
      play.textContent = '対戦する';
      play.onclick = () => prepare(deck.id,play);
      const actions = document.createElement('div');
      actions.className = 'deck-home-actions';
      const remove=document.createElement('button');
      remove.type='button';
      remove.className='deck-home-delete';
      remove.textContent='削除する';
      remove.setAttribute('aria-label',deck.name+'を削除する');
      remove.onclick=()=>void deleteDeck(deck,remove);
      if(managingDecks){
        coverButton.disabled=true;
        actions.append(remove);
      }else actions.append(edit,play);
      tile.append(coverButton,title,count,actions);
      grid.append(tile);
    }
    listCount.textContent=query?grid.childElementCount+' / '+decks.length+'件':decks.length+'件';
    if (grid.childElementCount) {
      status.textContent = managingDecks ? '削除するデッキを選んでください。' : '';
    } else if (!query) {
      status.textContent = '＋からデッキを作成できます。';
    } else {
      // The home search only covers saved decks. If the card itself is in the
      // catalog, say so and guide to the deck builder's card search; a bare
      // "no decks found" reads as "the card is not registered" (ノコッチ case).
      const catalogMatches = saved.catalogNameMatches ? saved.catalogNameMatches(cards, query) : [];
      if (catalogMatches.length) {
        const summary = catalogMatches.slice(0,3)
          .map(group => group.name + '（公式印刷版' + group.prints.length + '件）').join('、') +
          (catalogMatches.length > 3 ? ' ほか' : '');
        const link = document.createElement('a');
        link.href = 'deck-builder.html?new=1#search';
        link.textContent = 'カード検索を開く';
        status.replaceChildren(
          document.createTextNode('『' + query + '』を含むデッキはありません。カード自体は登録済みです：' + summary + '。デッキへの追加は '),
          link,
          document.createTextNode(' からできます。'));
      } else {
        status.textContent = '該当するデッキがありません。';
      }
    }
  }

  // Assemble both *chosen* 60-card print lists using the same official
  // readiness gate. Never swap a same-name print or silently use a fixed AI deck.
  function selectedManifest(value=opponentSelect.value,ownOnly=false) {
    if (!chosen || (!ownOnly && !value)) throw Error('対戦相手のデッキを選んでください。');
    const savedDecks = saved.read().decks;
    const mine = savedDecks.find(deck => deck.id === chosen.ownId);
    if (!mine) throw Error('自分の保存デッキが見つかりません。');
    function checkedEntries(deck,side) {
      const diagnosis=saved.diagnoseDeck(deck,chosen.cards,chosen.plans);
      if (diagnosis.issues.length) {
        const details=diagnosis.issues.map(item=>item.name+' ×'+item.count+' [ID '+item.id+'] — '+saved.diagnosisReason(item.reason));
        throw Error(side+'：'+deck.name+' — BLOCKED '+diagnosis.issues.length+'種類：'+details.join('／'));
      }
      try { return saved.matchEntries(deck,chosen.cards,chosen.plans); }
      catch(error) { throw Error(side+'：'+deck.name+' — '+error.message); }
    }
    const mineCards = checkedEntries(mine,'自分');
    const own={id:mine.id,name:mine.name,cards:mineCards};
    if(ownOnly)return own;
    let opponent;
    if (value.startsWith('saved:')) {
      const otherId = value.slice('saved:'.length);
      const other = savedDecks.find(deck => deck.id === otherId);
      if (!other) throw Error('相手の保存デッキが見つかりません。');
      opponent = {id:other.id,name:other.name,cards:checkedEntries(other,'相手')};
    } else if (validationUI && value.startsWith('fixed:')) {
      const index = Number(value.slice('fixed:'.length));
      if (!Number.isInteger(index) || index<0 || index>1 || !chosen.fixed.decks[index])
        throw Error('相手の固定デッキが見つかりません。');
      opponent = chosen.fixed.decks[index];
    } else throw Error('対戦相手のデッキを選んでください。');
    return {decks:[own,opponent]};
  }

  function showPlan(){
    $('opponent-plan')?.remove();
    if(blindRandom||!opponentSelect.value||!chosen)return;
    const box=document.createElement('details'),summary=document.createElement('summary');
    box.id='opponent-plan';
    summary.textContent='AIのデッキ解析を見る';
    box.append(summary);
    opponentCurrent.after(box);
    box.addEventListener('toggle',()=>{
      if(!box.open||box.children.length>1)return;
      const row=(title,items)=>{
        const p=document.createElement('p');
        p.textContent=title+'　'+(items.filter(Boolean).join(' ／ ')||'なし');
        box.append(p);
      };
      try{
        // A blocked print never enters the battle manifest. Show the existing
        // exact-print diagnosis rather than silently substituting a same-name card.
        if(opponentSelect.value.startsWith('saved:')){
          const deck=saved.read().decks.find(d=>d.id===opponentSelect.value.slice('saved:'.length));
          if(deck){
            const diagnosis=saved.diagnoseDeck(deck,chosen.cards,chosen.plans);
            if(diagnosis.issues.length){
              row('未解析（理由別）',diagnosis.issues.map(x=>x.name+' ×'+x.count+'：'+saved.diagnosisReason(x.reason)));
              row('戦略解析保留',['未照合・未接続のカードを修正するまで対戦できません']);
              return;
            }
          }
        }
        const a=window.Pokeca.previewDeck(selectedManifest().decks[1].cards);
        const fmt=r=>r&&r.name+'・'+r.move+'（'+(r.cost.join('')||'エネ不要')+'）'+r.condition;
        row('主力',[fmt(a.primary)]);
        row('第2の軸',[fmt(a.second)]);
        row('序盤',a.goals);
        row('代替候補',a.alternatives.map(fmt));
        row('エネルギー',a.roles.filter(x=>x.energy).map(x=>x.name+'×'+x.count));
        for(const role of ['補助','ドロー','検索','加速','妨害'])row(role,a.roles.filter(x=>x.roles.includes(role)).map(x=>x.name+'×'+x.count));
        row('連携',a.links);
        row('構成上の攻撃候補（場の条件は別途判定）',a.routes.map(fmt));
        row('候補外',a.excluded);
        const groups=[
          ['parsed','基本効果・組み合わせ（解析済み）'],
          ['conditional','条件付き（効果は解析済み、対戦中に判定）'],
          ['unknown','未解析（理由別）']
        ];
        for(const [category,title] of groups){
          const effects=a.effectAnalysis.filter(x=>x.category===category);
          const section=document.createElement('details'),heading=document.createElement('summary');
          section.dataset.effectCategory=category;
          heading.textContent=title+'　'+effects.length+'件';section.append(heading);
          if(category==='unknown')section.open=true;
          for(const effect of effects){
            const p=document.createElement('p');
            p.textContent=effect.label+'：'+(effect.commands.length?effect.commands.join(' → ')+' ／ ':'')+effect.reason;
            section.append(p);
          }
          box.append(section);
        }
        row('攻撃経路の追加確認',a.routeConditions.map(x=>x.label+'（'+x.reason+'）'));
      }catch(e){row('解析できません',[e.message]);}
    });
  }

  function syncOpponentRows() {
    if (validationUI) return;
    showPlan();
    opponentList.hidden=blindRandom;
    opponentRandom.setAttribute('aria-pressed',String(blindRandom));
    opponentRandom.textContent=blindRandom?'デッキを手動で選ぶ':'⤨ ランダム選択';
    $('deck-home-opponent-label').textContent=blindRandom?'ランダム対戦（非公開）':'相手のデッキ';
    let selectedLabel = '';
    for (const row of opponentList.children) {
      const radio = row.querySelector('input');
      const selected = !blindRandom && radio.value === opponentSelect.value;
      radio.checked = selected;
      row.classList.toggle('is-selected',selected);
      row.querySelector('.opponent-choice-state').textContent = selected ? '✓ 選択中' : '';
      if (selected) selectedLabel = row.querySelector('.opponent-choice-name').textContent;
    }
    opponentCurrent.textContent = blindRandom?'相手：ランダム（対戦まで非公開）':'相手：'+(selectedLabel || '未選択');
  }

  function addOpponentRow(deck,catalogCards) {
    const row = document.createElement('label');
    row.className = 'opponent-choice';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'deck-home-opponent-choice';
    radio.value = 'saved:'+deck.id;
    radio.setAttribute('aria-describedby','deck-home-match-status');
    radio.addEventListener('change',()=>{
      if (!radio.checked || blindRandom) return;
      opponentSelect.value = radio.value;
      refreshOpponent();
    });
    const image = document.createElement('img');
    image.src = saved.representative(deck,catalogCards,chosen?.plans || plans)?.url || 'ui/card-back.svg';
    image.alt = '';
    image.loading = 'lazy';
    const details = document.createElement('span');
    details.className = 'opponent-choice-details';
    const name = document.createElement('strong');
    name.className = 'opponent-choice-name';
    name.textContent = deck.name;
    const count = document.createElement('span');
    count.className = 'opponent-choice-count';
    count.textContent = saved.total(deck)+' / 60枚';
    details.append(name,count);
    const state = document.createElement('span');
    state.className = 'opponent-choice-state';
    state.setAttribute('aria-hidden','true');
    row.append(radio,image,details,state);
    opponentList.append(row);
  }

  function eligibleRandomOpponents() {
    if (!chosen || validationUI) return [];
    return saved.read().decks.filter(deck => {
      try {
        return !saved.diagnoseDeck(deck,chosen.cards,chosen.plans).issues.length &&
          saved.matchEntries(deck,chosen.cards,chosen.plans).length>0;
      } catch (_) { return false; }
    });
  }
  opponentRandom.addEventListener('click',()=>{
    if(validationUI)return;
    blindRandom=!blindRandom;
    // No opponent is drawn, selected, or described before the start action.
    opponentSelect.value='';
    refreshOpponent();
  });

  function refreshOpponent() {
    syncOpponentRows();
    window.PokecaMobile.refreshDeckAI?.(null);
    pending = null;
    startButton.disabled = true;
    if(blindRandom){
      // Deck-specific AI availability would disclose information about the draw.
      const ai=$('ai-training-mode');
      for(const [value,label] of [['deck-trained','デッキ専用育成AI'],['shared-trained','共有・復元AI']]){
        const option=Array.from(ai?.options||[]).find(o=>o.value===value);
        if(option){option.disabled=true;option.textContent=label+'（手動選択時のみ）';}
      }
      try{
        const mine=selectedManifest('',true);
        if(!eligibleRandomOpponents().length)throw Error('ランダム選択できる対戦可能なデッキがありません。');
        pending=true;
        matchStatus.textContent=mine.name+'（60枚） 対 ランダム（非公開）';
        startButton.disabled=false;
      }catch(error){matchStatus.textContent=error.message;}
      return;
    }
    if(!validationUI)opponentRandom.disabled=!eligibleRandomOpponents().length;
    if (!opponentSelect.value) {
      matchStatus.textContent = '対戦相手を選んでください。';
      return;
    }
    try {
      const manifest = selectedManifest();
      pending = manifest;
      const [mine,opponent] = manifest.decks;
      window.PokecaMobile.refreshDeckAI?.(opponent);
      matchStatus.textContent = mine.name+'（60枚） 対 '+opponent.name+'（60枚）';
      startButton.disabled = false;
    } catch (error) {
      matchStatus.textContent = error.message;
    }
  }

  async function prepare(id,button) {
    if (preparing || confirm.open) return;
    preparing = true;
    button.disabled = true;
    try {
      const decks = saved.read().decks;
      const deck = decks.find(entry => entry.id === id);
      if (!deck) throw Error('デッキが見つかりません。');
      matchData ||= Promise.all([catalog,validationUI ? json('./data/fixed-test-decks.json') : Promise.resolve(null)])
        .catch(error => { matchData = null; throw error; });
      const [{cards,plans},fixed] = await matchData;
      chosen = {ownId:id,cards,plans,fixed};
      blindRandom=false;
      pending = null;
      startButton.disabled = true;
      opponentSelect.replaceChildren();
      opponentList.replaceChildren();
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = '相手のデッキを選択';
      opponentSelect.append(placeholder);
      const savedGroup = document.createElement('optgroup');
      savedGroup.label = '保存済みデッキ';
      for (const opponent of decks) {
        const option = document.createElement('option');
        option.value = 'saved:'+opponent.id;
        option.textContent = opponent.name+'（'+saved.total(opponent)+'/60枚）';
        savedGroup.append(option);
        if (!validationUI) addOpponentRow(opponent,cards);
      }
      opponentSelect.append(savedGroup);
      // Only explicit developer validation mode exposes preset test opponents.
      if (validationUI) {
      const fixedGroup = document.createElement('optgroup');
      fixedGroup.label = '固定参照デッキ（検証用）';
      fixed.decks.forEach((opponent,index) => {
        const option = document.createElement('option');
        option.value = 'fixed:'+index;
        option.textContent = opponent.name+'（60枚・検証用）';
        fixedGroup.append(option);
      });
      opponentSelect.append(fixedGroup);
      }
      $('deck-home-selection').textContent = '自分：'+deck.name+'（'+saved.total(deck)+'/60枚）';
      opponentRandom.disabled=!eligibleRandomOpponents().length;
      refreshOpponent();
      confirm.returnValue = '';
      confirm.showModal();
    } catch (error) {
      chosen = null;
      pending = null;
      status.textContent = error.message;
    } finally {
      preparing = false;
      button.disabled = false;
    }
  }

  opponentSelect.addEventListener('change',()=>{if(!blindRandom)refreshOpponent();});
  confirm.addEventListener('close',async () => {
    const proceed = confirm.returnValue === 'start' && pending;
    const blind=blindRandom;
    blindRandom=false;
    pending = null;
    if (!proceed) { chosen = null; return; }
    let manifest;
    try {
      // Re-check saved print identity in case another tab edited either deck.
      if(blind){
        const candidates=eligibleRandomOpponents();
        if(!candidates.length)throw Error('ランダム選択できる対戦可能なデッキがありません。');
        const deck=candidates[Math.floor(Math.random()*candidates.length)];
        manifest=selectedManifest('saved:'+deck.id);
      }else manifest = selectedManifest();
    } catch (error) {
      status.textContent = blind?'対戦開始できません：デッキの保存状態を確認して、もう一度お試しください。':'対戦開始できません：'+error.message;
      chosen = null;
      return;
    }
    chosen = null;
    $('app').classList.add('preparing-match');
    history.pushState(null,'','#battle');
    route(false);
    try { await window.PokecaMobile.startSavedDeck(manifest); }
    catch (error) { $('app').classList.remove('preparing-match');location.hash = ''; route(false); status.textContent = 'BLOCKED · ' + error.message; }
  });

  function route(resume) {
    const battle = location.hash === '#battle';
    const enteringBattle=battle&&(!$('app').dataset.battleVisible);
    $('app').dataset.battleVisible=battle?'1':'';
    if(battle&&managingDecks){managingDecks=false;manageButton.textContent='削除';manageButton.setAttribute('aria-pressed','false');}
    home.hidden = battle;
    document.documentElement.classList.toggle("deck-home-active", !battle);
    $('app').hidden = !battle;
    if(enteringBattle){
      window.scrollTo(0,0);
      requestAnimationFrame(()=>window.scrollTo(0,0));
    }
    if (battle && resume) window.PokecaMobile.resumeBattle();
    if (!battle) { $('app').classList.remove('preparing-match');render(); }
  }
  $('battle-home').onclick = async event => {
    event.preventDefault();
    try { await window.PokecaMobile.returnToDecks(); location.hash = ''; }
    catch (error) { $('save-status').textContent = error.message; }
  };
  $('deck-home-search').oninput = render;
  window.addEventListener('hashchange', () => route(true));
  const refreshSaved=()=>{void storage.refresh().then(()=>route(false)).catch(error=>{status.textContent=error.message;});};
  window.addEventListener('pageshow',refreshSaved);
  window.addEventListener('focus',refreshSaved);
  window.addEventListener('pokeca-deck-ai-imported', () => {if(!home.hidden)render();});
  catalog.then(async result => {
    cards = result.cards;
    plans = result.plans;
    let restored=0, migrationError=null;
    try {restored=await storage.mutate(staged=>window.PokecaDeckCodeImport.migrateImports(staged,cards));}
    catch(error){migrationError=error;}
    if(!home.hidden) {
      render();
      if(migrationError)status.textContent='取り込み履歴の一覧反映を確認できません（'+migrationError.message+'）。保存履歴は変更していません。';
      else if(restored)status.textContent='保存済みの公式デッキ '+restored+'件を一覧に反映しました。';
    }
  }).catch(error => { status.textContent = error.message; });
  route(false);
})();
