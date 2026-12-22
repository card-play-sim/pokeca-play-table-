(() => {
  'use strict';
  const key = 'pokeca.deck-builder.v1';
  function read(storage = window.PokecaDeckStorage?.read || localStorage) {
    const saved = JSON.parse(storage.getItem(key) || '{"decks":[]}');
    if (!Array.isArray(saved?.decks)) throw Error('保存形式が不正です');
    return saved;
  }
  const rows = deck => Object.entries(deck.cards || {});
  const blocked = deck => deck.blocked || [];
  const total = deck => [...rows(deck).map(([,count]) => count), ...blocked(deck).map(row => row.count)]
    .reduce((sum,count) => sum + count,0);
  const basicEnergy = card => card.category === 'energy' && card.basicEnergy === true;
  // Catalog-wide name lookup for the deck-home search box. The home search
  // itself only finds saved decks (by deck name or by cards already in a
  // deck); when nothing matches, this lookup distinguishes "the card is not
  // registered" from "no saved deck uses it yet", so the home screen can say
  // the card exists and point to the deck builder's card search instead of a
  // bare "no decks found". Returns [{name, prints:[card, ...]}] sorted by name.
  function catalogNameMatches(cards, query) {
    const needle = String(query ?? '').trim().toLocaleLowerCase();
    if (!needle || !cards || typeof cards.values !== 'function') return [];
    const byName = new Map();
    for (const card of cards.values()) {
      if (!card?.name || !card.name.toLocaleLowerCase().includes(needle)) continue;
      const group = byName.get(card.name) || {name:card.name,prints:[]};
      group.prints.push(card);
      byName.set(card.name, group);
    }
    return [...byName.values()].sort((a,b) => a.name.localeCompare(b.name,'ja'));
  }
  function cover(deck,cards) {
    if (deck.cards?.[deck.coverCardId] > 0) {
      const selected = cards.get(deck.coverCardId) || cards.archive?.get(deck.coverCardId);
      if (selected) return selected;
    }
    return rows(deck).map(([id]) => cards.get(id) || cards.archive?.get(id)).find(Boolean);
  }
  // Fallback damage reading used only when the engine estimate is unavailable
  // (e.g. unit tests without the bundle). The browser path prefers
  // Pokeca.printedDamageEstimate so picker and AI judge damage identically.
  function fallbackDamage(attack) {
    const raw = String(attack?.damage ?? '').normalize('NFKC').replace(/[−－]/g,'-').trim();
    const parsed = /^(\d+)([×x+\-])?$/.exec(raw);
    if (!parsed) return 0;
    const base = Number(parsed[1]);
    if (parsed[2] === '×' || parsed[2] === 'x') return base * 3;
    if (parsed[2] === '-') return Math.round(base * 0.7);
    return base;
  }
  // Representative card for deck pickers: the deck's main axis. Evolution
  // lines are grouped through plan facts (evolvesFrom), each line is scored
  // by its strongest estimated attack damage times the square root of its
  // copy investment, and the winning line is represented by its highest
  // evolution stage. A user-chosen cover card always wins. Without plans
  // this degrades to cover() so callers can use it unconditionally.
  function representative(deck,cards,plans,estimateDamage) {
    if (deck.cards?.[deck.coverCardId] > 0) {
      const selected = cards.get(deck.coverCardId) || cards.archive?.get(deck.coverCardId);
      if (selected) return selected;
    }
    if (!plans) return cover(deck,cards);
    const estimate = typeof estimateDamage === 'function' ? estimateDamage
      : (typeof window !== 'undefined' && window.Pokeca?.printedDamageEstimate)
        ? attack => window.Pokeca.printedDamageEstimate(attack).damage
        : fallbackDamage;
    const entries = [];
    for (const [id,count] of rows(deck)) {
      const card = cards.get(id) || cards.archive?.get(id);
      const record = plans.get(String(id));
      if (!card || !record || record.category !== 'pokemon') continue;
      const power = Math.max(0, ...(record.attacks || []).map(attack => {
        try { return Number(estimate(attack)) || 0; } catch (_) { return fallbackDamage(attack); }
      }));
      entries.push({id:String(id),card,count,power,
        stage:Number(record.facts?.stage) || 0,
        name:record.deckName || card.name,
        evolvesFrom:record.facts?.evolvesFrom || null});
    }
    if (!entries.length) return cover(deck,cards);
    const byName = new Map(entries.map(entry => [entry.name,entry]));
    const rootOf = entry => {
      let current = entry;
      const seen = new Set([current.name]);
      while (current.evolvesFrom && byName.has(current.evolvesFrom) && !seen.has(current.evolvesFrom)) {
        current = byName.get(current.evolvesFrom);
        seen.add(current.name);
      }
      return current.name;
    };
    const lines = new Map();
    for (const entry of entries) {
      const root = rootOf(entry);
      const line = lines.get(root) || {root,copies:0,power:0,members:[]};
      line.copies += entry.count;
      line.power = Math.max(line.power,entry.power);
      line.members.push(entry);
      lines.set(root,line);
    }
    const ranked = [...lines.values()].map(line => ({
      ...line,
      score: line.power * Math.sqrt(line.copies),
      face: [...line.members].sort((a,b) =>
        b.stage - a.stage || b.power - a.power || b.count - a.count ||
        a.name.localeCompare(b.name,'ja'))[0],
    })).sort((a,b) =>
      b.score - a.score || b.power - a.power || b.copies - a.copies ||
      a.root.localeCompare(b.root,'ja'));
    return ranked[0].face.card;
  }
  function plansFrom(base,extensions) {
    const plans = new Map();
    for (const record of [...base.records,...extensions.records]) {
      const id=String(record.officialCardId);
      if (plans.has(id) || !/^[1-9][0-9]*$/.test(id) ||
          !/^[a-f0-9]{64}$/.test(record.source?.sha256) || record.deckPrintAdopted !== false ||
          !(record.category === 'pokemon' ? record.attacks?.length &&
            [...record.attacks,...record.abilities].every(effect=>effect.plan) : record.mainPlan)) {
        throw Error('対戦効果の公式証跡を照合できません。');
      }
      plans.set(id,record);
    }
    return plans;
  }
  let catalogPromise = null;
  function loadCatalog() {
    // Share one in-flight load between concurrent callers (pickers, battle
    // starts), but clear the slot as soon as it settles so the next caller
    // fetches fresh catalog data. Pinning the first load for the whole
    // session would hide later data changes (and breaks tests that replay
    // historical catalog states by intercepting the data requests).
    if (!catalogPromise) {
      catalogPromise = (async () => {
        const importer = window.PokecaDeckCodeImport;
        const [cards,response,extensionResponse] = await Promise.all([
          importer.loadCatalog(), fetch('./data/reference-effects/plans.json'),
          fetch('./data/effect-extensions/compiled.json')
        ]);
        if (!response.ok || !extensionResponse.ok) throw Error('対戦用の公式カード情報を読み込めません。');
        return {cards,plans:plansFrom(await response.json(),await extensionResponse.json())};
      })();
      const clear = () => { catalogPromise = null; };
      catalogPromise.then(clear,clear);
    }
    return catalogPromise;
  }
  function connectionError(id,card,record) {
    if (!record) return 'NO_EFFECT_PLAN';
    if (!card || String(record.officialCardId)!==String(id) || card.name!==record.name ||
        card.url!==record.imageSourceUrl ||
        (record.regulationMark && record.regulationMark!==card.regulationMark)) return 'PRINT_IDENTITY_CONFLICT';
    const category=({goods:'item',support:'supporter'})[card.category]||card.category;
    const recordCategory=({goods:'item',support:'supporter'})[record.category]||record.category;
    const extension=record.source?.kind==='saved-official-extension'&&record.set==='OFFICIAL_PAGE_REFERENCE';
    if (category!==recordCategory ||
        (!extension&&card.pack&&record.set&&card.pack!==record.set) ||
        (card.number&&record.cardNumber&&card.number!==record.cardNumber)) return 'PRINT_IDENTITY_CONFLICT';
    return '';
  }
  // Recheck stored unresolved official IDs against the current catalog without
  // mutating the saved deck, substituting prints, or bypassing effect checks.
  function refreshBlockedPrints(deck,cards) {
    if (!blocked(deck).length) return deck;
    const importer=window.PokecaDeckCodeImport;
    if (!importer?.matchCatalog) return deck;
    const next={...deck,cards:{...deck.cards},categories:{...deck.categories},blocked:[]};
    let changed=false;
    for (const row of blocked(deck)) {
      const id=String(row.officialCardId||'');
      if (!/^[1-9][0-9]*$/.test(id)||!Number.isSafeInteger(row.count)||row.count<1) {
        next.blocked.push(row); continue;
      }
      const exact=importer.matchCatalog({source:'official-recipe-html',cards:[{...row,officialCardId:id}]},cards).cards[0];
      const card=cards.get(id);
      if (exact?.identityStatus!=='CONFIRMED'||!card||String(card.id)!==id||String(exact.officialCardId)!==id) {
        next.blocked.push(row); continue;
      }
      const prior=next.cards[id]??0;
      if (!Number.isSafeInteger(prior)||prior<0||!Number.isSafeInteger(prior+row.count)) {
        next.blocked.push(row); continue;
      }
      next.cards[id]=prior+row.count;
      const category=card.category;
      next.categories[id]=({item:'goods',supporter:'support'})[category]||category||row.category||'unclassified';
      changed=true;
    }
    return changed?next:deck;
  }
  // Diagnose the exact same card-print gate that matchEntries() uses. This
  // never substitutes a same-name print or weakens its official proof rules.
  function diagnoseDeck(deck,cards,plans) {
    deck=refreshBlockedPrints(deck,cards);
    const issues = [];
    const legal = new Set();
    for (const [id,count] of rows(deck)) {
      const card = cards.get(id);
      const archive = cards.archive?.get(id);
      const record = plans.get(id);
      const reason = connectionError(id,card,record);
      if (reason) issues.push({
        id:String(id),count,name:card?.name || archive?.name || 'カードID '+id,
        category:card?.category || archive?.category || 'unknown',reason
      });
      else if (record.category === 'pokemon' && record.facts?.basic === true) legal.add(String(id));
    }
    for (const item of blocked(deck)) {
      issues.push({
        id:String(item.officialCardId || ''),count:item.count,
        name:item.name || 'カードID '+(item.officialCardId || ''),
        category:item.category || 'unknown',reason:item.reason || 'OFFICIAL_PRINT_UNVERIFIED'
      });
    }
    const count = total(deck);
    const composition = compositionError(deck,cards,plans);
    const opening = count===60 && !issues.length && !legal.size ? 'NO_BASIC_POKEMON' : '';
    return {total:count,issues,compositionError:composition,
      deckReady:count===60&&!issues.length&&!composition&&!opening,
      openingError:opening};
  }
  const diagnosisReason = reason => ({
    NO_EFFECT_PLAN:'公式効果の接続待ち',
    PRINT_IDENTITY_CONFLICT:'印刷版・公式画像の照合不一致',
    OFFICIAL_PRINT_UNVERIFIED:'公式印刷版を未照合',
    OFFICIAL_PRINT_NOT_FOUND:'公式印刷版の登録待ち',
    OUT_OF_REGULATION:'使用可能なレギュレーションの照合待ち',
    AMBIGUOUS_PRINT:'公式印刷版を特定できません'
  })[reason] || '公式カード情報の照合待ち';

  // Text-only export is opt-in. No device deck data is sent to GitHub or any
  // remote service automatically.
  function diagnosticText(deck,cards,plans) {
    deck=refreshBlockedPrints(deck,cards);
    const result=diagnoseDeck(deck,cards,plans);
    const header=['ポケカ・デッキ対戦診断','デッキ: '+(deck.name||'名称未設定'),
      '合計: '+result.total+'/60枚',
      '未対応・未照合: '+result.issues.length+'種類'];
    if(result.compositionError)header.push('デッキ構成: '+result.compositionError);
    if(result.openingError)header.push('対戦開始: たねポケモンがありません');
    header.push('', '未対応の公式印刷版:');
    if(!result.issues.length)header.push('なし');
    for(const item of result.issues)
      header.push(item.name+' ×'+item.count+' [ID '+item.id+'] / '+diagnosisReason(item.reason));
    header.push('','全カード構成（公式印刷版IDと枚数）:');
    for(const [id,count] of rows(deck)) {
      const card=cards.get(id)||cards.archive?.get(id);
      header.push((card?.name||'カードID '+id)+' ×'+count+' [ID '+id+']');
    }
    for(const item of blocked(deck))
      header.push((item.name||'カードID '+item.officialCardId)+' ×'+item.count+' [未照合ID '+item.officialCardId+']');
    return header.join('\n');
  }

  // Audits only the current I/J priority scope. H and historical prints are excluded.
  // An existing plan is evidence of connection, not proof of successful execution.
  function auditIJCoverage(cards,plans) {
    const result = {I:{total:0,connected:0,missing:0},J:{total:0,connected:0,missing:0}};
    for (const [id,card] of cards) {
      const mark = card.regulationMark;
      if (mark !== 'I' && mark !== 'J') continue;
      const bucket = result[mark];
      bucket.total++;
      const record = plans.get(String(id));
      const connected = !connectionError(id,card,record);
      bucket[connected ? 'connected' : 'missing']++;
    }
    return result;
  }
  // Shared deck-composition rules used before editing and when starting a match.
  function compositionError(deck,cards,plans) {
    if (rows(deck).some(([,count]) => !Number.isSafeInteger(count) || count < 1)) return '枚数が不正です。';
    if (total(deck)>60) return '60枚まで追加できます。';
    const names=new Map();
    let radiant=0, aceSpec=0;
    for(const [id,count] of rows(deck)){
      const card=cards.get(id);
      if(!card)continue;
      if(!basicEnergy(card)){
        const combined=(names.get(card.name)||0)+count;
        if(combined>4)return card.name+'は同名4枚制限です。';
        names.set(card.name,combined);
      }
      if(card.category==='pokemon'&&card.name.startsWith('かがやく'))radiant+=count;
      if(card.aceSpec === true)aceSpec+=count;
    }
    if(aceSpec>1)return 'ACE SPECはデッキに1枚までです。';
    if(radiant>1)return 'かがやくポケモンはデッキに1枚までです。';
    return '';
  }
  function matchEntries(deck,cards,plans) {
    deck=refreshBlockedPrints(deck,cards);
    if (total(deck) !== 60 || rows(deck).some(([,count]) => !Number.isInteger(count) || count < 1)) {
      throw Error('デッキを60枚にしてください。');
    }
    if (blocked(deck).length) {
      const details=blocked(deck).map(row=>(row.name||'カードID '+row.officialCardId)+' ×'+row.count+' [ID '+row.officialCardId+'] — '+diagnosisReason(row.reason||'OFFICIAL_PRINT_UNVERIFIED'));
      throw Error('BLOCKED · 未照合のカード：'+details.join('／'));
    }
    const error = compositionError(deck,cards,plans);
    if(error)throw Error(error);
    let basics = false;

    const entries = rows(deck).map(([id,count]) => {
      const card = cards.get(id);
      const record = plans.get(id);
      const reason = connectionError(id,card,record);
      if (reason) {
        // Preserve exact print identity: a same-name plan is not proof of equivalent effects.
        const reasonLabel = reason === 'NO_EFFECT_PLAN' ? '公式効果計画なし' : '印刷版の公式照合不一致';
        throw Error('BLOCKED · ' + reasonLabel + ': ' + (card?.name || id) + ' [ID ' + id + ']');
      }
      if (record.category === 'pokemon' && record.facts?.basic === true) basics = true;
      return {name:record.deckName,category:record.category,count,referenceOfficialCardId:id};
    });
    if (!basics) throw Error('たねポケモンを1枚以上入れてください。');
    return entries;
  }
  window.PokecaSavedDecks = {key,read,rows,blocked,total,basicEnergy,cover,representative,plansFrom,loadCatalog,connectionError,refreshBlockedPrints,diagnoseDeck,diagnosisReason,diagnosticText,auditIJCoverage,compositionError,matchEntries,catalogNameMatches};
})();
