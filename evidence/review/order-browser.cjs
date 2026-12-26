// Run from lens-bench checkout. Only test copies are instrumented, in memory.
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const git=(...args)=>require('node:child_process').execFileSync('git',args,{maxBuffer:32<<20});
const refs=['acf1510bf7773b54cdc80e9a75913db7cd4389d6',process.env.REV||'f376b1b5c3023748207446e0a0f880bf448f97c7'];
const lens='viltrox-af-35mm-f1-2-lab';
const screenshot={id:lens,cfg:0,apmode:'fnoinf',fno:1.26,fmode:'height',fov:21.6,defoc:0,objd:3000,freqs:[20,40,80],mtfmode:'geo',aim:true,colorby:'field',ngrid:32,nfield:6,nfviz:3,nviz:3};
function insert(body,where,extra){assert.equal(body.split(where).length,2,where);return body.replace(where,where+extra)}
const cache=new Map();
function source(ref,name){
  const key=ref+':'+name;if(cache.has(key))return cache.get(key);
  let data=git('show',key);
  if(name==='js/app.js')data=insert(data.toString(),'writeHash(hashState(st));',' window.__mtfw=MTFW; window.__main=last; window.__again=compute;window.__state=state; window.__mainCount=(window.__mainCount||0)+1;');
  if(name==='js/shot-ui.js'){
    data=insert(data.toString(),'function startRender(bumpSeed) {',' window.__start=performance.now();window.__paints=[];');
    data=insert(data,'function handleRenderFrame(st, isFinal) {',' window.__paints.push([st.pass, isFinal,!!st.linearRgb]);');
    data=insert(data,'if (finalState) handleRenderFrame(finalState, true);',` window.__shot={paints:window.__paints,finish:performance.now(),start:window.__start,finalState,opts,info,focus:S.focusMm,fno:S.fno,defoc:S.defocusMm,scene:S.sceneId,blades:S.nBlades,autoFov:S.autoFov};`);
  }
  if(process.env.CPU_ORDER && name==='js/shot-ui.js') {
    if(process.env.CPU_ORDER==='replay')data=insert(data,'function paintLinearFrame(recomputeAutoScale, isFinal) {',' window.settings={...S.isp};');
    assert.equal(data.split('seed: 1,').length,2);
    data=data.replace('seed: 1,','seed: 2,');
  }
  if(process.env.CPU_ORDER && name==='js/shot-cpu.js') {
    // Diagnostic copy only: record arrival order, or replay additions in worker-index order.
    data=insert(data.toString(),'var remaining = activeSlices.length;',` var arrived=[], pending=[], next=0; (window.arrivals??=[]).push(arrived);`);
    data=insert(data,'var acc = res.accum;',` arrived.push(wIdx);`);
    if(process.env.CPU_ORDER==='replay') {
      data=insert(data,'arrived.push(wIdx);',` ((window.slices??=[])[pi]??=[])[wIdx]=acc.slice();`);
    }
    if(process.env.CPU_ORDER==='fixed') {
      data=insert(data,'arrived.push(wIdx);',` pending[wIdx]=acc; while(next<activeSlices.length && pending[activeSlices[next]]){acc=pending[activeSlices[next++]];`);
      data=insert(data.replace('releaseAccumBuf(acc);',''),'rawLinear[k] += acc[k];',' } releaseAccumBuf(acc);');
    }
  }
  cache.set(key,data);return data;
}
async function open(browser,i,c){
 const page=await browser.newPage({viewport:{width:1920,height:1080}}), errors=[], requests=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 page.on('console',e=>{if(e.type()==='error' && !e.text().includes('ERR_FAILED')) console.log(e.text().slice(0,160))});
 await page.route('**/*',r=>{
   const url=new URL(r.request().url());if(['data:','blob:'].includes(url.protocol))return r.continue();
   if(url.origin!=='http://localhost')return r.abort();
   const name=decodeURIComponent(url.pathname.slice(1))||'index.html';
   if(!/^(?:index\.html|(?:js|fonts|img|data)\/[a-zA-Z0-9._+\/-]+)$/.test(name)||name.includes('..'))return r.abort();
   requests.push(name);const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',json:'application/json',woff2:'font/woff2',wasm:'application/wasm'};
   return r.fulfill({body:source(refs[i],name),contentType:mime[name.split('.').pop()]||'application/octet-stream'});
 });
 const hash=Buffer.from(JSON.stringify({v:2,...c})).toString('base64');
 await page.goto('http://localhost/#'+hash);
 await page.waitForFunction(id=>window.__main && document.getElementById('ex').value===id,c.id);
 await page.evaluate(()=>document.fonts.ready.then(()=>true));
 return {page,errors,requests};
}
async function camera(page,scenario,init){
 const {res,spp,backend,scene,pol=false}=scenario;
 await page.evaluate(({res,spp,backend,scene,pol,init})=>{
  const $=id=>document.getElementById(id), change=(id,val)=>{if(id==='shotPol') $(id).checked=val;else $(id).value=String(val); $(id).dispatchEvent(new Event('change',{bubbles:true}))};
  window.__shot=null;
  if(init){$('shotRes').value=res;$('shotSpp').value=spp;$('shotBtn').click();}
  else {change('shotRes',res);change('shotSpp',spp);}
  if($('shotBackend').value!==backend)change('shotBackend',backend);
  if($('shotPol').checked!==pol) change('shotPol',pol);
  if(init || $('shotScene').value!==scene)change('shotScene',scene);
  else if(scenarioRepeat())$('shotRunBtn').click();
  function scenarioRepeat(){return res==='3840x2560' && spp===16;}
 },{res,spp,backend,scene,pol,init});
 try{await page.waitForFunction(()=>window.__shot || document.querySelector('#shotProgTxt').textContent.includes('渲染出错'),null,{timeout:120000});}
 catch(e){console.error(await page.evaluate(()=>['shotProgTxt','shotPerfBadge','shotNotice','shotScene','shotLensName'].map(id=>document.getElementById(id).textContent)));throw e;}
 const s=await page.evaluate(async()=>{
   const $=id=>document.getElementById(id);
   const digest=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),b=>b.toString(16).padStart(2,'0')).join('');
   const {start,finish,finalState:f,opts,info,...settings}=window.__shot;
   const cv=$('shotCanvas');const rgba=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;
   const linear=await digest(f.linearRgb), image=await digest(rgba);
   return {opts,info,...settings,emitted:f.emitted,hits:f.hits,passes:f.pass,spp:f.sppDone,ms:f.elapsedMs,wall:finish-start,rate:f.mraysPerSec,linear,image,linearBytes:f.linearRgb.byteLength,rgbaBytes:rgba.byteLength,lens:$('shotLensTag').textContent,ui:$('shotProgTxt').textContent};
 });
 assert.equal(`${s.opts.outW}x${s.opts.outH}`,res);assert.equal(s.spp,spp);assert.equal(s.info.type,backend);assert.equal(s.scene,scene);assert.equal(s.opts.usePol,pol);assert(s.hits>0 && s.emitted>s.hits);assert.equal(s.linearBytes,s.opts.outW*s.opts.outH*12);assert.equal(s.rgbaBytes,s.opts.outW*s.opts.outH*4);
 return s;
}
const standard={res:'3840x2560',spp:16,backend:'gpu',scene:'procedural-board'};
const shots=[standard,standard,{...standard,res:'1080x720',spp:4,pol:true},{...standard,res:'1080x720',spp:4,scene:'bust_remaster_web'},{...standard,res:'1080x720',spp:4,backend:'cpu'}];
const log=(file,v)=>fs.appendFileSync(path.join(__dirname,file),JSON.stringify(v)+'\n');
async function shoot(browser,rounds,probe){
 for(let round=0;round<rounds;round++) for(const i of round%2?[1,0]:[0,1]){
  const {page,errors,requests}=await open(browser,i,screenshot);
  try{
   for (let j=0;j<(probe?1:round===0?shots.length:2);j++){
    const s=await camera(page,shots[j],j===0);console.log(round,i,j,s.info.label,s.lens,s.focus,s.opts.seed,Math.round(s.wall),s.paints,s.ui,s.linear.slice(0,10),s.image.slice(0,10));
    if(probe)console.log(s);
    log(probe?'probe.jsonl':'camera.jsonl',{rev:refs[i],round,i,j,...s});
   }
   assert(!requests.includes('js/spot-simd.wasm'));assert.deepEqual(errors,[]);
  }finally{await page.close()}
 }
}
module.exports={open,camera,shoot,refs,screenshot,log,chromium};
if(require.main===module)(async()=>{
 const browser=await chromium.launch({headless:true,channel:'chromium',args:['--enable-gpu']});
 try{console.log(browser.version()); await shoot(browser,+(process.argv[2]||1),process.argv.includes('--probe'))}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
