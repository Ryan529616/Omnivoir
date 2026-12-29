// Only the active preview participates. No display sharing, desktop capture,
// document thumbnails or screenshots of the surrounding Reader.
import {host} from './host.js';

const $=id=>document.getElementById(id);
const word=(zh,en)=>document.documentElement.lang.startsWith('en')?en:zh;
const fail=()=>new Error(word('無法擷取成品。請確認預覽可見，再試一次或關閉「附畫面」。','Show the preview and retry, or turn off image sharing.'));
const px=n=>n+'px';
const native=!!host?.captureArtifact;
const clamp=(n,max)=>Math.max(0,Math.min(max,n));
function visible(frame){
  const box=frame.parentElement,f=frame.getBoundingClientRect(),b=box.getBoundingClientRect();
  const left=Math.ceil(Math.max(0,f.left,b.left)),top=Math.ceil(Math.max(0,f.top,b.top));
  const w=Math.floor(Math.min(innerWidth,f.right,b.left+box.clientWidth))-left;
  const h=Math.floor(Math.min(innerHeight,f.bottom,b.top+box.clientHeight))-top;
  if(w<8||h<8)throw fail();
  const x=clamp(Math.round(left-f.left),frame.clientWidth-w),y=clamp(Math.round(top-f.top),frame.clientHeight-h);
  return {left,top,w,h,x,y,width:frame.clientWidth,height:frame.clientHeight};
}
function same(a,b){return Object.keys(a).every(k=>a[k]===b[k]);}
function canvas(w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;return c;
}
async function capture(frame,port){
  if(!frame||!port)throw fail();
  const area=visible(frame),ch=new MessageChannel();
  const loaded=new Promise(resolve=>{ch.port1.onmessage=e=>resolve(e.data);});
  const key=crypto.randomUUID();
  frame.dataset.capture=key;
  port.postMessage({kind:'capture',native},[ch.port2]);
  let timer;
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(fail()),7000);});
  try{
    const reply=await Promise.race([loaded,timeout]);
    if(reply.error||!frame.isConnected||!same(area,visible(frame)))throw fail();
    const {data}=native?await Promise.race([host.captureArtifact(),timeout]):reply;
    if(!data||!frame.isConnected||!same(area,visible(frame)))throw fail();
    const img=new Image();img.src='data:image/png;base64,'+data;
    await Promise.race([img.decode(),timeout]);
    const {width,height,x,y,w,h}=area;
    const scaleX=img.naturalWidth/(native?w:width),scaleY=img.naturalHeight/(native?h:height);
    if(Math.abs(scaleX-scaleY)>.04||!frame.isConnected||!same(area,visible(frame)))throw fail();
    const frozen=canvas(Math.round(w*scaleX),Math.round(h*scaleY));
    frozen.getContext('2d').drawImage(img,native?0:x*scaleX,native?0:y*scaleY,w*scaleX,h*scaleY,0,0,frozen.width,frozen.height);
    return {area,frozen,scroll:reply.scroll};
  }finally{
    clearTimeout(timer);ch.port1.close();delete frame.dataset.capture;
    port.postMessage({kind:'captured'});
  }
}

// Resample only after clipping. A region request never includes the wide view.
function encode({area,frozen,scroll},box){
  const {w,h}=area,[left,top,width,height]=box||[0,0,w,h];
  const sx=frozen.width/w,sy=frozen.height/h;
  let scale=Math.min(sx,sy,1800/Math.max(width,height));
  for(let attempt=0;attempt<4;attempt++,scale*=.75){
    const c=canvas(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)));
    const ctx=c.getContext('2d');ctx.imageSmoothingQuality='high';
    ctx.drawImage(frozen,left*sx,top*sy,width*sx,height*sy,0,0,c.width,c.height);
    const data=c.toDataURL('image/png').split(',')[1];
    if(data&&data.length<6_700_000)return {kind:box?'region':'screen',via:native?'webview':'snapshot',
      rect:[area.x+left,area.y+top,width,height],scroll,data};
  }
  throw fail();
}

export function previewVision({port,changed,notice}){
  let layer=null,crop=null,enabled=true,scrollWatch=null;
  try{enabled=sessionStorage.getItem('kgr.artImage')!=='off';}catch{}
  const toggle=$('artVisual'),boxButton=$('artBox'),tag=$('artRegion');
  const clear=()=>{
    scrollWatch?.abort();scrollWatch=null;
    if(layer){layer.remove();layer=null;}
    crop=null;tag.hidden=true;tag.querySelector('img').removeAttribute('src');
  };
  const remove=()=>{clear();enabled=false;changed();};
  function paint({has,disabled,busy}){
    boxButton.disabled=disabled;boxButton.ariaPressed=String(!!layer);
    toggle.hidden=!has||!!layer;toggle.disabled=disabled;
    toggle.ariaPressed=String(enabled);
    $('artUnbox').disabled=busy;
  }
  toggle.onclick=()=>{
    enabled=!enabled;
    try{sessionStorage.setItem('kgr.artImage',enabled?'on':'off');}catch{}
    changed();
  };
  $('artUnbox').onclick=remove;
  function invalidated(){
    if(!layer)return;
    remove();
    notice(word('預覽尺寸已變動，請重新框選。','Preview changed. Select the area again.'));
  }
  addEventListener('resize',invalidated);
  async function begin(){
    const frame=$('artFrame'),snap=await capture(frame,port()),{area:a,frozen}=snap;
    const parent=frame.parentElement,r=parent.getBoundingClientRect();
    const surface=layer=document.createElement('div');surface.id='artFreeze';
    Object.assign(surface.style,{left:px(a.left-r.left+parent.scrollLeft),top:px(a.top-r.top+parent.scrollTop),width:px(a.w),height:px(a.h)});
    const outline=document.createElement('div');outline.hidden=true;
    const tip=document.createElement('span');tip.textContent=word('拖曳框選討論範圍 · Esc 取消','Drag to select · Esc to cancel');
    surface.append(frozen,outline,tip);parent.append(surface);
    scrollWatch=new AbortController();
    parent.addEventListener('scroll',invalidated,{signal:scrollWatch.signal});
    let start=null;
    const point=e=>{
      const b=surface.getBoundingClientRect();
      return [clamp(Math.round(e.clientX-b.left),a.w),clamp(Math.round(e.clientY-b.top),a.h)];
    };
    function draw(e){
      const [x,y]=point(e),[u,v]=start;
      const rect=[Math.min(x,u),Math.min(y,v),Math.abs(x-u),Math.abs(y-v)];
      Object.assign(outline.style,{left:px(rect[0]),top:px(rect[1]),width:px(rect[2]),height:px(rect[3])});
      outline.hidden=false;return rect;
    }
    surface.onpointerdown=e=>{
      if(e.button!==0||!e.isPrimary||start||$('artBox').disabled)return;
      e.preventDefault();surface.setPointerCapture(e.pointerId);start=point(e);tip.hidden=true;
      crop=null;tag.hidden=true;draw(e);changed();
    };
    surface.onpointermove=e=>{if(start&&surface.hasPointerCapture(e.pointerId))draw(e);};
    surface.onpointercancel=()=>{start=null;tip.hidden=false;outline.hidden=true;};
    surface.onpointerup=e=>{
      if(!start||!surface.hasPointerCapture(e.pointerId))return;
      const rect=draw(e);start=null;
      if(rect[2]<8||rect[3]<8){tip.hidden=false;outline.hidden=true;return;}
      try{crop=encode(snap,rect);}
      catch(err){remove();notice(err.message);return;}
      tag.querySelector('img').src='data:image/png;base64,'+crop.data;
      tag.querySelector('span').textContent=word('框選快照','Region')+' · '+rect[2]+' × '+rect[3];
      tag.hidden=false;changed();$('artPrompt').focus({preventScroll:true});
    };
  }
  return {
    begin,clear,remove,paint,
    get active(){return !!layer;},
    get drawing(){return !!layer&&!crop;},
    get kind(){return layer?'region':enabled?'screen':'';},
    async shot(){
      if(layer){if(!crop)throw fail();return crop;}
      if(enabled)return encode(await capture($('artFrame'),port()));
    }
  };
}
