const {chromium,open,screenshot,log,refs}=require('./browser.cjs');
const assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({headless:true,channel:'chromium',args:['--enable-gpu']});
 try{
 const {page,errors}=await open(b,1,screenshot);
 const result=await page.evaluate(async()=>{
  const x=__main;
  const lens=SHOT_OPTICS.packLens(OPT,x.sys,x.opt,{focusMm:2000});
  const scene=await SHOT_SCENES.getScene('procedural-board');
  const backend=await SHOTGPU.create();
  const digest=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),v=>v.toString(16).padStart(2,'0')).join('');
  async function run(spp,limit,stop){
   const frames=[];
   const task=backend.render(lens,scene,{outW:720,outH:480,targetSpp:spp,seed:3,previewIntervalMs:limit},{onProgress(s){frames.push([s.pass,s.done,!!s.linearRgb]);if(stop&&s.pass===2)task.cancel()}});
   const r=await task.promise;return {frames,hits:r.hits,emitted:r.emitted,done:r.done,cancelled:r.cancelled,sha:r.linearRgb && await digest(r.linearRgb),pass:r.pass,spp:r.sppDone};
  }
  try{
   const outcomes=[await run(1),await run(8),await run(8,60000,true),await run(8,60000),await run(8,0)];
   const map=GPUBuffer.prototype.mapAsync;
   for (const bad of ['shot-counters-read','shot-frame-staging-read']) {
    const buffers=[];
    GPUBuffer.prototype.mapAsync=function(...args){
     buffers.push(this);
     if(this.label===bad)return Promise.reject(new Error('test: '+bad));
     return map.apply(this,args);
    };
    try { await run(1);throw Error('failed to trigger'); }
    catch(e){if(e.message!=='test: '+bad)throw e}
    finally{GPUBuffer.prototype.mapAsync=map}
    if(buffers.length!==2||buffers.some(b=>b.mapState!=='unmapped'))throw Error('Leaked mapping after '+bad);
    outcomes.push(await run(1));
   }
   return outcomes;
  }
  finally{backend.dispose()}
 });
 assert.deepEqual(errors,[]);const [one,all,cancel,limited,again,...retries]=result;
 assert.equal(cancel.sha,null);assert.equal(cancel.pass,2);assert(cancel.spp>1);
 for(const retry of retries)assert.deepEqual(retry,one);
 assert.deepEqual(one.frames,[[1,true,true]]);assert(all.frames.every(x=>x[2]));assert(cancel.cancelled&&!cancel.done);assert.deepEqual(again,all);
 assert.equal(limited.sha,all.sha);assert.equal(limited.hits,all.hits);assert.equal(limited.emitted,all.emitted);assert(limited.done);assert(limited.frames.every((x,i)=>x[2]===(i===0||x[1])));
 log('gpu-control.jsonl',{rev:refs[1],result});console.log('Single pass, full preview, counters-only pass, cancel, restart, identical final floats OK');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
