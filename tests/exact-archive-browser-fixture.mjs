import fs from 'node:fs';import assert from 'node:assert/strict';import {gunzipSync,gzipSync} from 'node:zlib';import {createHash} from 'node:crypto';
import {packHumanResearch} from '../ui/learning-client.mjs';import {resolveReplayAction} from '../ui/human-exact-review.mjs';
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),hash=s=>createHash('sha256').update(s).digest('hex'),engineVersion=hash(bundle);
const E=Function('window',bundle+';return window.Pokeca;')({});
const {rows}=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/human-purpose-strategic-regression.json.gz')));
const f=rows.find(x=>x.expected==='improved'&&x.root.turnNumber===10);
const action=await resolveReplayAction(E,f.root,f.actor,f.before);let state=structuredClone(f.root);
const port=E.createUIPort({getGame:()=>state,setGame:x=>state=x});assert(port.loadGame(state).ok);
const result=port.dispatch(f.actor,action);assert(result.ok);
const packed=packHumanResearch({initialState:f.root,steps:[{sequence:1,playerId:f.actor,action,beforeState:f.root,afterState:state,legality:'LEGAL',result}]});
// Controlled integration fixture, not evidence of a completed human game.
const id=hash('exact-browser-fixture'),blob=gzipSync(JSON.stringify({codec:1,header:{finished:true,regulation:'H/I/J',engineVersion,aiVersion:'fixture',humanResearch:packed}}));
const summary={schema:1,consent:true,completed:true,matchId:id,regulation:'H/I/J',engineVersion,aiVersion:hash('fixture'),ending:'loss',decisions:[{phase:'setup',turn:10,ownPrizes:6,opponentPrizes:6,ownBench:2,opponentBench:2,legalTypes:['attach_energy','end_turn'],chosenType:'attach_energy',nextOwnPrizes:6,nextOpponentPrizes:6,resultWindow:'immediate'}]};
console.log(JSON.stringify({id,engineVersion,blob:blob.toString('base64'),summary}));
