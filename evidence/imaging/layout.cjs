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
 const b=await pw[engine].launch(engine==='chromium'?{channel:'chromium',headless:true}:{headless:true});
 try{
 for(const mode of ['geo','diff']){
 const tabs=[];const big=engine==='chromium';
 for(let i=0;i<2;i++){
  const t=await open(b,i,{...screenshot,ngrid:big?48:32,nfield:big?31:6,mtfmode:mode});tabs.push(t);
  await t.page.waitForFunction(()=>__mtfw.st==='ready');
 }
 const edits=[{fno:2.8},{objd:1500},{defoc:.01},{freqs:'15 30 60'},{aim:false},{nm:501.3},{ngrid:24},{nfield:9},{mtfmode:mode==='geo'?'diff':'geo'},{fov:17}];
 const cases=[{},{},...Array.from({length:big?14:4},(_,k)=>({colorby:k%2?'field':'wvl'})),{nviz:7},{nfviz:5},...edits.map((p,k)=>({...p,nviz:k%2?7:3})),{}, {nviz:5}];
 for(let k=0;k<cases.length;k++){
  const pair=[],input=cases[k];
  for(const i of k%2?[1,0]:[0,1])pair[i]=await run(tabs[i],input);
  assert.equal(pair[0].hash,pair[1].hash,JSON.stringify({mode,k,input,pair}));
  const reuse=Object.keys(input).length===1;
  assert.equal(pair[1].reused,reuse,JSON.stringify({mode,k,input,pair}));assert(!pair[0].reused);
  log('layout-'+engine+'.jsonl',{engine,version:b.version(),refs,mode,k,input,pair});
 }
 console.log(engine,b.version(),mode,cases.length,'equal; cache decisions OK');
 for(const t of tabs)await t.page.close();
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
