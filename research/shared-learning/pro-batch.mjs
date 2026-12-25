import {play} from './pro-match.mjs';
import {readFileSync} from 'node:fs';
const {mode,candidate,previous,start,offset=0,stride=1}=JSON.parse(readFileSync(0,'utf8'));
if(!['standard','pro'].includes(mode)||!Number.isSafeInteger(start)||!Number.isInteger(stride)||stride<1)throw Error('batch');
for(let i=offset;i<24;i+=stride){
 for(const seat of ['ai','you']){
  const result=await play({seed:start+i,seat,mode,candidate,previous,matchup:i%2});
  process.stdout.write(JSON.stringify(result)+'\n');
 }
}
