// A matching time is only a candidate, never a geometric registration.
export function nearest(pages,at) {
 const entries=pages.map((p,i)=>({n:i+1,side:p.side,time:p.time,delta:Math.abs(p.time-at)})).filter(p=>Number.isFinite(p.delta)).sort((a,b)=>a.delta-b.delta);
 if(!entries.length)return [];
 const first=entries[0];
 return entries.filter(p=>p.delta-first.delta<0.01||p.side&&first.side&&p.side!==first.side&&Math.abs(p.time-first.time)<0.8&&p.delta-first.delta<0.8);
}
export function choosePage(book,at,use) {
 const list=nearest(book.pages,at);
 if(!list.length)return;
 if(list.length===1)return use(list[0].n);
 const d=document.createElement('dialog'),title=document.createElement('h3');title.textContent='同一時段有多個候選頁，請選擇';d.append(title);
 for(const p of list){
  const b=document.createElement('button');b.textContent='P.'+p.n+' · '+(p.side||'')+' · '+p.time.toFixed(2)+' s';
  b.onclick=()=>{d.close();use(p.n);};d.append(b);
 }
 const cancel=document.createElement('button');cancel.textContent='取消';cancel.onclick=()=>d.close();d.append(cancel);
 d.onclose=()=>d.remove();document.body.append(d);d.showModal();
}
