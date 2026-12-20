'use strict';
// Only WebRTC signaling is framed here. Never pass a game or sync package.
// Each frame fits a medium-density QR even on a narrow phone display.
window.PokecaRtcQr=(()=>{
  const size=320,limit=65536;
  // Detect mixed or incomplete scans. This is not peer authentication.
  function tag(text){
    let h=2166136261;
    for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619);
    return (h>>>0).toString(16).padStart(8,'0');
  }
  function frames(text,role){
    if(!/^[A-Za-z0-9_-]+$/.test(text)||text.length>limit)throw Error('signal');
    const rt=window.Pokeca.onlineRealtime;
    if(rt.encodeSignal(rt.decodeSignal(text,role))!==text)throw Error('signal');
    const count=Math.ceil(text.length/size),key=tag(text);
    return Array.from({length:count},(_,i)=>
      ['PT1',role,key,i,count,text.slice(i*size,(i+1)*size)].join(':'));
  }
  function reader(role){
    let key='',pieces=new Map();
    return raw=>{
      const match=/^PT1:(offer|answer):([a-f0-9]{8}):(\d{1,3}):(\d{1,3}):([A-Za-z0-9_-]{1,320})$/.exec(raw);
      if(!match||match[1]!==role)throw Error(role==='offer'?'相手の招待・再接続用のQRコードを映してください。':'相手の応答用のQRコードを映してください。');
      const [, ,hash,index,total,data]=match,i=Number(index),n=Number(total);
      if(i>=n||n>Math.ceil(limit/size)||i*size+data.length>limit||i<n-1&&data.length!==size)
        throw Error('このコードは読み取れません。');
      if(key!==hash+':'+n){pieces.clear();key=hash+':'+n;}
      pieces.set(i,data);
      if(pieces.size<n)return {read:pieces.size,total:n};
      const text=Array.from({length:n},(_,j)=>pieces.get(j)).join('');
      pieces.clear();
      try{
        if(tag(text)!==hash)throw Error();
        frames(text,role);
      }catch{throw Error('接続情報が一致しません。もう一度映してください。');}
      return {text};
    };
  }
  function paint(canvas,data){
    const qr=RtcQrCodec.make(0,'M');
    qr.addData(data,'Byte');qr.make();
    const n=qr.getModuleCount(),unit=8;
    canvas.width=canvas.height=(n+8)*unit;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#000';
    for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))
      ctx.fillRect((x+4)*unit,(y+4)*unit,unit,unit);
  }
  let cleanups=[];
  function dispose(){for(const fn of cleanups.splice(0))fn();}
  function display(parent,text,role){
    const box=document.createElement('div');
    box.className='rtc-qr';
    parent.prepend(box);
    try{
      const parts=frames(text,role);
      box.innerHTML='<strong>近くの相手に見せる</strong><canvas aria-label="接続用QRコード"></canvas><p></p>';
      const canvas=box.querySelector('canvas'),note=box.querySelector('p');
      let i=0;
      function show(){
        paint(canvas,parts[i]);
        note.textContent=parts.length===1?'相手のカメラで読み取ってください。':
          (i+1)+' / '+parts.length+' 枚目 ・ 読み取りが終わるまで見せてください。';
      }
      show();
      if(parts.length===1)return;
      const pause=document.createElement('button'),next=document.createElement('button');
      pause.type=next.type='button';
      pause.textContent='自動切替を止める';next.textContent='次のQR';
      let auto=true;
      function advance(){i=(i+1)%parts.length;show();}
      const timer=setInterval(()=>{if(auto&&!parent.hidden&&!document.hidden)advance();},1200);
      cleanups.push(()=>clearInterval(timer));
      pause.onclick=()=>{auto=!auto;pause.textContent=auto?'自動切替を止める':'自動切替を再開';};
      next.onclick=advance;
      box.append(pause,next);
    }catch{box.textContent='QRを表示できません。下のコピーボタンで送ってください。';}
  }
  function scanner(input,submit,role){
    const box=document.createElement('div');
    box.className='rtc-qr';
    box.innerHTML='<button type="button" class="rtc-scan primary rtc-big">QRコードを読み取る</button><video muted playsinline hidden></video><p role="status"></p>';
    input.closest('label').before(box);
    const button=box.querySelector('button'),video=box.querySelector('video'),note=box.querySelector('p');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
    let generation=0,running=false,timer;
    function stop(){
      generation++;running=false;clearTimeout(timer);
      video.srcObject?.getTracks().forEach(track=>track.stop());
      video.srcObject=null;video.hidden=true;button.textContent='QRコードを読み取る';
      note.textContent='';
    }
    function fallback(denied){
      stop();
      note.textContent=(denied?'カメラの使用が許可されていません。':'カメラを使用できません。')+'相手から受け取った接続文字列を下の欄に貼り付けてください。';
    }
    function background(){if(document.hidden)stop();}
    document.addEventListener('visibilitychange',background);
    window.addEventListener('pagehide',stop);
    submit.addEventListener('click',stop);
    cleanups.push(()=>{stop();document.removeEventListener('visibilitychange',background);window.removeEventListener('pagehide',stop);submit.removeEventListener('click',stop);});
    button.onclick=async()=>{
      if(running){stop();return;}
      if(submit.disabled)return;
      if(!navigator.mediaDevices?.getUserMedia||!window.RtcQrCodec)return fallback(false);
      const session=++generation,read=reader(role);
      running=true;button.textContent='読み取りをやめる';note.textContent='カメラの使用を許可してください。';
      try{
        const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280}}});
        if(session!==generation){stream.getTracks().forEach(t=>t.stop());return;}
        video.srcObject=stream;video.muted=true;video.hidden=false;
        await video.play();
        if(session!==generation)return;
        note.textContent='QR全体を映してください。複数枚のときはそのままお待ちください。';
        function scan(){
          if(session!==generation)return;
          if(!box.isConnected||box.closest('[hidden]'))return stop();
          try{
            const w=video.videoWidth,h=video.videoHeight;
            if(w&&h&&video.readyState>=2){
              const side=Math.min(w,h),n=Math.min(side,800);
              if(canvas.width!==n||canvas.height!==n)canvas.width=canvas.height=n;
              ctx.drawImage(video,(w-side)/2,(h-side)/2,side,side,0,0,n,n);
              const result=RtcQrCodec.read(ctx.getImageData(0,0,n,n).data,n,n,{inversionAttempts:'dontInvert'});
              if(result){
                const part=read(result.data);
                if(part.text){
                  stop();
                  if(!submit.disabled){input.value=part.text;submit.click();}
                  return;
                }
                note.textContent=part.read+' / '+part.total+' 枚読み取りました。そのまま映してください。';
              }
            }
          }catch(error){note.textContent=error.message;}
          timer=setTimeout(scan,180);
        }
        stream.getVideoTracks()[0]?.addEventListener('ended',()=>{if(session===generation)fallback(false);},{once:true});
        scan();
      }catch(error){if(session===generation)fallback(error.name==='NotAllowedError');}
    };
    return stop;
  }
  return {display,scanner,dispose,frames,reader,paint};
})();
