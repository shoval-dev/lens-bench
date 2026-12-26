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
   const r=await task.promise;return {frames,hits:r.hits,emitted:r.emitted,done:r.done,cancelled:r.cancelled,sha:await digest(r.linearRgb)};
  }
  try{return [await run(1),await run(8),await run(8,60000,true),await run(8,60000),await run(8,0)]}
  finally{backend.dispose()}
 });
 assert.deepEqual(errors,[]);const [one,all,cancel,limited,again]=result;
 assert.deepEqual(one.frames,[[1,true,true]]);assert(all.frames.every(x=>x[2]));assert(cancel.cancelled&&!cancel.done);assert.deepEqual(again,all);
 assert.equal(limited.sha,all.sha);assert.equal(limited.hits,all.hits);assert.equal(limited.emitted,all.emitted);assert(limited.done);assert(limited.frames.every((x,i)=>x[2]===(i===0||x[1])));
 log('gpu-control.jsonl',{rev:refs[1],result});console.log('Single pass, full preview, counters-only pass, cancel, restart, identical final floats OK');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
