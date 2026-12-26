const {open,screenshot,refs,log}=require('./browser.cjs');
const pw=require(process.env.PLAYWRIGHT_PATH||'playwright'),assert=require('node:assert/strict');
const engine=process.env.ENGINE||'chromium';
async function run(tab,params){
 const {page,errors}=tab;
 const n=await page.evaluate(params=>{
  const n=__mainCount;
  for(const [id,v] of Object.entries(params)){
   if(id==='nm')__state.wl[0].nm=v;
   else if(id==='aim')document.getElementById(id).checked=v;
   else document.getElementById(id).value=String(v);
  }
  __again();return n;
 },params);
 await page.waitForFunction(n=>__mainCount>n,n);
 const result=await page.evaluate(async()=>{
  const x=__main;const txt=JSON.stringify([x.mtf,x.lay,x.aber,x.ri,x.fan,...['layout','mtf','aber','fan','mtfTable'].map(id=>document.getElementById(id).innerHTML)],(k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':Number.isFinite(v)?v:String(v)):v);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(txt))),v=>v.toString(16).padStart(2,'0')).join('');
  return {ms:x.dt,reused:document.getElementById('perfBadge').title.includes('复用'),hash,mode:x.mtf.mode,rows:x.mtf.rows.length,rays:x.mtf.rays};
 });assert.deepEqual(errors,[]);return result;
}
(async()=>{
 const b=await pw.chromium.launch({channel:'chromium',headless:true});
 try{
 for (const workers of [true,false]) for(const mode of ['geo','diff']){
  const tabs=[];
  const proxy={newPage:async opts=>{const page=await b.newPage(opts);if(!workers)await page.addInitScript(()=>{window.Worker=undefined});return page}};
  for(let i=0;i<2;i++) {
   const tab=await open(proxy,i,{...screenshot,mtfmode:mode});tabs.push(tab);
   await tab.page.waitForFunction(ready=>__mtfw.st===ready,workers?'ready':'off');
  }
  for(const [input,reuse] of [[{colorby:'wvl'},true],[{},false],[{fno:2.8,nviz:5},false],[{nviz:7},true]]){
    const pair=[];for(const tab of tabs)pair.push(await run(tab,input));
    assert.equal(pair[0].hash,pair[1].hash);assert.equal(pair[1].reused,reuse);assert(!pair[0].reused);
    log('first-view.jsonl',{workers,mode,refs,input,reuse,pair});
  }
  console.log(workers,mode,'first view, forced recalc, input invalidation and reuse OK');
  for(const t of tabs)await t.page.close();
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
