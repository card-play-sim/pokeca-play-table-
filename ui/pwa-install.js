/* Install the existing PWA without changing its identity or saved data. */
(()=>{
 'use strict';
 let deferred=null,installed=false;
 const mode=window.matchMedia('(display-mode: standalone)');
 const standalone=()=>mode.matches||navigator.standalone===true||installed;
 const ios=()=>/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 function panel(){return document.getElementById('pwa-install-panel');}
 function button(){return document.getElementById('pwa-install-button');}
 function help(){return document.getElementById('pwa-install-help');}
 function render(){const el=panel();if(el)el.hidden=standalone();}
 function message(text){const el=help();if(el){el.textContent=text;el.hidden=false;}}
 window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();deferred=event;render();
 });
 window.addEventListener('appinstalled',()=>{installed=true;deferred=null;render();});
 mode.addEventListener?.('change',render);
 function bind(){
  const b=button();if(!b)return;
  render();
  b.addEventListener('click',async()=>{
   if(standalone()){render();return;}
   if(deferred){
    const event=deferred;deferred=null;b.disabled=true;
    try{
     await event.prompt();
     const choice=await event.userChoice;
     if(choice?.outcome==='accepted')message('インストールを選択しました。完了後、ホーム画面のアイコンから起動できます。');
     else message('インストールはキャンセルされました。ブラウザのメニューからも追加できます。');
    }catch(error){manual();}
    finally{b.disabled=false;}
   }else manual();
  });
 }
 function manual(){
  if(ios())message('iPhone・iPad：Safariでこのページを開き、共有ボタン →「ホーム画面に追加」→「Webアプリとして開く」（表示される場合）→ 追加。');
  else if(/Android/i.test(navigator.userAgent))message('Android：Chromeでこのページを開き、右上の︙→「アプリをインストール」または「ホーム画面に追加」。LINEなどのアプリ内ブラウザの場合は、先にChromeで開いてください。');
  else message('Chrome・Edgeのアドレスバーまたはメニューから「インストール」を選択してください。項目がない場合は、通常のブラウザで開き直してください。');
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind,{once:true});else bind();
})();
