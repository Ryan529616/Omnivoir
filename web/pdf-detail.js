// At high zoom a whole sheet may exceed the canvas budget. Leave the full
// page in place while panning, then sharpen just the visible part at display
// resolution, below highlights and the selectable text. One tile per viewer.
export function pdfDetail(vp){
  const limit=5e6,pad=72;
  let timer=0,owner=null,job=null,tile=null,scale=0;
  function clear(){
    clearTimeout(timer);job?.cancel();job=null;
    if(tile){tile.remove();tile.width=0;tile=null;}
    owner=null;
  }
  function request(p,b){
    if(p!==owner||scale!==b?.s)clear();
    if(!p?.pg?.renderDetail||!p.drawn||Math.abs(p.drawn-b.s)>.001)return;
    const ratio=window.devicePixelRatio||1,base=p.el.firstElementChild;
    if(base.width>=b.w*ratio*.95){if(owner)clear();return;}
    owner=p;scale=b.s;
    clearTimeout(timer);
    timer=setTimeout(()=>draw(p,b,ratio),120);
  }
  async function draw(p,b,ratio){
    if(p!==owner||!p.el.isConnected)return;
    const page=p.el.getBoundingClientRect(),port=vp.getBoundingClientRect();
    const l=Math.max(0,port.left-page.left),t=Math.max(0,port.top-page.top);
    const r=Math.min(b.w,port.left+vp.clientWidth-page.left),bottom=Math.min(b.h,port.top+vp.clientHeight-page.top);
    if(l>=r||t>=bottom)return;
    const x=Math.max(0,Math.floor(l-pad)),y=Math.max(0,Math.floor(t-pad));
    const w=Math.min(b.w-x,Math.ceil(r+pad)-x),h=Math.min(b.h-y,Math.ceil(bottom+pad)-y);
    const k=Math.min(ratio,Math.sqrt(limit/(w*h)),8192/w,8192/h);
    if(k<=p.el.firstElementChild.width/b.w*1.05)return;
    if(tile&&+tile.dataset.dpr===ratio&&tile.offsetLeft<=l+1&&tile.offsetTop<=t+1&&
      tile.offsetLeft+tile.offsetWidth>=r-1&&tile.offsetTop+tile.offsetHeight>=bottom-1)return;
    job?.cancel();
    const cv=document.createElement('canvas');
    cv.className='pdf-detail';cv.setAttribute('aria-hidden','true');cv.dataset.dpr=ratio;
    cv.width=Math.floor(w*k);cv.height=Math.floor(h*k);
    if(!cv.width||!cv.height)return;
    Object.assign(cv.style,{inset:'auto',left:x+'px',top:y+'px',width:cv.width/k+'px',height:cv.height/k+'px',pointerEvents:'none'});
    let task;
    try{
      task=job=p.pg.renderDetail(cv,scale,k,x,y);
      await task.done;
      if(job!==task||owner!==p||!p.el.isConnected)return;
      if(tile){tile.remove();tile.width=0;}
      tile=cv;p.el.firstElementChild.after(tile);
    }catch(error){
      // The complete page remains readable if the optional detail fails.
      if(error.name!=='RenderingCancelledException')console.warn('PDF detail',error);
    }finally{if(task===job)job=null;}
  }
  return {request,clear};
}
