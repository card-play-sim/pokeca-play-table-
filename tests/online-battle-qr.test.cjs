'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const window={};
vm.runInNewContext(fs.readFileSync(require.resolve("../ui/engine.bundle.js"),"utf8"),{window,console,setTimeout,performance,TextEncoder,TextDecoder,btoa,atob});
const rt=window.Pokeca.onlineRealtime;
vm.runInNewContext(fs.readFileSync(require.resolve('../ui/rtc-qr.js'),'utf8'),{window});
const qr=window.PokecaRtcQr,secret='HIDDEN_HAND_MARKER';
function signal(role,id,length){
  return rt.encodeSignal({role,matchId:'match',offerId:id,hand:[secret],
    sdp:{type:role,sdp:'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'+'x'.repeat(length),hand:[secret]}});
}
for(const role of ['offer','answer']){
  for(const length of [0,4000,48000]){
    const text=signal(role,'fresh',length),parts=qr.frames(text,role);
    const body=Buffer.from(text,'base64url').toString();
    assert(!body.includes(secret));
    assert.equal(parts.map(p=>p.split(':').pop()).join(''),text);
    assert.throws(()=>qr.frames(Buffer.from(JSON.stringify({...JSON.parse(body),hand:[secret]})).toString('base64url'),role));
    const read=qr.reader(role);
    assert.throws(()=>qr.reader(role==='offer'?'answer':'offer')(parts[0]));
    if(parts.length>1){
      read(qr.frames(signal(role,'stale',length),role)[0]);
      assert.equal(read(parts.at(-1)).read,1);
      assert.equal(read(parts.at(-1)).read,1);
    }
    let result;
    for(const part of parts.reverse())result=read(part);
    assert.equal(result.text,text);
    assert.equal(rt.decodeSignal(result.text,role).offerId,'fresh');
    const corrupted=qr.reader(role);
    assert.throws(()=>parts.forEach(p=>corrupted(p.replace(/:[0-9a-f]{8}:/,':00000000:'))));
  }
}
console.log('PASS QR signaling privacy, role, integrity, order, duplicate, mixed and long frames');
