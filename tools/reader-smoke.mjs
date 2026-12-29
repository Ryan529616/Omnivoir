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
    await p.click('#samplePDF');await onPage(1);
    await p.click('#rkOpen');await p.waitForSelector('#readingKit [data-task=artifacts]');
    assert.doesNotMatch(await p.innerText('#readingKit'),/Glasses Studio/);
    await p.click('#rkClose');
    assert.equal((await p.textContent('#pt')).trim(),'3');
    assert.match(await p.textContent('#where'),lang==='zh'?/取樣/:/Sampling/);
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
    await p.click('.doc-tab:first-child button:first-child');await onPage(1);
    await p.waitForFunction(()=>document.querySelector('.doc-tab:first-child #where'));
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
