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
// Restore all baseline GPU scripts, including files removed by the candidate.
const gpuFiles = execFileSync('git',['ls-tree','-r','--name-only',rev,'js'],{cwd:root,encoding:'utf8'})
  .split('\n').filter(f=>f.startsWith('js/spot-') && f.endsWith('.js'));
const base = new Map(['js/app.js','js/optics.js','index.html',...gpuFiles].map(f=>[f,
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
    if(variant==='base' && base.has(name)) return route.fulfill({body:base.get(name),
      contentType:name.endsWith('html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'});
    const file=path.resolve(root,name);
    if(!file.startsWith(root+path.sep) || !fs.existsSync(file)) return route.fulfill({status:404});
    if(variant==='missing-gpu' && name==='js/spot-webgpu-shader.js') return route.fulfill({status:404});
    if(variant==='bad-shader' && name==='js/spot-webgpu-shader.js')
      return route.fulfill({body:'var SPOT_GPU_SOURCE = "invalid";',contentType:'text/javascript'});
    if(variant==='bad-probe' && name==='js/spot-webgpu.js') {
      const body=fs.readFileSync(file,'utf8').replace('const side =','if(di===1) probes[3]=-1; const side =');
      return route.fulfill({body,contentType:'text/javascript'});
    }
    if(variant==='stalled-gpu' && name==='js/spot-webgpu.js')
      return route.fulfill({body:'var SPOTGPU = {create:()=>new Promise(()=>{})};',contentType:'text/javascript'});
    if(name==='js/spot-simd.wasm') {
      assert.notEqual(variant,'base');
      if(variant==='404') return route.fulfill({status:404});
      if(variant==='invalid') return route.fulfill({body:'not wasm'});
      if(variant==='slow') return; // leave pending until the page closes
    }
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
          if(m.type==='prep') { r.stats={}; r.dd=m.dd; r.prepared=ms; }
          if(m.type==='labels') {
            r.dd=m.dd;
            m.stats.forEach((st,fi)=>{ r.stats[m.di+':'+fi]=[st,st.half]; });
          }
          if(m.type==='panel') { r.first??=ms; r.stats[m.di+':'+m.fi]=[m.stats,m.half]; }
          if(m.type==='error') r.error=m.message;
          if(m.type==='done') Object.assign(r,{ms,engine:m.engine,rays:m.rays,refined:m.refined,fallback:m.fallback});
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
async function run(page,c,backend='js') {
  await page.evaluate(({R,nf,wl,px,backend})=>{
    document.getElementById('spotBackend').value=backend;
    for(const [id,v] of Object.entries({spotN:R,spotNF:nf,spotWl:wl,spotPx:px,spotUm:600})) document.getElementById(id).value=v;
    window.result={stats:{},start:performance.now()};
    document.getElementById('spotBtn').click();
  },{...c,backend});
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
  assert(!r.error,r.error); if(backend==='js') assert(r.engine.startsWith('JavaScript'));
  assert.equal(r.rgba.length,c.nf*(c.objd?3:2)); assert.equal(Object.keys(r.stats).length,r.rgba.length);
  if(backend==='js' && c.id===sample.id && c.R===100000 && c.nf===6) assert.equal(r.rays,6005832);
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
// --gpu: alternate GPU engines, use unmodified upstream JS for numerical reference.
// --gpu --matrix: additional lenses; --gpu --faults: verify full-frame CPU fallback.
async function gpuCompare(browser,c) {
  const ref=await open(browser,c,'base');
  const cpu=await run(ref.page,c);
  assert.deepEqual(ref.errors,[]); await ref.page.close();
  const faults=flag('faults'), matrixMode=flag('matrix');
  const variants=faults?['missing-gpu','bad-shader','bad-probe','stalled-gpu']:matrixMode?['mixed']:['base','mixed'];
  const times=[];
  for(let i=0;i<(faults||matrixMode?1:rounds);i++) {
    for(const variant of i%2?variants.slice().reverse():variants) {
      const {page,errors}=await open(browser,c,variant);
      const samples=[];
      for(let j=0;j<(faults||matrixMode?1:repeat);j++) {
        const r=await run(page,c,'gpu');
        if(faults || c.fallback || (c.allowFallback && r.fallback)) {
          assert(r.fallback && r.engine.startsWith('JavaScript'));
          if(variant==='bad-probe') assert.match(r.fallback,/第 2 行.*抽检位置/);
          if(variant==='stalled-gpu') assert.match(r.fallback,/初始化较慢/);
          assert.deepEqual(r.stats,cpu.stats); assert.deepEqual(r.rgba,cpu.rgba);
        } else {
          assert(r.engine.startsWith('WebGPU'),r.fallback||r.engine);
          if(variant==='mixed') assert(Number.isInteger(r.refined));
        }
        const delta={diam:0,rms:0,T:0}; let labels=0;
        for(const [k,[a]] of Object.entries(cpu.stats)) {
          const [b]=r.stats[k];
          for(const name of Object.keys(delta)) {
            const d=Math.abs(a[name]-b[name]), digits=name==='T'?2:0;
            assert(Number.isFinite(d)); delta[name]=Math.max(delta[name],d);
            if(a[name].toFixed(digits)!==b[name].toFixed(digits)) labels++;
          }
        }
        if(variant!=='base') {
          assert.deepEqual(r.dd,cpu.dd); assert.equal(r.rays,cpu.rays);
          assert(delta.diam<=0.1 && delta.rms<=0.05 && delta.T<=0.0002,JSON.stringify(delta));
        }
        const primaryReplays=Object.values(r.stats).filter(([s])=>s.primaryReplayed).length;
        if(variant==='mixed' && c.id==='nikon-z-58mm-f0-95-noct-s') assert.equal(labels,0,'Noct RMS rounded across the JS label boundary');
        samples.push({ms:r.ms,first:r.first,prepared:r.prepared,engine:r.engine,refined:r.refined,primaryReplays,
          fallback:r.fallback,delta,labels,rays:r.rays,front:r.dd.front});
      }
      times.push({variant,samples}); assert.deepEqual(errors,[]); await page.close();
    }
  }
  console.log(JSON.stringify({c,front:cpu.dd.front,panels:Object.keys(cpu.stats).length,times}));
}
async function main() {
  const browser=await playwright[engine].launch({headless:true,args:flag('gpu')?['--enable-gpu']:[],channel:engine==='chromium'?'chromium':undefined});
  try {
    console.log(JSON.stringify({engine,browser:browser.version(),arch:process.arch,rev,rounds,repeat}));
    if(flag('gpu')) {
      const workloads=flag('faults')?[small]:flag('matrix')?[{},matrix[1],{id:'zeiss-otus-55mm-f1-4'},
        {id:'canon-ef-50mm-f1-8-stm'},{id:'nikon-z-50mm-f1-8-s'},matrix[3],matrix[0],
        {...small,id:'sony-fe-8-14mm-f4-g-fisheye-proto',fallback:true},
        {id:'sony-fe-16-35mm-f2-8-gm-ii',R:50000},{id:'nikon-z-58mm-f0-95-noct-s',R:50000},
        {id:'nikon-z-100-400mm-f4-5-5-6-vr-s',R:50000},
        ...[50000,300000].map(R=>({id:'sony-fe-600mm-f4-gm-oss',R,allowFallback:true}))]:[{}];
      for(const opts of workloads) await gpuCompare(browser,{...sample,...opts});
      return;
    }
    if(flag('lifecycle')) return await lifecycle(browser);
    if(flag('faults')) return await compare(browser,{...sample,...small},['base','404','invalid','slow','csp','js','simd'],1,2);
    for(const opts of flag('matrix')?matrix:[{}]) {
      await compare(browser,{...sample,...opts},flag('ablate')?['base','js','simd']:['base','simd']);
    }
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
