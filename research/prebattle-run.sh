node <<'JS'
const fs=require('fs'),report={version:2,run:process.env.GITHUB_RUN_ID,base:'1ecfe3dd0966bb0ae42609c5d5a540d34f057bf2'};
for(const variant of ['standard','pro']){
 let results='',times=[[],[]],errors=[];
 for(let i=0;i<12;i++){
  const path='reports/paired/'+variant+'-'+i+'.txt';
  if(!fs.existsSync(path)){errors.push(path);continue;}
  const s=fs.readFileSync(path,'utf8'),summary=s.match(/^SUMMARY (.*)$/m);
  if(!summary){errors.push(s.slice(-550));continue;}
  results+=JSON.parse(summary[1]).results;
  for(const [,str] of s.matchAll(/^SAMPLES (.*)$/gm)){
    const a=JSON.parse(str);if(a.metric==='times')times[a.seat].push(...a.ms);
  }
 }
 report[variant]={results,errors:errors.slice(0,2),counts:[...'WLD'].map(k=>results.split(k).length-1),p95MainThenNew:times.map(a=>a.sort((a,b)=>a-b)[Math.ceil(a.length*.95)-1]),samples:times.map(a=>a.length)};
}
fs.writeFileSync('research/prebattle-report.json',JSON.stringify(report,null,2));
JS
