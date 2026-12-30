'use strict';
// Presentation only. All availability comes from the existing UI port.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.PokecaTableUI=factory();})(typeof window!=='undefined'?window:globalThis,()=>{
 const labels={use_ability:'特性',play_item:'使う',play_supporter:'使う',play_stadium:'使う',bench_basic:'出す',play_active_basic:'出す',evolve:'進化',attach_energy:'つける',attach_tool:'つける',attack:'ワザ'};
 function marks(options){return [...new Set((options||[]).filter(o=>(o.ok===true||o.enabled===true)&&o.ok!==false&&o.enabled!==false).map(o=>labels[o.action?.type]||(o.kind==='ability'?'特性':o.kind==='attack'?'ワザ':null)).filter(Boolean))];}
 function energyGroups(cards){const groups=new Map();for(const c of cards||[]){const special=c.isSpecial===true||c.energyType==='特殊';const label=special?(c.name||'特殊エネルギー'):(c.energyType||'不明');const key=(special?'special:':'basic:')+label;const g=groups.get(key)||{label,special,count:0};g.count++;groups.set(key,g);}return [...groups.values()];}
 function installZoom(doc){
  const dialog=doc.getElementById('card-zoom'),content=doc.getElementById('card-zoom-art');let timer=null,origin=null,until=0,held=false,releaseClick=false;
  function cancel(){clearTimeout(timer);timer=null;origin=null;}
  function open(el){const zoomId=el.dataset?.zoomCardId||el.closest?.('[data-zoom-card-id]')?.dataset?.zoomCardId;if(zoomId){const esc=window.CSS?.escape?CSS.escape(zoomId):zoomId;const board=doc.querySelector('.card[data-card-id="'+esc+'"]:not([data-hand])');if(board)el=board;}const images=[...(el.matches('img')?[el]:el.matches('.card')?el.querySelectorAll(':scope > img'):el.querySelectorAll('img'))].filter(i=>!i.hidden);content.replaceChildren();content.classList.remove('has-attachments');for(const image of images){const copy=image.cloneNode(true);copy.removeAttribute('id');copy.removeAttribute('title');copy.draggable=false;copy.setAttribute('draggable','false');content.append(copy);}if(!images.length){const fallback=el.querySelector('.card-fallback');content.append(fallback?fallback.cloneNode(true):doc.createTextNode(el.getAttribute('aria-label')||'カード画像なし'));}
   // A field Pokémon's zoom also lists its attached Energy and Tools by
   // name, so a long press answers "what is attached?" without relying on
   // the small board thumbnails.
   const cardEl=el.matches('.card')?el:el.closest?.('.card');
   // A field Pokémon's zoom also states the damage it has taken and its
   // remaining HP, read from the board card's own badges.
   const hpEl=cardEl?.querySelector('.field-hp');
   if(cardEl&&hpEl){
    content.classList.add('has-attachments');
    const status=doc.createElement('section');status.className='zoom-status';status.setAttribute('aria-label','現在の状態');
    const dmg=Number(cardEl.querySelector('.field-damage')?.textContent||0);
    const remain=hpEl.querySelector('strong')?.textContent?.trim()||'';
    const total=(hpEl.querySelector('.hp-total')?.textContent||'').replace('/','').trim();
    const hpText=remain&&total?`残りHP ${remain}/${total}`:'';
    status.textContent=(dmg>0?`受けているダメージ ${dmg}`:'ダメージなし')+(hpText?`（${hpText}）`:'');
    content.append(status);
   }
   const attached=cardEl?[...cardEl.querySelectorAll('.attached-energy-card')]:[];
   if(attached.length){
    content.classList.add('has-attachments');
    const panel=doc.createElement('section');panel.className='zoom-attachments';panel.setAttribute('aria-label','付いているカード');
    const heading=doc.createElement('h3');heading.textContent=(cardEl.dataset.cardName||'このポケモン')+' 付いているカード';panel.append(heading);
    const list=doc.createElement('ul');
    for(const thumb of attached){
     const row=doc.createElement('li');row.className='zoom-attachment';row.dataset.attachedKind=thumb.dataset.attachedKind||'';
     const art=doc.createElement('span');art.className='zoom-attachment-art';
     const source=[...thumb.querySelectorAll('img')].find(i=>!i.hidden);
     if(source){const copy=source.cloneNode(true);copy.removeAttribute('id');copy.removeAttribute('title');copy.draggable=false;copy.setAttribute('draggable','false');art.append(copy);}
     else{const fallback=thumb.querySelector('.art-load-fallback:not([hidden]),.card-fallback');if(fallback)art.append(fallback.cloneNode(true));}
     row.append(art);
     const name=doc.createElement('span');name.className='zoom-attachment-name';name.textContent=thumb.dataset.attachedName||thumb.getAttribute('title')||'カード';row.append(name);
     const count=Number(thumb.dataset.attachedCount||1);
     const kind=doc.createElement('span');kind.className='zoom-attachment-kind';kind.textContent=thumb.dataset.attachedKind==='tool'?'どうぐ':thumb.dataset.attachedKind==='special-energy'?'特殊エネルギー':'エネルギー';row.append(kind);
     const badge=doc.createElement('span');badge.className='zoom-attachment-count';badge.textContent=count+'枚';row.append(badge);
     list.append(row);
    }
    panel.append(list);content.append(panel);
   }
   doc.getElementById('card-zoom-title').textContent=el.dataset.cardDisplayName||el.dataset.cardName||el.getAttribute('aria-label')||images[0]?.alt||'カード拡大';until=Date.now()+800;held=true;if(!dialog.open)dialog.showModal();}
  doc.getElementById('card-zoom-close').onclick=()=>dialog.close();
  // Tapping anywhere in the zoom (the card art itself or the area around
  // it) closes it; the close button keeps its own handler. Only the click
  // produced by lifting the long-press finger is ignored (releaseClick).
  dialog.addEventListener('click',e=>{if(releaseClick){releaseClick=false;return;}if(e.target.closest('#card-zoom-close'))return;dialog.close();});
  // Native Android image menus must never appear over the zoomed card.
  dialog.addEventListener('contextmenu',e=>e.preventDefault(),true);
  dialog.addEventListener('dragstart',e=>e.preventDefault(),true);
  doc.addEventListener('contextmenu',e=>{const el=e.target.closest('.card,.discard-card,.detail-art,.opening-card-art,.selection-card-art,.fixed-image-card,.setup-card-art,#card-zoom');if(el){e.preventDefault();if(!dialog.open&&el.id!=='card-zoom')open(el);}},true);
  doc.addEventListener('pointerdown',e=>{releaseClick=false;if(e.button!==0)return;const el=e.target.closest('.discard-card,.detail-art,.opening-card-art,.selection-card-art,.fixed-image-card,.setup-card-art');if(!el||!el.querySelector('img,.card-fallback'))return;origin={x:e.clientX,y:e.clientY};timer=setTimeout(()=>open(el),480);},true);
  doc.addEventListener('pointermove',e=>{if(origin&&Math.hypot(e.clientX-origin.x,e.clientY-origin.y)>8)cancel();},true);
  // Only the click produced by lifting the long-press finger is ignored:
  // it arrives before the next frame and before any new pointerdown, so
  // clearing on both keeps a deliberate background tap closing the zoom.
  doc.addEventListener('pointerup',()=>{cancel();if(held){until=Date.now()+700;held=false;releaseClick=true;requestAnimationFrame(()=>{releaseClick=false;});}},true);doc.addEventListener('pointercancel',()=>{cancel();held=false;},true);
  doc.addEventListener('click',e=>{if(Date.now()<until&&!e.target.closest('#card-zoom')){e.preventDefault();e.stopImmediatePropagation();}},true);
  return {open};
 }
 return {marks,energyGroups,installZoom};
});
