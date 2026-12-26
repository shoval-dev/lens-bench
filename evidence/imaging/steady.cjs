const {open,chromium,screenshot,refs,log}=require('./browser.cjs');
const assert=require('node:assert/strict');
const n=+(process.env.PAIRS||16);
(async()=>{
 const b=await chromium.launch({headless:true,channel:'chromium',args:['--enable-gpu']});
 try{for(const [test,c] of [screenshot,...['geo','diff'].map(mtfmode=>({...screenshot,ngrid:48,nfield:31,mtfmode}))].entries()){
  let ref;const tabs=[],times=[[],[]];
  for(let i=0;i<2;i++){
   tabs.push(await open(b,i,c));await tabs[i].page.waitForFunction(()=>__mtfw.st==='ready');
  }
  for(let k=-6;k<n;k++)for(const i of k%2?[1,0]:[0,1]){
   const {page,errors,requests}=tabs[i];
   const start=await page.evaluate(()=>{const n=__mainCount;__again();return n});
   await page.waitForFunction(n=>__mainCount>n,start);
   const r=await page.evaluate(()=>({dt:__main.dt,threads:document.getElementById('perfBadge').title,mtf:__main.mtf}));
   ref??=r.mtf;assert.deepEqual(r.mtf,ref);assert.equal(r.mtf.rows.length,c.nfield);assert.equal(r.mtf.mode,c.mtfmode);assert(r.threads.includes('×'));assert(!requests.includes('js/spot-simd.wasm'));assert.deepEqual(errors,[]);
   log(process.env.FILE||'steady.jsonl',{test,c,k,i,rev:refs[i],ms:r.dt,rays:r.mtf.rays,threads:r.threads});if(k>=0)times[i].push(r.dt);
  }
  console.log(test,c.mtfmode,times.map(t=>t.toSorted((a,b)=>a-b)[n>>1]),times[1].filter((x,i)=>x<times[0][i]).length+'/'+n);for(const t of tabs)await t.page.close();
 }}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
