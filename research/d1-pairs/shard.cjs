const fs=require('node:fs'),{play}=require('./play.cjs')
const [dir,index,count]=process.argv.slice(2),model=JSON.parse(fs.readFileSync(dir+'/model.json'))
;(async()=>{
 for(let i=+index;i<24;i+=+count)for(const mode of ['standard','pro'])for(const seat of ['ai','you']){
  if(fs.existsSync(dir+'/stop')||fs.existsSync(dir+'/../stop'))return
  const file=dir+'/'+mode+i+seat+'.json'
  if(fs.existsSync(file))continue
  const pairs=fs.existsSync(dir+'/pairs.json')?JSON.parse(fs.readFileSync(dir+'/pairs.json')):null
  const row=await play(mode,i,seat,model,pairs?.[i%pairs.length])
  fs.writeFileSync(file+'.tmp',JSON.stringify(row))
  fs.renameSync(file+'.tmp',file)
 }
})()
