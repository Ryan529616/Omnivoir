import * as recent from '../recent.js'
import {openFile} from '../doc.js'
const folder=async()=> (await navigator.storage.getDirectory()).getDirectoryHandle('glasses-books',{create:true})
async function put(dir,name,value){
 const h=await dir.getFileHandle(name,{create:true}),w=await h.createWritable()
 try{await w.write(value);await w.close()}catch(e){await w.abort().catch(()=>{});throw e}
 return h
}
export async function archive(file,meta,limits,original){
 if(!navigator.locks)throw Error('請使用支援 Web Locks 的瀏覽器保存書架。')
 return navigator.locks.request('kgr-file-archive',()=>writeArchive(file,meta,limits,original))
}
async function writeArchive(file,meta,limits,original){
 const d=await openFile(file,limits)
 const sha=d.sha256,pages=d.pages;d.close()
 const dir=await (await folder()).getDirectoryHandle(sha,{create:true})
 const clean=file.name.replace(/[\\/:*?"<>|]/g,'_').slice(-125)
 const handle=await put(dir,clean,file)
 if(original)await put(dir,'reference.pdf',original)
 const info={...meta,name:clean,sha,at:Date.now(),original:!!original}
 await put(dir,'source.json',JSON.stringify(info))
 const previous=await recent.find(sha)
 if(!previous?.handle)await recent.keep(sha,clean,pages,handle)
 if(!await recent.find(sha))throw Error('KG Reader 無法保存檔案控制代碼，請下載 PDF')
 return {...info,handle}
}
export async function volumes(){
 const all=[]
 for await(const [sha,dir] of (await folder()).entries()){
 if(!/^[a-f0-9]{64}$/.test(sha))continue
 try{
 const meta=await (await dir.getFileHandle('source.json')).getFile()
 const info=JSON.parse(await meta.text())
 all.push({...info,handle:await dir.getFileHandle(info.name),reference:info.original?await dir.getFileHandle('reference.pdf'):null})
 }catch(e){console.warn(e.name)}
 }
 return all.sort((a,b)=>b.at-a.at)
}
export async function relink(book){
 if(!await recent.find(book.sha))await recent.keep(book.sha,book.name,book.pages.length,book.handle)
}
