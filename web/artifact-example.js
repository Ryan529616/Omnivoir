// A working, editable example. It contains no Reader document or reading data.
export const example = {
  title:'Reader · 閱讀工具列',
  source:{
    html:`<header id="toolbar">
  <div class="brand"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/></svg>Reader</div>
  <nav aria-label="頁碼"><button id="prev" aria-label="上一頁">‹</button><output id="page">1 / 3</output><button id="next" aria-label="下一頁">›</button></nav>
  <div class="tools"><button id="smaller" aria-label="縮小文字">A−</button><button id="larger" aria-label="放大文字">A＋</button><button id="paper" aria-pressed="false">暗色</button><button id="bookmark" aria-pressed="false">收藏</button></div>
</header>
<main>
  <div id="chapter">線性代數　 /　 01</div>
  <h1 id="headline">少一個維度，留下了什麼？</h1>
  <p id="lead">從影子的長度，理解投影如何保留一個方向的資訊。</p>
  <figure id="cover">
    <svg viewBox="0 0 760 270" role="img" aria-label="斜線、投影與重疊的圓">
      <rect width="760" height="270" fill="#163f47"/>
      <path d="M0 240L470 28L760 165V270H0Z" fill="#2a6867"/>
      <circle cx="540" cy="124" r="90" fill="#ffc574"/>
      <circle cx="438" cy="153" r="90" fill="#7cd1b4" opacity=".88"/>
      <g id="rays" fill="none" stroke="#e0f6e8" stroke-width="1" opacity=".78"></g>
      <path d="M80 221H680M540 35V221" stroke="#fff" stroke-dasharray="4 5"/>
      <path d="M80 221L540 35" stroke="white" stroke-width="2"/>
      <g fill="#fff"><circle cx="80" cy="221" r="5"/><circle cx="540" cy="35" r="5"/><circle cx="540" cy="221" r="5"/></g>
    </svg>
    <figcaption>圖 01　同一個向量，在不同方向留下不同的投影。</figcaption>
  </figure>
  <h2 id="topic">從一束平行光開始</h2>
  <p id="bodyText">想像桌上有一支斜放的鉛筆。正上方的光照下來，桌面留下的影子只保留了水平方向的長度。若只知道影子，你能還原鉛筆的傾角嗎？</p>
</main>`,
    css:`* { box-sizing:border-box }
body { margin:0; color:#163d41; background:#f9f8f2; font:16px/1.85 "Segoe UI","Microsoft JhengHei",sans-serif }
#toolbar { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:13px 4%; background:#fff; border-bottom:1px solid #c9d8d3; font-size:14px }
.brand,.tools,nav { display:flex; align-items:center; gap:5px }
.brand { gap:9px; font-size:20px; letter-spacing:-.03em; font-weight:700 }
button { cursor:pointer; color:inherit; font:inherit; min-height:34px; min-width:32px; border:0; background:none; border-radius:7px; padding:2px 9px }
button:hover { background:#e0efe9; color:#143b36 }
button:disabled { opacity:.35; cursor:default }
nav button { font:25px Georgia }
output { min-width:48px; text-align:center; font-variant-numeric:tabular-nums }
#bookmark { background:#12665c; color:white; padding-inline:15px }
#bookmark[aria-pressed=true] { background:#f5bb65; color:#18383b }
main { max-width:850px; padding:6% 7% 60px; margin:auto }
#chapter { color:#31786b; font-size:13px; font-weight:bold; letter-spacing:.13em }
h1,h2 { font-family:Georgia,"Noto Serif TC","PMingLiU",serif; text-wrap:balance; line-height:1.4; margin:14px 0 10px }
h1 { letter-spacing:.015em; font-size:clamp(1.65em,4.3vw,2.45em) }
h2 { font-size:1.45em; margin-top:1.35em }
p { margin:0 0 1em }
#lead,figcaption { color:#51706c }
figure { margin:2em 0 1.5em }
figure svg { display:block; width:100%; border-radius:3px }
figcaption { margin-top:8px; font-size:13px }
body.dark { color:#f1f5e9; background:#11292c }
.dark #toolbar { background:#1b383c; border-color:#345258 }
.dark :is(#chapter,#lead,figcaption) { color:#a4ccc0 }
@media(max-width:590px) {
  #toolbar { flex-wrap:wrap }
  .tools { width:100%; justify-content:flex-end; border-top:1px solid #dee6e2; padding-top:6px }
  main { padding-top:32px }
}
@media(max-width:340px) {
  .brand {font-size:16px;gap:4px}
  .tools,nav {gap:2px}
  button {min-width:26px;padding-inline:5px}
  #bookmark {padding-inline:8px}
  #toolbar {font-size:13px}
  main {padding-top:20px}
}`,
    js:`const $ = id => document.getElementById(id);
const pages = [
  [$('headline').textContent,$('lead').textContent,$('topic').textContent,$('bodyText').textContent],
  ['影子也有方向','把投影軸轉動一點，影子的長度就會改變。','轉動你的參考軸','同一個向量固定不動，轉動的是刻度尺。當尺與向量平行，留下的長度最大。'],
  ['哪些資訊消失了？','從一維回到二維，還需要額外的線索。','找回遺失的分量','把所有投影在同一點的向量畫出來，你會得到一條垂直於投影軸的直線。']
];
let index=0, size=16;
const kept=new Set();
function render(){
  ['headline','lead','topic','bodyText'].forEach((id,i)=>$(id).textContent=pages[index][i]);
  $('page').textContent=(index+1)+' / '+pages.length;
  $('chapter').textContent='線性代數　 /　 0'+(index+1);
  $('prev').disabled=index===0;
  $('next').disabled=index===pages.length-1;
  $('bookmark').textContent=kept.has(index)?'已收藏':'收藏';
  $('bookmark').setAttribute('aria-pressed',kept.has(index));
}
$('prev').onclick=()=>{index--;render()};
$('next').onclick=()=>{index++;render()};
$('paper').onclick=()=>{
  const dark=document.body.classList.toggle('dark');
  $('paper').textContent=dark?'亮色':'暗色';
  $('paper').setAttribute('aria-pressed',dark);
};
$('bookmark').onclick=()=>{if(kept.has(index))kept.delete(index);else kept.add(index);render()};
$('larger').onclick=()=>document.body.style.fontSize=(size=Math.min(26,size+2))+'px';
$('smaller').onclick=()=>document.body.style.fontSize=(size=Math.max(12,size-2))+'px';
for(let i=0;i<27;i++){
  const line=document.createElementNS('http://www.w3.org/2000/svg','path');
  line.setAttribute('d','M-10 '+(20+8*i)+' C230 '+(18+14*i)+' 280 '+(440-15*i)+' 780 '+(60+8*i));
  $('rays').append(line);
}
render();`
  }
};
