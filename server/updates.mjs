import fs from 'node:fs';
import path from 'node:path';
import {createHash,createPublicKey,randomUUID,verify} from 'node:crypto';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const repository=1509207153;
const owner='https://github.com/Ryan529616/';
const named='https://api.github.com/repos/Ryan529616/Omnivoir';
const endpoint='https://api.github.com/repositories/'+repository+'/releases/latest';
const headers={'User-Agent':'Omnivoir-Updater','Accept':'application/vnd.github+json'};
const stable=/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
const day=86400000;

// One revision for the page's imports, a separate one for live styles. Never
// include the server token, user settings, documents or their names in either.
export function webRevision(root){
  const web=path.join(root,'web'),memo=new Map();
  let last=0,prior;
  return (force=false)=>{
    if(!force && prior && Date.now()-last<1800)return prior;
    const code=createHash('sha256'),styles=createHash('sha256');
    for(const name of fs.readdirSync(web,{recursive:true}).sort()){
      if(!/\.(css|js|mjs|html)$/.test(name))continue;
      const f=path.join(web,name),s=fs.statSync(f),stamp=s.mtimeMs+'-'+s.ctimeMs+'-'+s.size;
      if(memo.get(name)?.stamp!==stamp)memo.set(name,{stamp,hash:createHash('sha256').update(fs.readFileSync(f)).digest('hex')});
      (name.endsWith('.css')?styles:code).update(name).update(memo.get(name).hash);
    }
    last=Date.now();
    return prior={code:code.digest('hex'),css:styles.digest('hex')};
  };
}

export function releaseInfo(json,current,platform='windows'){
  if(!json || typeof json.tag_name!=='string' || !json.tag_name.startsWith('v') || json.draft!==false || json.prerelease!==false)throw Error('release');
  const version=json.tag_name.slice(1);
  if(!stable.test(version)||!stable.test(current))throw Error('version');
  const tag='/releases/tag/'+json.tag_name;
  if(typeof json.html_url!=='string'||!json.html_url.startsWith(owner)||!json.html_url.endsWith(tag))throw Error('project');
  const slug=json.html_url.slice(owner.length,-tag.length);
  if(!/^[A-Za-z0-9_.-]{1,100}$/.test(slug)||slug==='.'||slug==='..')throw Error('project');
  const a=version.split('.').map(Number),b=current.split('.').map(Number);
  if((a[0]-b[0]||a[1]-b[1]||a[2]-b[2])<=0)return null;
  const suffix={windows:'setup.exe','mac-arm64':'mac-arm64.dmg'}[platform];
  const release={version,link:json.html_url,notes:typeof json.body==='string'?json.body.slice(0,5000):''};
  if(!suffix)return release;
  function file(name){
    const url=owner+slug+'/releases/download/v'+version+'/'+name;
    const matches=json.assets?.filter(x=>x.name===name)??[];
    const asset=matches.length===1?matches[0]:null;
    if(asset?.browser_download_url===url && asset.state==='uploaded' && Number.isSafeInteger(asset.size) &&
       asset.size>0 && asset.size<1024**3 && /^sha256:[0-9a-f]{64}$/.test(asset.digest))
      return {name,url,size:asset.size,sha:asset.digest.slice(7)};
  }
  const name='Omnivoir-'+version+'-'+suffix,asset=file(name);
  if(asset && platform==='mac-arm64'){
    const signature=file(name+'.sig');
    if(signature?.size===64){release.asset=asset;release.signature=signature;}
  }else if(asset){
    release.asset=asset;
  }
  return release;
}

// The Mac app pins the Ed25519 key at build time. The signature binds the
// entire image to its version and architecture, not just a GitHub URL.
export function macUpdateMessage(asset){
  return Buffer.from('Omnivoir update v1\n'+asset.name+'\n'+asset.sha+'\n');
}
function verifyMac(asset,signature,key){
  try{
    const publicKey=createPublicKey({format:'jwk',key:{kty:'OKP',crv:'Ed25519',x:Buffer.from(key,'base64').toString('base64url')}});
    return verify(null,macUpdateMessage(asset),publicKey,signature);
  }catch{return false;}
}

async function metadata(request,url,signal,optional=false){
  const r=await request(url,{headers,redirect:'manual',signal});
  if(optional && [301,302,307,308,404,410].includes(r.status)){await r.body?.cancel();return null;}
  if(!r.ok)throw Error('network');
  const parts=[];let bytes=0;
  for await(const chunk of r.body){
    bytes+=chunk.length;if(bytes>2*1024*1024)throw Error('metadata');
    parts.push(chunk);
  }
  return JSON.parse(Buffer.concat(parts).toString());
}

// A redirect is never permission to contact a new host. If the numeric
// route is unavailable, check the documented repository route by ID first.
async function fetchRelease(request,cancel){
  const timeout=AbortSignal.timeout(15000);
  const signal=cancel?AbortSignal.any([cancel,timeout]):timeout;
  const latest=await metadata(request,endpoint,signal,true);
  if(latest!==null)return latest;
  const repo=await metadata(request,named,signal);
  if(repo.id!==repository||repo.url!==named)throw Error('project');
  const release=await metadata(request,named+'/releases/latest',signal);
  if(release.html_url!==repo.html_url+'/releases/tag/'+release.tag_name)throw Error('project');
  return release;
}

async function download(asset,dir,request,progress,signal){
  const file=path.join(dir,asset.name),tmp=file+'.'+randomUUID()+'.part';
  let url=new URL(asset.url),response;
  for(let i=0;i<4;i++){
    response=await request(url,{redirect:'manual',signal,headers:{'User-Agent':headers['User-Agent']}});
    if(response.status===200)break;
    await response.body?.cancel();
    if(![301,302,303,307,308].includes(response.status)||!response.headers.has('location'))throw Error('download');
    url=new URL(response.headers.get('location'),url);
    if(url.protocol!=='https:'||url.port||url.username||url.password||
      !['release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(url.hostname))throw Error('redirect');
  }
  if(response.status!==200)throw Error('download');
  fs.mkdirSync(dir,{recursive:true});
  const hash=createHash('sha256');let bytes=0;
  try{
    await pipeline(Readable.fromWeb(response.body),new Transform({transform(chunk,enc,done){
      bytes+=chunk.length;
      if(bytes>asset.size)return done(Error('size'));
      hash.update(chunk);progress(bytes);done(null,chunk);
    }}),fs.createWriteStream(tmp,{flags:'wx',mode:0o600}),{signal});
    if(bytes!==asset.size||hash.digest('hex')!==asset.sha)throw Error('integrity');
    if(process.platform==='win32')fs.writeFileSync(tmp+':Zone.Identifier','[ZoneTransfer]\r\nZoneId=3\r\n');
    fs.renameSync(tmp,file);
  }finally{fs.rmSync(tmp,{force:true});}
}

// Shared by every window of this server. The only remote input is the public
// release API. A client can choose a policy or action, never a URL or path.
export function updateService({dataDir,version,installed=false,platform='windows',macKey='',offline=false,request=fetch,now=Date.now}){
  const dir=path.join(dataDir,'updates'),file=path.join(dir,'policy.json');
  let policy={auto:true,download:false,restore:true},checked=0,attempt=0,available=null,ready='',error='',received=0,transfer,checking;
  try{
    const p=JSON.parse(fs.readFileSync(file,'utf8'));
    for(const k of Object.keys(policy))if(typeof p[k]==='boolean')policy[k]=p[k];
    if(Number.isFinite(p.checked)&&p.checked<=now() && p.version===version && (p.platform||'windows')===platform){
      if(p.release)available=releaseInfo(p.release,version,platform);
      checked=p.checked;
    }
  }catch{}
  const persist=()=>{
    fs.mkdirSync(dir,{recursive:true});
    const assets=[available?.asset,available?.signature].filter(Boolean).map(a=>({name:a.name,size:a.size,digest:'sha256:'+a.sha,state:'uploaded',browser_download_url:a.url}));
    const release=available && {tag_name:'v'+available.version,html_url:available.link,draft:false,prerelease:false,body:available.notes,
      assets};
    fs.writeFileSync(file+'.tmp',JSON.stringify({...policy,checked,version,platform,release}),{mode:0o600});
    fs.renameSync(file+'.tmp',file);
  };
  const status=()=>({policy:{...policy},installed,checked,checking:!!checking,downloading:!!transfer,received,error,
    release:available && {version:available.version,link:available.link,notes:available.notes,canDownload:!!available.asset&&installed,
      size:available.asset?.size,ready:!!ready && ready===available.asset?.sha}});
  function begin(){
    const asset=available?.asset;
    if(!installed||offline||!asset||transfer||ready===asset.sha)return;
    error='';received=0;
    const control=transfer=new AbortController();
    const signal=AbortSignal.any([control.signal,AbortSignal.timeout(15*60000)]);
    const get=async()=>{
      const cached=path.join(dir,asset.name);
      if(platform==='mac-arm64'){
        const latest=releaseInfo(await fetchRelease(request,signal),version,platform);
        if(latest?.asset?.name!==asset.name || latest.asset.sha!==asset.sha || latest.asset.size!==asset.size ||
            latest.signature.sha!==available.signature.sha)throw Error('integrity');
        available=latest;persist();
        const sig=path.join(dir,latest.signature.name);
        await download(latest.signature,dir,request,()=>{},signal);
        if(!verifyMac(asset,fs.readFileSync(sig),macKey)){
          fs.rmSync(sig,{force:true});throw Error('integrity');
        }
      }
      if(fs.existsSync(cached) && fs.lstatSync(cached).isFile() && fs.statSync(cached).size===asset.size){
        const hash=createHash('sha256');
        for await(const chunk of fs.createReadStream(cached,{signal}))hash.update(chunk);
        if(hash.digest('hex')===asset.sha)return;
      }
      // A cached release may predate a rename. Re-resolve the URL by ID
      // without silently changing the file the user agreed to download.
      const latest=platform==='mac-arm64'?available:releaseInfo(await fetchRelease(request,signal),version,platform);
      if(latest?.asset?.name!==asset.name||latest.asset.sha!==asset.sha||latest.asset.size!==asset.size)throw Error('integrity');
      available=latest;persist();
      await download(latest.asset,dir,request,n=>received=n,signal);
    };
    get()
      .then(()=>{ready=asset.sha;})
      .catch(e=>{error=control.signal.aborted?'':e.message==='integrity'||e.message==='size'?'integrity':'download';})
      .finally(()=>{transfer=null;});
  }
  async function check(manual){
    if(offline){if(manual)error='offline';return;}
    if(transfer||checking||!manual&&(!policy.auto||checked&&now()-checked<day||attempt&&now()-attempt<3600000))return;
    attempt=now();error='';
    checking=fetchRelease(request).then(json=>{
      const next=releaseInfo(json,version,platform);
      if(next?.signature?.sha!==available?.signature?.sha || next?.asset?.name!==available?.asset?.name)ready='';
      available=next;
      checked=now();persist();
      if(policy.auto&&policy.download)begin();
    }).catch(()=>{error='check';}).finally(()=>{checking=null;});
    if(manual)await checking;
  }
  async function command(b){
    if(b.action==='preferences'){
      const old={...policy};
      for(const k of Object.keys(policy))if(typeof b[k]==='boolean')policy[k]=b[k];
      try{persist();}catch{policy=old;throw Error('settings');}
      if(b.download===false)transfer?.abort();
      if(policy.auto&&policy.download)begin();
    }else if(b.action==='check'||b.action==='auto'){
      await check(b.action==='check');
      if(!checking && !error && policy.auto && policy.download)begin();
    }
    else if(b.action==='download' && b.version===available?.version)begin();
    else if(b.action==='invalidate' && platform==='mac-arm64' && b.version===available?.version && !transfer){
      // The native verifier detected a problem after the download completed.
      // Offer a fresh check instead of looping on a stale Install button.
      ready='';received=0;error='verify';
    }
    else if(b.action==='cancel')transfer?.abort();
    return status();
  }
  return {status,command};
}
