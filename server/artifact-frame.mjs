// This document is served without Reader's API token, settings or application
// scripts. The one-use MessagePort carries preview data and inspection events.
export const frameHeaders = {
  'Content-Security-Policy': "default-src 'none'; sandbox allow-scripts; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
  // CSP does not reach WebRTC: Chromium 159 and 160 do not know its directive for it. This header stops it there, in frames made by a design as well.
  'Connection-Allowlist':'()',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=(), display-capture=(), clipboard-read=(), clipboard-write=(), fullscreen=()',
  'X-Frame-Options':'SAMEORIGIN'
};

function boot() {
  // For browsers without that header. It says so to a design that tries, but a frame made by the design gets the constructors again.
  for(const k of Object.getOwnPropertyNames(window))if(/^(?:webkit)?RTC/.test(k))delete window[k];
  addEventListener('message',function init(e) {
    if (e.source!==parent || e.data!=='reader-artifact' || !e.ports[0]) return;
    removeEventListener('message',init);
    const port=e.ports[0], emit=port.postMessage.bind(port);
    let picking=false, ready=false, active=null, hovered=null;
    const mark=document.createElement('div');
    mark.setAttribute('aria-hidden','true');
    mark.style.cssText='position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #2162ec;background:#3774ff12;box-shadow:0 0 0 1px #fff9;box-sizing:border-box;border-radius:4px;display:none';
    function place() {
      const node=hovered || active;
      if(!node?.isConnected) { mark.style.display='none'; return; }
      const r=node.getBoundingClientRect();
      Object.assign(mark.style,{display:'block',left:r.x+'px',top:r.y+'px',width:r.width+'px',height:r.height+'px'});
    }
    const path = node => {
      const parts=[];
      for(let n=node;n && n!==document.body;n=n.parentElement) {
        if(n.id){parts.unshift('#'+CSS.escape(n.id));break;}
        const index=Array.from(n.parentElement?.children || []).filter(x=>x.localName===n.localName).indexOf(n);
        parts.unshift(n.localName+':nth-of-type('+(index+1)+')');
      }
      return parts.join(' > ').slice(0,450);
    };
    function inspect(node) {
      active=node;hovered=null;place();
      const style=getComputedStyle(node), r=node.getBoundingClientRect();
      const state=['role','aria-expanded','aria-pressed','aria-selected','aria-current','disabled','open'].filter(k=>node.hasAttribute(k)).map(k=>k+'='+node.getAttribute(k)).join(' ');
      emit({kind:'selected',target:{tag:node.localName.slice(0,36),path:path(node),
        text:(node.innerText || node.textContent || '').trim().replace(/\s+/g,' ').slice(0,240),
        state:state.slice(0,220),bounds:[r.left,r.top,r.width,r.height].map(Math.round).join(',').slice(0,80),
        style:['display','position','color','background-color','font-size','font-weight','padding','gap','margin','border-radius'].map(k=>k+':'+style.getPropertyValue(k)).join(';').slice(0,560)}});
    }
    function mode(on) {
      picking=on; hovered=null;
      document.documentElement.style.cursor=on?'crosshair':'';
      place();
    }
    addEventListener('pointermove',e=>{
      if(!picking)return;
      hovered=e.target===document.documentElement?null:e.target;place();
    },true);
    addEventListener('pointerleave',()=>{ hovered=null;place(); });
    for(const type of ['pointerdown','mousedown','pointerup','mouseup','click','dblclick','submit','auxclick']) {
      addEventListener(type,e=>{
        if(picking) {
          e.preventDefault();e.stopImmediatePropagation();
          if(type==='click' && e.target instanceof Element && ![document.body,document.documentElement].includes(e.target)) {
            mode(false); inspect(e.target.closest('button,a,label,[role=button]') || e.target);
          }
        } else if(type==='submit' || e.target.closest?.('a,area,input[type=file]')) e.preventDefault();
      },true);
    }
    addEventListener('keydown',e=>{
      if(e.key==='Escape'){mode(false);active=null;place();emit({kind:'clear'});}
    },true);
    addEventListener('scroll',place,true);addEventListener('resize',place);
    addEventListener('error',e=>{if(e.message)emit({kind:'error',message:String(e.message).slice(0,200)});});
    addEventListener('unhandledrejection',e=>emit({kind:'error',message:String(e.reason).slice(0,200)}));
    // Browsers without a native WebView surface can still rasterize the
    // sandbox's live DOM. No markup or executable data goes back to the host.
    async function raster() {
      const html=document.documentElement.cloneNode(true);
      const live=document.querySelectorAll('canvas,input,textarea,select');
      html.querySelectorAll('canvas,input,textarea,select').forEach((node,i)=>{
        const el=live[i];
        if(el.localName==='canvas'){
          const img=new Image();img.src=el.toDataURL();
          const css=getComputedStyle(el);
          img.style.cssText=Array.from(css,k=>k+':'+css.getPropertyValue(k)).join(';');
          node.replaceWith(img);
        }else if(el.localName==='textarea')node.textContent=el.value;
        else if(el.localName==='select')Array.from(node.options,(option,k)=>option.toggleAttribute('selected',el.options[k].selected));
        else {node.setAttribute('value',/^(password|file)$/.test(el.type)?'':el.value);node.toggleAttribute('checked',el.checked);}
      });
      html.querySelectorAll('script,meta,iframe,object,embed').forEach(el=>el.remove());
      const width=innerWidth,height=innerHeight;
      const scale=Math.min(1,3200/Math.max(width,height));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
      const ctx=canvas.getContext('2d');
      const bg=getComputedStyle(document.documentElement).backgroundColor;
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle=bg==='rgba(0, 0, 0, 0)'?getComputedStyle(document.body).backgroundColor:bg;
      ctx.fillRect(0,0,canvas.width,canvas.height);
      const markup=new XMLSerializer().serializeToString(html);
      const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="${-scrollX}" y="${-scrollY}" width="${document.documentElement.clientWidth}" height="${height}" overflow="visible">${markup}</foreignObject></svg>`;
      const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
      await img.decode();ctx.drawImage(img,0,0,canvas.width,canvas.height);
      return canvas.toDataURL('image/png').split(',')[1];
    }
    async function capture(reply,native){
      mark.style.visibility='hidden';
      try {
        if(!ready)throw Error('Preview not initialized');
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const scroll=[Math.round(scrollX),Math.round(scrollY)];
        reply.postMessage({scroll,data:native?null:await raster()});
      } catch {reply.postMessage({error:true});}
      finally{reply.close();}
    }
    // Share only a scroll fraction between the two sandboxed previews.
    // Ignore the scroll event caused by applying the other view's position.
    let linked=false,applied=null;
    function reportScroll(){
      if(!linked)return;
      const y=scrollY,extent=document.documentElement.scrollHeight-innerHeight;
      const remote=applied;applied=null;
      if(extent>0 && (remote==null||Math.abs(remote-y)>1))
        emit({kind:'scroll',fraction:Math.min(1,Math.max(0,y/extent))});
    }
    addEventListener('scroll',reportScroll,{passive:true});
    port.onmessage=({data,ports})=>{
      if(data.kind==='link'){
        linked=data.on;applied=null;
        if(linked&&data.report)requestAnimationFrame(reportScroll);
        return;
      }
      if(data.kind==='scroll'&&linked&&Number.isFinite(data.fraction)){
        const extent=Math.max(0,document.documentElement.scrollHeight-innerHeight);
        scrollTo({top:extent*data.fraction,behavior:'instant'});applied=scrollY;return;
      }
      if(data.kind==='capture' && ports[0])return capture(ports[0],data.native);
      if(data.kind==='captured'){mark.style.visibility='';return;}
      if(data.kind==='pick') return mode(data.on);
      if(data.kind==='clear'){active=null;mode(false);return;}
      if(ready || data.kind!=='load')return;
      ready=true;
      const {html,css,js}=data.source;
      const style=document.createElement('style');
      style.textContent=css;document.head.append(style);
      const tpl=document.createElement('template');tpl.innerHTML=html;
      for(const node of tpl.content.querySelectorAll('script,style,base,meta,link,iframe,object,embed,form,input[type=file]'))node.remove();
      for(const node of tpl.content.querySelectorAll('*'))for(const a of [...node.attributes]){
        if(/^on|^(srcdoc|formaction|action|autofocus|target|download)$/i.test(a.name))node.removeAttribute(a.name);
      }
      document.body.replaceChildren(tpl.content);
      document.documentElement.append(mark);
      if(js) {
        const script=document.createElement('script');script.textContent=js;
        document.body.append(script);
      }
      emit({kind:'rendered'});
    };
  });
}
export function framePage(){
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><script>(${boot.toString()})();</script></head><body></body></html>`;
}
