// Research-only simulation using authentic saved tournament lists. The
// actual #575 packer receives the normal post-match canonical log. No DB.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {packHumanResearch} from '../../ui/learning-client.mjs';
import {buildRoleReader} from './opponent-target-evidence.mjs';
import {analyzeTacticalArchive,collectTacticalHypotheses} from './archive-tactical-evidence.mjs';
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),engineVersion=createHash('sha256').update(bundle).digest('hex');
const pairA=JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks;
const pairB=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'));
const decks=[...pairA,...pairB];assert(decks.every(d=>d.source==='tournament'&&d.cards.reduce((n,c)=>n+c.count,0)===60));
assert.equal(new Set(decks.map(d=>JSON.stringify(d.cards.map(c=>[c.referenceOfficialCardId,c.count]).sort()))).size,4);
const reader=buildRoleReader(bundle);
const match=async (seed,decks)=>{
 let n=seed;const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
 const math=Object.create(Math);math.random=rng;const ctx={window:{},Math:math,performance,console,setTimeout};vm.runInNewContext(bundle,ctx);
 const E=ctx.window.Pokeca,setup=E.createReferenceValidationMatch({decks},{rng,firstPlayer:seed%2?'ai':'you',firstDeck:(seed>>1)&1});assert(setup.ok);
 let game=setup.game;const port=E.createUIPort({getGame:()=>game,setGame:g=>game=g});assert(port.loadGame(game).ok);
 let steps=0;
 while(game.status==='active'&&steps<600){
  const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
  const r=await E.chooseAndDispatch(port,actor,q=>E.chooseTacticalCandidate(q));
  assert(r.ok,JSON.stringify(r.errors));steps++;
 }
 assert.equal(game.status,'finished');const log=port.getResearchLog(),packed=packHumanResearch(log);
 assert.equal(packed.missing,null);
 const packedBytes=Buffer.byteLength(JSON.stringify(packed));
 let report=null;while(!report?.complete){report=await analyzeTacticalArchive(E,reader,packed,{engineVersion,chunk:2,limit:12,checkpoint:report?.checkpoint});}
 const {checkpoint,...summary}=report;
 console.log(JSON.stringify({seed,steps,illegal:0,packedBytes,...summary}));
 return {matchKey:String(seed),report:summary};
};
const cases=[[99200,pairA],[99201,pairB],[99202,[decks[0],decks[2]]],[99203,[decks[1],decks[3]]]];
const summaries=[];for(const [seed,deckPair] of cases)summaries.push(await match(seed,deckPair));
console.log(JSON.stringify({aggregate:collectTacticalHypotheses(summaries)}));
