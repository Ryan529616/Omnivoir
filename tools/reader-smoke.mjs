// Run in the exported tree. Use a new data directory, browser profile and
// port for each locale. The only documents used are the two bundled PDFs.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium,firefox,webkit} from 'playwright-core';

const root=fileURLToPath(new URL('..',import.meta.url));
const engine=process.argv[2]||'chromium',driver={chromium,firefox,webkit}[engine];
const shots=process.env.KGR_SMOKE_SHOTS;
if(shots)await fs.mkdir(shots,{recursive:true});
const browser=await driver.launch({headless:true,executablePath:process.env.KGR_SMOKE_BROWSER||undefined});
console.log(process.platform,engine,browser.version(),process.version);
try{
  for(const lang of ['zh','en'])await check(lang);
}finally{await browser.close();}

async function check(lang){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'reader-smoke-'));
  const ctx=await browser.newContext({viewport:{width:1440,height:988},colorScheme:'light',acceptDownloads:true});
  const p=await ctx.newPage(),errors=[],outside=[],model=[];
  const linux=process.platform==='linux';
  const svc=spawn(linux?'sh':process.execPath,[linux?'start.sh':'server/server.mjs'],{
    cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe'],
    env:{...process.env,KGR_DATA_DIR:dir,KGR_PORT:String(19000+Math.floor(Math.random()*27000)),KGR_PORT_TRIES:'1',
      KGR_TEST:'1',KGR_NO_OPEN:'1',KGR_LANGUAGE:lang,KGR_NO_REAL:'1',KGR_RIS:'off',KGR_NOTES:'',
      KGR_CLAUDE_CMD:'reader-smoke-no-account',KGR_CODEX:'off',KGR_GEMINI:'off'}});
  const shot=async name=>{if(shots)await p.screenshot({path:path.join(shots,lang+'-'+name+'.png')});};
  const onPage=n=>p.waitForFunction(n=>document.querySelector('#pn').value===String(n)&&
    document.querySelector('.pg[data-n="'+n+'"][data-ready] .textLayer span'),n);
  p.setDefaultTimeout(14000);
  try{
    const url=await new Promise((ok,no)=>{
      let log='';
      const timer=setTimeout(()=>no(Error('Startup timeout '+log.slice(-450))),18000);
      svc.stdout.on('data',b=>{log+=b;const hit=log.match(/http:\/\/127\.0\.0\.1:\d+\//);if(hit){clearTimeout(timer);ok(hit[0]);}});
      svc.stderr.on('data',b=>{log+=b;});
      svc.once('exit',()=>{clearTimeout(timer);no(Error('Startup failed '+log.slice(-450)));});
      svc.once('error',no);
    });
    ctx.on('page',pg=>pg.on('pageerror',e=>errors.push(e.message)));
    p.on('pageerror',e=>errors.push(e.message));
    await ctx.route('**/*',route=>{
      const u=route.request().url();
      if(/^https?:/.test(u)&&!u.startsWith(url)){outside.push(new URL(u).host);return route.abort();}
      if(/^\/api\/(ask|chat|artifacts\/ask)$/.test(new URL(u).pathname)){model.push(u);return route.abort();}
      return route.continue();
    });
    await p.goto(url);await p.waitForSelector('#samplePDF');
    assert.equal(await p.title(),'Omnivoir');
    assert.equal(await p.locator('#landAsk').count(),0);
    assert.ok(await p.isVisible('#dq')&&await p.isHidden('#bTalk'));
    assert.equal(await p.locator('#teachStart').count(),0);
    const welcome=await p.locator('#home .st').boundingBox(),chat=await p.locator('#desk').boundingBox();
    assert.ok(chat.x>=welcome.x+welcome.width-1 && Math.abs(chat.y-welcome.y)<1);
    const features=await p.evaluate(()=>JSON.parse(document.querySelector('meta[name=kgr-settings]').content).has);
    assert.equal(features.own,false);assert.equal(features.maker,false);assert.equal(features.glasses,false);
    assert.equal(features.notes,'');
    assert.equal(await p.locator('#openGlasses').count(),0);
    assert.equal((await ctx.request.get(url+'glasses/index.html')).status(),404);
    assert.equal((await ctx.request.get(url+'glasses/books.js')).status(),200);
    assert.equal((await ctx.request.get(url+'api/lessons')).status(),403);
    console.log('PASS',lang,'public configuration, no preconfigured notes, optional studio disabled, local API requires token');
    await p.waitForSelector('#aiSetup');assert.ok(await p.isVisible('#bOpen2'));
    if(linux){
      await p.click('#aiSetup summary');
      assert.doesNotMatch(await p.innerText('#aiSetup'),/PowerShell|install\.ps1/i);
      assert.match(await p.innerText('#aiSetup'),/Linux/);
      await p.click('#aiSetup summary');
    }
    await p.mouse.move(5,5);await shot('home');
    await p.fill('#dq','Draft from first launch');
    await p.setViewportSize({width:390,height:760});
    await p.click('#landChat');await p.waitForSelector('#dq:visible');
    assert.ok(await p.isHidden('#bTalk') && await p.isHidden('#samplePDF'));
    await p.click('#landClose');await p.waitForSelector('#samplePDF:visible');
    await p.setViewportSize({width:1440,height:960});
    await p.click('#landFiles');await p.waitForSelector('#collection input');
    await p.click('#landHome');await p.waitForSelector('#samplePDF:visible');
    assert.equal(await p.inputValue('#dq'),'Draft from first launch');
    await p.click('#samplePDF');await onPage(1);
    await p.click('#rkOpen');await p.waitForSelector('#readingKit [data-task=artifacts]');
    assert.doesNotMatch(await p.innerText('#readingKit'),/Glasses Studio/);
    await p.click('#rkClose');
    assert.equal((await p.textContent('#pt')).trim(),'3');
    assert.match(await p.textContent('#where'),lang==='zh'?/取樣/:/Sampling/);
    assert.equal(await p.title(),'Omnivoir');
    await p.click('#bSel');
    const area=await p.locator('.pg[data-n="1"]').evaluate(el=>{
      const vp=document.getElementById('vp');
      vp.scrollTop+=el.getBoundingClientRect().top+535*el.offsetWidth/800-vp.getBoundingClientRect().top-vp.clientHeight/2;
      const r=el.getBoundingClientRect();return {x:r.x,y:r.y,k:r.width/800};
    });
    const move=(x,y)=>p.mouse.move(area.x+area.k*x,area.y+area.k*y,{steps:6});
    await shot('page');await move(70,438);await p.mouse.down();await move(480,574);await shot('drag');await move(729,648);await p.mouse.up();
    await p.waitForSelector('.fl-head');await shot('crop');
    await p.click('.fl-head');await p.waitForSelector('.fl-row[data-kind="body"]');
    console.log(lang,'links',await p.locator('.fl-row').evaluateAll(rows=>rows.map(x=>x.dataset.kind).join(' ')));
    assert.equal(await p.locator('.fl-row[data-kind="body"]').count(),2);
    assert.match(await p.innerText('.fl-row[data-kind="eq"]'),/cos/);
    assert.match(await p.innerText('.fl-row[data-kind="table"]'),/0\.375/);
    await p.locator('.fl-row[data-kind="body"] input').last().check();
    await p.mouse.move(5,5);await shot('links');
    await p.locator('.fl-row[data-kind="body"] .fl-go').last().click();await onPage(2);
    await shot('source');
    await p.click('.fl-row[data-kind="table"] .fl-go');await onPage(3);
    await shot('table');await p.click('#ret');await onPage(2);await p.click('#ret');await onPage(1);
    assert.ok(await p.locator('.fl-row[data-kind="body"] input').last().isChecked());
    await shot('back');
    await p.click('#newTab');await p.waitForSelector('#empty:not([hidden])');
    await p.setInputFiles('#file',path.join(root,'web/samples/sampling-'+(lang==='zh'?'en':'zh')+'.pdf'));
    await p.waitForFunction(()=>document.querySelectorAll('.doc-tab').length===2);
    assert.equal(await p.title(),'Omnivoir');
    await p.click('.doc-tab:first-child button:first-child');await onPage(1);
    await p.waitForFunction(()=>document.querySelector('.doc-tab:first-child #where'));
    assert.equal(await p.title(),'Omnivoir');
    assert.match(await p.textContent('#where'),lang==='zh'?/取樣/:/Sampling/);
    // Observe both promises before clicking. If WebKit exits during the click,
    // the pending page event must not mask the browser's original error.
    console.log(lang,'opening a second window');
    const [next]=await Promise.all([
      ctx.waitForEvent('page',{timeout:12000}),
      p.click('#newWindow')
    ]);
    await next.waitForSelector('#bOpen2',{timeout:14000});assert.equal(await next.evaluate(()=>!!window.opener),false);
    await next.close();
    // Exercise the real OCR worker and both local language packs.
    const recognized=await p.evaluate(async()=>{
      const {localWorker}=await import('/scan-reader.js');
      const c=document.createElement('canvas');c.width=580;c.height=122;
      const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
      g.fillStyle='black';g.font='bold 64px sans-serif';g.fillText('READER 2026',28,85);
      const worker=await localWorker(()=>{});
      try{return (await worker.recognize(c)).data.text;}finally{await worker.terminate();}
    });
    assert.match(recognized,/2026/);
    await p.click('#bHome');
    await p.waitForSelector('#resumeShelf #bBack');
    assert.equal((await p.textContent('#mark')).trim(),'Omnivoir');
    assert.equal(await p.title(),'Omnivoir');
    assert.ok(await p.isVisible('#dq')&&await p.isHidden('#bTalk'));
    assert.ok(await p.isHidden('#home .st'));
    assert.equal(await p.inputValue('#dq'),'Draft from first launch');
    assert.equal(await p.locator('#landNav #landAsk').count(),0);
    await p.fill('#dq','A draft on the reading desk');
    await p.click('#landFiles');
    await p.waitForSelector('#collection input[type=search]');
    await p.click('#landHome');
    assert.equal(await p.inputValue('#dq'),'A draft on the reading desk');
    assert.ok(await p.isHidden('#bTalk'));
    await p.click('#resumeShelf #bBack');
    await onPage(1);
    await p.click('#bHome');
    await p.waitForSelector('#resumeShelf #bBack');
    await p.click('#shelf [data-new]');
    await p.fill('#wsn','Signals');
    await p.press('#wsn','Enter');
    await p.waitForSelector('#workspaceCompare:visible');
    await p.evaluate(async()=>{
      const {api}=await import('/api.js');
      const parent=document.querySelector('#ws').dataset.ws;
      const child=await api('shelves/change',{op:'new',name:'Notes',up:parent});
      const other=await api('shelves/change',{op:'new',name:'Outside',up:''});
      for(const [id,title,byte] of [[parent,'Wave','a'],[child.id,'Phase','b'],[other.id,'Outside','c']]){
        await api('shelves/change',{op:'add',id,items:[{name:title+'.pdf',sha:byte.repeat(64),pages:1,kind:'pdf'}]});
      }
    });
    await p.click('#workspaceCompare');
    await p.waitForSelector('#lbBody .lb-docs label');
    const sources=await p.locator('#lbBody .lb-docs').innerText();
    assert.match(sources,/Wave\.pdf/);assert.match(sources,/Phase\.pdf/);
    assert.doesNotMatch(sources,/Outside\.pdf/);
    await p.keyboard.press('Escape');
    await p.waitForSelector('#studio',{state:'hidden'});
    await p.reload();
    await p.waitForSelector('#shelf .wn');
    await p.setViewportSize({width:560,height:680});
    await p.click('#landToggle');await p.click('#landFiles');
    await p.waitForSelector('#fileFilters input');
    await p.fill('#fileFilters input','Wave');
    await p.waitForSelector('#collection .ri');
    assert.equal(await p.locator('#collection .ri').count(),1);
    await p.click('#landChat');await p.waitForSelector('#dq:visible');
    assert.ok(await p.isHidden('#bTalk'));
    await p.click('#landClose');await p.waitForSelector('#fileFilters input:visible');
    console.log('PASS',lang,'resume, draft, collection, nested workspace scope, compact navigation');
    assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);assert.deepEqual(model,[]);
    console.log('PASS',lang,'offline startup, sample, crop, links, equation, table, return, tabs, window and OCR');
  }catch(e){
    console.error('Reader smoke test failed',lang,{connected:browser.isConnected(),pageClosed:p.isClosed()},e);
    await shot('failure').catch(()=>{});
    console.error({errors,outside,model,detail:(await p.locator('#cur').textContent({timeout:1000}).catch(()=>''))?.slice(0,700)});
    throw e;
  }finally{
    await ctx.close();
    if(svc.exitCode===null&&svc.signalCode===null){const done=once(svc,'exit');svc.kill();await done;}
    await fs.rm(dir,{recursive:true,force:true,maxRetries:3});
  }
}
