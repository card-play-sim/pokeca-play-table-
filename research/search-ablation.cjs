'use strict';
// Isolated comparison of #500 at ca08f997. Only changes the candidate VM.
module.exports=function ablate(code,mode){
 function swap(from,to){
  if(!code.includes(from))throw Error('Missing ablation marker: '+from);
  code=code.replaceAll(from,to);
 }
 switch(mode){
 case 'full': break;
 case 'trainer':
  swap('toHand?scoreTrainer(c):general','general');break;
 case 'reserve':
  swap('const nextPower=Math.max(power,fundedNext);','const nextPower=later?0:power;');
  swap(code.includes('const timing=later ? 0.72 : 1;')?'const timing=later ? 0.72 : 1;':
    'const timing=later ? (power||fundedNext ? 0.72 : 0.20) : 1;', 'const timing=later ? 0 : 1;');break;
 case 'repeat':
  swap('if(toHand&&role(c)&&held.some','if(false&&role(c)&&held.some');
  swap('if(repeated.has(role(c)))','if(false)');
  swap('-(toHand&&role(c)&&picked.some','-(false&&role(c)&&picked.some');break;
 case 'energy':
  swap('for(const x of progress(c)){','for(const x of []){');break;
 case 'evolution':
  swap('if(toHand&&ready&&targets.includes(active)','if(false&&ready&&targets.includes(active)');break;
 case 'recovery':
  swap('(r.unorderedDeckSearch||recovery)','r.unorderedDeckSearch');break;
 case 'targets':
  swap('function prioritizeTargets(input,runtime){','function prioritizeTargets(input,runtime){return input;');break;
 case 'gust':
  swap('function gustBeforeAttack(input,normal,runtime,expired){','function gustBeforeAttack(input,normal,runtime,expired){return normal;');break;
 case 'bonus':
  swap('function replyCanFinish(rival,own,runtime){','function replyCanFinish(rival,own,runtime){return rival?.prizes<=3;');
  swap("const fixed=new Set(['ATTACK_EXTRA_PRIZE','VANILLA_DAMAGE'","const fixed=new Set(['VANILLA_DAMAGE'");
  swap('const bonus=intrinsicAttackBonus(g,source,target,plan);','const bonus=0;');break;
 default: throw Error(mode);
 }
 return code;
};
