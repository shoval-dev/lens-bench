// Browser A/B. Run from this checkout with Playwright + its Chromium installed.
// SPOT_ROUNDS=4 SPOT_REPEAT=2 node tools/bench-spot.cjs --ablate
// --matrix instead runs four other workloads. --faults and --lifecycle run separately.
const playwright = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const engine = process.env.SPOT_BROWSER || 'chromium';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const root = path.join(__dirname,'..');
const rev = process.env.SPOT_BASE || 'acf1510bf7773b54cdc80e9a75913db7cd4389d6';
const base = new Map(['js/app.js','js/optics.js','index.html'].map(f=>[f,
  execFileSync('git',['show',`${rev}:${f}`],{cwd:root,maxBuffer:16<<20})]));
const sample = {id:'viltrox-af-35mm-f1-2-lab',R:100000,nf:6,px:400,wl:'all',cores:8};
const small = {R:20000,nf:4,px:320,wl:'pri'};
const matrix = [{...small,objd:1000},{id:'sony-fe-12-24mm-f2-8-gm'},
  {...small,cores:1},{R:300000,nf:8,px:500}];
const flag = name=>process.argv.includes('--'+name);
const rounds = +(process.env.SPOT_ROUNDS || 4), repeat = +(process.env.SPOT_REPEAT || 2);

async function open(browser,c,variant) {
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.protocol==='blob:' || url.protocol==='data:') return route.continue();
    if(url.origin!=='http://localhost') return route.abort();
    const name=url.pathname.slice(1) || 'index.html';
    const file=path.resolve(root,name);
    if(!file.startsWith(root+path.sep) || !fs.existsSync(file)) return route.fulfill({status:404});
    if(name==='js/spot-simd.wasm') {
      assert.notEqual(variant,'base');
      if(variant==='404') return route.fulfill({status:404});
      if(variant==='invalid') return route.fulfill({body:'not wasm'});
      if(variant==='slow') return; // leave pending until the page closes
    }
    if(variant==='base' && base.has(name)) return route.fulfill({body:base.get(name),
      contentType:name.endsWith('html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'});
    const headers=variant==='csp' && name==='index.html' ? {'Content-Security-Policy':"script-src 'self' 'unsafe-inline' blob:; worker-src blob:"} : {};
    return route.fulfill({path:file,headers});
  });
  await page.addInitScript(({cores,variant})=>{
    Object.defineProperty(navigator,'hardwareConcurrency',{value:cores});
    if(variant==='js') Object.defineProperty(window,'WebAssembly',{value:undefined});
    window.Worker=class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener('message',({data:m})=>{
          const r=window.result;
          if(!r || m.seq!==r.seq) return;
          const ms=Math.round(performance.now()-r.start);
          if(m.type==='prep') r.dd=m.dd;
          if(m.type==='panel') { r.first??=ms; r.stats[m.di+':'+m.fi]=[m.stats,m.half]; }
          if(m.type==='error') r.error=m.message;
          if(m.type==='done') Object.assign(r,{ms,engine:m.engine,rays:m.rays});
        });
      }
      postMessage(m,...args) {
        if(m.cmd==='run' && m.targetUm) { window.result.seq=m.runSeq; window.spotWorker=this; }
        super.postMessage(m,...args);
      }
      terminate() { if (this===window.spotWorker) window.spotWorker=null; super.terminate(); }
    };
  },{cores:c.cores,variant});
  const hash=Buffer.from(JSON.stringify({v:2,id:c.id,objd:c.objd})).toString('base64');
  await page.goto('http://localhost/#'+hash);
  await page.waitForFunction(id=>document.querySelector('#ex').value===id && document.querySelector('#fanBadge').textContent.includes('视场'),c.id);
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  return {page,errors};
}
async function run(page,c) {
  await page.evaluate(({R,nf,wl,px})=>{
    for(const [id,v] of Object.entries({spotN:R,spotNF:nf,spotWl:wl,spotPx:px,spotUm:600})) document.getElementById(id).value=v;
    window.result={stats:{},start:performance.now()};
    document.getElementById('spotBtn').click();
  },c);
  await page.waitForFunction(()=>window.result.error || !document.querySelector('#spotBtn').disabled,null,{timeout:120000});
  assert(await page.evaluate(()=>!!window.result.ms),await page.locator('#spotBadge').textContent());
  // Hash the actual RGBA after drawing and labelling, outside the timed region.
  const r=await page.evaluate(async()=>{
    const canvases=[...document.querySelectorAll('#spotGrid canvas')];
    const rgba=await Promise.all(canvases.map(async cv=>{
      const data=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;
      const digest=await crypto.subtle.digest('SHA-256',data);
      return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    }));
    return {...window.result,rgba};
  });
  assert(!r.error,r.error); assert(r.engine.startsWith('JavaScript'));
  assert.equal(r.rgba.length,c.nf*(c.objd?3:2)); assert.equal(Object.keys(r.stats).length,r.rgba.length);
  if(c.id===sample.id && c.R===100000 && c.nf===6) assert.equal(r.rays,6005832);
  return r;
}
async function compare(browser,c,variants,n=rounds,k=repeat) {
  let reference;
  const times={};
  for(let i=0;i<n;i++) {
    for(const variant of i%2 ? variants.slice().reverse() : variants) {
      const {page,errors}=await open(browser,c,variant);
      const samples=[];
      for(let j=0;j<k;j++) {
        const {ms,first,engine,rays,dd,stats,rgba}=await run(page,c);
        assert.equal(engine.includes('SIMD'),variant==='simd',`${variant}: ${engine}`);
        const output={rays,dd,stats,rgba}; reference??=output;
        assert.deepEqual(output,reference,`${variant}: output mismatch`);
        samples.push({ms,first});
      }
      (times[variant]??=[]).push(samples);
      assert.deepEqual(errors,[]); await page.close();
    }
  }
  const median = a=>{ a.sort((x,y)=>x-y); return (a[(a.length-1)>>1]+a[a.length>>1])/2; };
  const medians={};
  for(const [name,runs] of Object.entries(times)) {
    medians[name]={cold:median(runs.map(r=>r[0].ms)),firstPanel:median(runs.map(r=>r[0].first)),
      repeat:k>1?median(runs.flatMap(r=>r.slice(1).map(s=>s.ms))):null};
  }
  console.log(JSON.stringify({c,medians,times,reference},(_,v)=>v===Infinity?'Infinity':v));
}
async function lifecycle(browser) {
  const c={...sample,...small}, {page,errors}=await open(browser,c,'simd');
  const a=await run(page,c);
  await page.evaluate(()=>{window.firstWorker=window.spotWorker});
  await run(page,{...c,R:50000,wl:'all',px:400});
  assert(await page.evaluate(()=>window.spotWorker===window.firstWorker));
  await page.evaluate(()=>{
    document.querySelector('#spotN').value='300000'; document.querySelector('#spotBtn').click();
    document.querySelector('#spotStop').click();
  });
  assert(await page.evaluate(()=>!window.spotWorker));
  const b=await run(page,c);
  assert.deepEqual(a.stats,b.stats); assert.deepEqual(a.rgba,b.rgba);
  await page.waitForFunction(()=>!window.spotWorker,null,{timeout:20000});
  const d=await run(page,c);
  assert.deepEqual(a.rgba,d.rgba); assert.deepEqual(errors,[]);
  console.log('Worker reuse, settings change, cancellation, idle release and restart: OK');
  await page.close();
}
async function main() {
  const browser=await playwright[engine].launch({headless:true,channel:engine==='chromium'?'chromium':undefined});
  try {
    console.log(JSON.stringify({engine,browser:browser.version(),arch:process.arch,rev,rounds,repeat}));
    if(flag('lifecycle')) return await lifecycle(browser);
    if(flag('faults')) return await compare(browser,{...sample,...small},['base','404','invalid','slow','csp','js','simd'],1,1);
    for(const opts of flag('matrix')?matrix:[{}]) {
      await compare(browser,{...sample,...opts},flag('ablate')?['base','js','simd']:['base','simd']);
    }
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
