// Serve the repo at http://127.0.0.1:8765. Requires playwright with Chromium and werift@0.29.4.
// Real loopback peers allow testing even on CI hosts without a network interface.
'use strict';
const {chromium,devices}=require('playwright');
const {RTCPeerConnection}=require('werift');
const fs=require('node:fs'),assert=require('node:assert/strict');
const wait=require('node:timers/promises').setTimeout;
async function seat(browser){
  const page=await browser.newPage({...devices['Pixel 5'],serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>console.error(e.message));
  const state={page};
  await page.exposeFunction('peer',async(method,d)=>{
    if(method==='new'){
      await state.pc?.close();
      const pc=state.pc=new RTCPeerConnection({iceServers:[],iceUseDefaultStunServer:false,iceAdditionalHostAddresses:['127.0.0.1']});
      pc.ondatachannel=e=>{e.channel.onmessage=m=>state.received=m.data;};
      return;
    }
    const pc=state.pc;
    if(method==='offer'){state.channel=pc.createDataChannel('pokeca-online');return pc.createOffer();}
    if(method==='answer')return pc.createAnswer();
    if(method==='remote'){await pc.setRemoteDescription(d);return;}
    await pc.setLocalDescription(d);
    return {type:d.type,sdp:pc.localDescription.sdp};
  });
  await page.addInitScript(()=>{
    navigator.clipboard.writeText=async text=>{window.copied=text;};
    window.RTCPeerConnection=class{
      iceGatheringState='complete';
      ready=peer('new');
      createDataChannel(){return {readyState:'connecting'};}
      async createOffer(){await this.ready;return peer('offer');}
      createAnswer(){return peer('answer');}
      async setLocalDescription(d){
        this.localDescription=await peer('local',d);
        this.signalingState=d.type==='offer'?'have-local-offer':'stable';
      }
      async setRemoteDescription(d){await this.ready;await peer('remote',d);}
      close(){}
    };
  });
  await page.route('**/ui/mobile.js*',route=>route.fulfill({contentType:'application/javascript',
    body:fs.readFileSync('ui/mobile.js','utf8').replace('window.PokecaMobile={','window.PokecaMobile={rtcHostOffer,rtcSignalSheet,rtcGuestJoin,rtcHostApplyAnswer,')}));
  await page.goto('http://127.0.0.1:8765/');
  await page.waitForFunction(()=>window.PokecaMobile);
  return state;
}
async function transfer(from,to,qr,offer){
  const value=await from.inputValue('#rtc-out');
  assert.match(await from.innerText('.rtc-qr-warning'),/対戦相手だけ/);
  const field=offer?'#rtc-join-in':'#rtc-in';
  if(qr){
    const urls=await from.evaluate(()=>{
      const box=document.querySelector('#rtc-step1 .rtc-qr');
      const [pause,next]=box.querySelectorAll('button');
      pause.click();
      const count=Number(box.querySelector('p').textContent.split(' / ')[1].split(' ')[0]);
      return Array.from({length:count},()=>{const url=box.querySelector('canvas').toDataURL();next.click();return url;});
    });
    assert(urls.length>1);
    await to.evaluate(urls=>{
      window.stream=null;
      navigator.mediaDevices.getUserMedia=async()=>{
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=640;
        const ctx=canvas.getContext('2d');
        const images=await Promise.all(urls.map(async url=>{const im=new Image();im.src=url;await im.decode();return im;}));
        const stream=window.stream=canvas.captureStream(10);
        let i=0;
        const timer=setInterval(()=>{
          if(!stream.active)return clearInterval(timer);
          ctx.drawImage(images[i++%images.length],0,0,640,640);
        },600);
        return stream;
      };
    },urls);
    await to.click('.rtc-scan');
    await to.waitForFunction(()=>window.stream&&!stream.active);
  }else{
    await from.click('#rtc-copy-main');
    const text=await from.evaluate(()=>window.copied);
    assert(text===value);
    await to.fill(field,text);
    await to.click(offer?'#rtc-join-go':'#rtc-apply');
  }
  if(offer)await to.waitForSelector('#rtc-out',{state:'attached'});
  else await to.waitForFunction(()=>document.querySelector('#rtc-note').textContent.includes('取り込みました'));
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
  const host=await seat(browser),guest=await seat(browser),a=host.page,b=guest.page;
  try{
    for(const mode of ['QR','paste','reconnect QR']){
      await a.evaluate(async restart=>{
        const m=PokecaMobile,payload=await m.rtcHostOffer({restart});
        m.rtcSignalSheet({title:'接続',body:'',payload,applyLabel:'応答を取り込む',onApply:m.rtcHostApplyAnswer});
      },mode==='reconnect QR');
      await b.evaluate(()=>PokecaMobile.rtcGuestJoin());
      if(mode==='paste'){
        for(const denied of [false,true]){
          await b.evaluate(denied=>{navigator.mediaDevices.getUserMedia=denied?async()=>{throw new DOMException('','NotAllowedError');}:undefined;},denied);
          await b.click('.rtc-scan');
          assert.match(await b.innerText('.rtc-qr p'),denied?/許可.*貼り付け/:/使用できません.*貼り付け/);
          assert(await b.isEditable('#rtc-join-in'));
        }
      }
      await transfer(a,b,mode!=='paste',true);
      await a.click('#rtc-next');
      await transfer(b,a,mode!=='paste',false);
      for(let i=0;i<100&&host.channel.readyState!=='open';i++)await wait(50);
      assert.equal(host.channel.readyState,'open');
      host.channel.send(mode);
      for(let i=0;i<100&&guest.received!==mode;i++)await wait(50);
      assert.equal(guest.received,mode);
      console.log('PASS',mode);
    }
  }catch(e){
    for(const p of [a,b])console.log(await p.locator('.rtc-qr p,#rtc-note,#rtc-join-note').allTextContents());
    throw e;
  }finally{await browser.close();await Promise.all([host.pc?.close(),guest.pc?.close()]);}
})().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
