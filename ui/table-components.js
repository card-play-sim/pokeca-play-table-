'use strict';
// Presentation only. All availability comes from the existing UI port.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.PokecaTableUI=factory();})(typeof window!=='undefined'?window:globalThis,()=>{
 const labels={use_ability:'特性',play_item:'使う',play_supporter:'使う',play_stadium:'使う',bench_basic:'出す',play_active_basic:'出す',evolve:'進化',attach_energy:'つける',attach_tool:'つける',attack:'ワザ'};
 function marks(options){return [...new Set((options||[]).filter(o=>(o.ok===true||o.enabled===true)&&o.ok!==false&&o.enabled!==false).map(o=>labels[o.action?.type]||(o.kind==='ability'?'特性':o.kind==='attack'?'ワザ':null)).filter(Boolean))];}
 function energyGroups(cards){const groups=new Map();for(const c of cards||[]){const special=c.isSpecial===true||c.energyType==='特殊';const label=special?(c.name||'特殊エネルギー'):(c.energyType||'不明');const key=(special?'special:':'basic:')+label;const g=groups.get(key)||{label,special,count:0};g.count++;groups.set(key,g);}return [...groups.values()];}
 function installZoom(doc,fieldDetails=()=>null){
  const dialog=doc.getElementById('card-zoom'),content=doc.getElementById('card-zoom-art');let timer=null,origin=null,until=0,held=false;
  function cancel(){clearTimeout(timer);timer=null;origin=null;}
  let parentCard=null;
  const title=doc.getElementById('card-zoom-title');
  const close=doc.getElementById('card-zoom-close');
  function copyArt(el){
    const images=[...(el.matches('img')?[el]:el.matches('.card')?el.querySelectorAll(':scope > img'):el.querySelectorAll('img'))].filter(i=>!i.hidden);
    const nodes=images.map(image=>{const copy=image.cloneNode(true);copy.removeAttribute('id');copy.removeAttribute('title');copy.draggable=false;copy.setAttribute('draggable','false');return copy;});
    if(!nodes.length){const fallback=el.querySelector('.card-fallback');nodes.push(fallback?fallback.cloneNode(true):doc.createTextNode(el.getAttribute('aria-label')||'カード画像なし'));}
    return nodes;
  }
  function reset(){content.replaceChildren();content.classList.remove('zoom-with-attachments','zoom-attachment-detail');close.setAttribute('aria-label','拡大を閉じる');close.textContent='✕';}
  function renderCard(model){
    reset();title.textContent=model.name;content.append(...model.art.map(node=>node.cloneNode(true)));
    if(!model.field)return;
    content.classList.add('zoom-with-attachments');
    const panel=doc.createElement('section');panel.className='zoom-attachments';
    const heading=doc.createElement('h3');heading.textContent='現在の装着カード';panel.append(heading);
    const summary=doc.createElement('p');summary.textContent='エネルギー '+model.field.energyCount+'枚・どうぐ '+model.field.toolCount+'枚';panel.append(summary);
    if(!model.field.rows.length){const empty=doc.createElement('p');empty.textContent='装着なし';panel.append(empty);}
    else{
      const grid=doc.createElement('div');grid.className='zoom-attachment-grid';
      for(const row of model.field.rows){
        const button=doc.createElement('button');button.type='button';button.className='zoom-attachment-card';button.setAttribute('aria-label',row.name+' '+row.count+'枚を拡大');
        const art=doc.createElement('span');art.className='zoom-attachment-art';art.innerHTML=row.art;
        const label=doc.createElement('span');label.className='zoom-attachment-name';label.textContent=row.name+' ×'+row.count;
        button.append(art,label);button.onclick=()=>{
          if(Date.now()<until)return;
          const nodes=copyArt(art);parentCard={model,scroll:content.scrollTop};
          reset();content.classList.add('zoom-attachment-detail');title.textContent=row.name;content.append(...nodes);
          close.setAttribute('aria-label','ポケモンの拡大に戻る');close.textContent='←';
        };grid.append(button);
      }panel.append(grid);
    }
    content.append(panel);content.scrollTop=0;
  }
  function open(el){
    const field=fieldDetails(el);
    const source=field&&!el.matches('.card')?(el.querySelector('.deck-selection-art')||el.closest('[data-zoom-field-id]')?.querySelector('.deck-selection-art')||el):el;
    const art=copyArt(source);parentCard=null;
    renderCard({name:field?.name||el.dataset.cardName||el.getAttribute('aria-label')||art[0]?.alt||'カード拡大',art,field});
    until=Date.now()+800;held=true;if(!dialog.open)dialog.showModal();
  }
  function backOrClose(){if(parentCard){const {model,scroll}=parentCard;parentCard=null;renderCard(model);content.scrollTop=scroll;}else dialog.close();}
  close.onclick=backOrClose;
  dialog.addEventListener('cancel',e=>{if(parentCard){e.preventDefault();backOrClose();}});
  dialog.addEventListener('close',()=>{parentCard=null;});
  dialog.addEventListener('click',e=>{if(e.target===dialog||e.target===content)backOrClose();});
  // Native Android image menus must never appear over the zoomed card.
  dialog.addEventListener('contextmenu',e=>e.preventDefault(),true);
  dialog.addEventListener('dragstart',e=>e.preventDefault(),true);
  doc.addEventListener('contextmenu',e=>{const el=e.target.closest('.card,.discard-card,.detail-art,.opening-card-art,.selection-card-art,.fixed-image-card,#card-zoom');if(el){e.preventDefault();if(!dialog.open&&el.id!=='card-zoom')open(el);}},true);
  doc.addEventListener('pointerdown',e=>{if(e.button!==0)return;const el=e.target.closest('.discard-card,.detail-art,.opening-card-art,.selection-card-art,.fixed-image-card');if(!el||!el.querySelector('img,.card-fallback'))return;origin={x:e.clientX,y:e.clientY};timer=setTimeout(()=>open(el),480);},true);
  doc.addEventListener('pointermove',e=>{if(origin&&Math.hypot(e.clientX-origin.x,e.clientY-origin.y)>8)cancel();},true);
  doc.addEventListener('pointerup',()=>{cancel();if(held){until=Date.now()+700;held=false;}},true);doc.addEventListener('pointercancel',cancel,true);
  doc.addEventListener('click',e=>{if(Date.now()<until&&!e.target.closest('#card-zoom')){e.preventDefault();e.stopImmediatePropagation();}},true);
  return {open};
 }
 return {marks,energyGroups,installZoom};
});
