export async function regionPicker(root,o) {
 const d=o.doc(),n=o.page(),p=await d.page(n),word=(z,e)=>o.english?e:z;
 const box=document.createElement('div');box.className='rk-page rk-region';root.replaceChildren(box);
 const el=(name,text)=>{const a=document.createElement(name);a.textContent=text||'';box.append(a);return a;};
 el('h2',word('鍵盤框選','Select with the keyboard'));
 el('p',word('方向鍵移動藍框，按住 Shift 調整寬高。可直接調整下方百分比。Enter 確認，不會送出問題。','Move with arrows. Hold Shift to resize. Adjust percentages below or press Enter to use the crop without sending.'));
 const surface=el('div');surface.className='rk-paper';surface.tabIndex=0;surface.setAttribute('role','group');surface.ariaLabel=word('頁面框選','Page region');
 const cv=document.createElement('canvas'),mark=document.createElement('div');surface.append(cv,mark);
 const status=el('output'),fields=el('div'),v=[20,25,50,25];fields.className='rk-actions';
 const paint=()=>{
   v[0]=Math.max(0,Math.min(95,v[0]));v[1]=Math.max(0,Math.min(95,v[1]));
   v[2]=Math.max(5,Math.min(100-v[0],v[2]));v[3]=Math.max(5,Math.min(100-v[1],v[3]));
   ['left','top','width','height'].forEach((k,i)=>{mark.style[k]=v[i]+'%';fields.children[i].lastChild.value=v[i];});
   status.value=v.map(a=>a+'%').join(' · ');
 };
 [word('左','Left'),word('上','Top'),word('寬','Width'),word('高','Height')].forEach((label,i)=>{
  const l=document.createElement('label');l.textContent=label;
  const a=document.createElement('input');a.type='number';a.min=0;a.max=100;
  a.onchange=()=>{v[i]=Math.round(+a.value);paint();};l.append(a);fields.append(l);
 });
 const pick=el('button',word('使用這個選區','Use selection'));pick.type='button';pick.className='pri';
 pick.onclick=()=>{const [x,y,width,height]=v;const rect=p.toDoc({x:p.w*x/100,y:p.h*y/100,w:p.w*width/100,h:p.h*height/100},1);o.jump({sha:d.sha256,name:d.name,page:n,rect});};
 surface.onkeydown=e=>{
  if(e.key==='Enter'){e.preventDefault();pick.click();return;}
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
  e.preventDefault();const i=Number(e.shiftKey)*2+Number(['ArrowUp','ArrowDown'].includes(e.key));
  v[i]+=e.key==='ArrowUp'||e.key==='ArrowLeft'?-1:1;paint();
 };
 await p.render(cv,Math.min(2,1250/Math.max(p.w,p.h))).done;paint();surface.focus();
}
