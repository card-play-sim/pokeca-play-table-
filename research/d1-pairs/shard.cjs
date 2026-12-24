const fs=require('node:fs'),{DatabaseSync}=require('node:sqlite'),{play}=require('./play.cjs')
const [dir,index,count]=process.argv.slice(2),model=JSON.parse(fs.readFileSync(dir+'/model.json'))
const pairs=fs.existsSync(dir+'/pairs.json')?JSON.parse(fs.readFileSync(dir+'/pairs.json')):null
if(!Number.isInteger(+index)||!Number.isInteger(+count)||+index<0||+index>=+count||+count>24)
 throw Error('invalid shard')
;(async()=>{
 for(let i=+index;i<24;i+=+count){
  const lock=new DatabaseSync(dir+'/seed-'+i+'.sqlite')
  try{
   try{lock.exec('BEGIN EXCLUSIVE')}catch(error){
    if(error.errcode===5)continue
    throw error
   }
   for(const mode of ['standard','pro'])for(const seat of ['ai','you']){
    if(fs.existsSync(dir+'/stop')||fs.existsSync(dir+'/../stop'))return
    const file=dir+'/'+mode+i+seat+'.json'
    if(fs.existsSync(file))continue
    const row=await play(mode,i,seat,model,pairs?.[i%pairs.length])
    fs.writeFileSync(file+'.tmp',JSON.stringify(row))
    fs.renameSync(file+'.tmp',file)
   }
  }finally{lock.close()}
 }
})()
