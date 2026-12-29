// Interactive companion to the offline sample. No uploads or external scripts.
const $=id=>document.getElementById(id);
const translated=[...document.querySelectorAll('[data-en]')];
for(const node of translated)node.dataset.zh=node.textContent;
let english=location.hash==='#en'||(location.hash!=='#zh'&&!navigator.language.toLowerCase().startsWith('zh'));
let rate=8,frame='sampling';
const descriptions={
 start:['第一次打開就能選文件或在右側提問。下次回來，歡迎內容會換成最近閱讀的文件。','Choose a file or start a conversation on the right. Your recent reading appears here next time.'],
 sampling:['按 B 框住橘色波形。展開「正文與引用」，找到提到這張圖的段落。','Press B and draw around the orange plot. Open Passages & references to see where the paper mentions it.'],
 source:['點第 2 頁的引用，回到解釋取樣與混疊的段落。','Follow the link to page 2 to read why the same points can describe two frequencies.'],
 table:['到第 3 頁核對表格，再返回原圖。還沒送出的問題會留在輸入框。','Check the measurements on page 3. Go back to the figure and pick up your draft.']
};
const select=(button,active)=>button.setAttribute('aria-pressed',String(active));
const y=(frequency,t)=>88-66*Math.cos(2*Math.PI*frequency*t);
const wave=f=>Array.from({length:501},(_,i)=>(i?'L':'M')+(10+i)+' '+y(f,i/500).toFixed(2)).join(' ');
$('origin').setAttribute('d',wave(6));
function graph(){
  const alias=rate<12?rate-6:6;
  $('alias').setAttribute('d',wave(alias));
  $('points').innerHTML=Array.from({length:rate+1},(_,i)=>`<circle cx="${10+i*500/rate}" cy="${y(6,i/rate)}" r="4.6"/>`).join('');
  for(const b of $('rates').children)select(b,+b.textContent===rate);
  $('caption').textContent=rate<12
    ?(english?`At ${rate} samples per second, a ${alias} Hz wave passes through the same points as the 6 Hz wave.`:`每秒取樣 ${rate} 次時，${alias} Hz 和 6 Hz 的波會穿過完全相同的點。`)
    :(english?'Now the six cycles are visible. Try eight samples per second and compare.':'現在能看出六次振盪了。換成每秒取樣八次，比較看看。');
}
function show(){
  for(const b of document.querySelectorAll('[data-frame]')){
    select(b,b.dataset.frame===frame);
    if(b.dataset.frame===frame)$('screen').alt=b.textContent;
  }
  $('screen').src=$('full').href=frame+'-'+(english?'en':'zh')+'.png';
  $('explain').textContent=descriptions[frame][english?1:0];
  $('screen').alt=$('explain').textContent;
}
function render(){
  document.documentElement.lang=english?'en':'zh-Hant';
  for(const node of translated)node.textContent=english?node.dataset.en:node.dataset.zh;
  $('language').lang=english?'zh-Hant':'en';$('language').textContent=english?'繁體中文':'English';
  document.title=english?'Omnivoir · Read anything. Ask right here.':'Omnivoir · 讀到這裡，我有個問題。';
  $('sample').href=$('sample').href.replace(/sampling-(en|zh)\.pdf/,'sampling-'+(english?'en':'zh')+'.pdf');
  $('guide').href=$('guide').href.replace(/GUIDE(\.zh-TW)?\.md/,english?'GUIDE.md':'GUIDE.zh-TW.md');
  graph();show();
}
$('language').onclick=()=>{english=!english;history.replaceState(null,'',english?'#en':'#zh');render();};
for(const b of $('rates').children)b.onclick=()=>{rate=Number(b.textContent);graph();};
for(const b of document.querySelectorAll('[data-frame]'))b.onclick=()=>{frame=b.dataset.frame;show();};
render();
