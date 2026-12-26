const {chromium,open,camera,screenshot,log,refs}=require('./order-browser.cjs');
const assert=require('node:assert/strict');
const target={backend:'cpu',scene:'procedural-board',res:'1080x720',spp:4};
function compare(a,b){
 let max=0,n=0,sq=0,peak=0,nonfinite=0;
 assert.equal(a.length,b.length);
 for(let i=0;i<a.length;i++){
  const d=Math.abs(a[i]-b[i]);if(!Number.isFinite(d)){nonfinite++;continue}
  if(d)n++;max=Math.max(max,d);sq+=d*d;peak=Math.max(peak,Math.abs(a[i]),Math.abs(b[i]));
 }
 return {count:a.length,changed:n,max,peak,rmse:Math.sqrt(sq/a.length),nonfinite};
}
async function extract(p){
 const base64=await p.evaluate(()=>{
  const rgb=window.__shot.finalState.linearRgb,cv=document.getElementById('shotCanvas');
  const bytes=new Uint8Array(rgb.byteLength+cv.width*cv.height*4);bytes.set(new Uint8Array(rgb.buffer,rgb.byteOffset,rgb.byteLength));
  bytes.set(cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data,rgb.byteLength);
  const s=[];for(let n=0;n<bytes.length;n+=16384)s.push(String.fromCharCode(...bytes.subarray(n,n+16384)));return btoa(s.join(''));
 });
 const r=Buffer.from(base64,'base64'),np=1080*720;assert.equal(r.byteLength,np*16);
 return {linear:new Float32Array(r.buffer,r.byteOffset,np*3),image:new Uint8Array(r.buffer,r.byteOffset+np*12,np*4)};
}
(async()=>{
 const b=await chromium.launch({headless:true,channel:'chromium',args:['--enable-gpu']});
 try{
  assert(['native','fixed'].includes(process.env.CPU_ORDER));
  const mode=process.env.CPU_ORDER;
  let reference,firstStats;
  for(const i of [0,1]){
   const {page,errors,requests}=await open(b,i,screenshot);
   try{
    const runs=[];
    for(let j=0;j<(mode==='fixed'?2:4);j++){
     const s=await camera(page,target,j===0);assert.equal(s.opts.seed,2);assert.equal(s.info.cores,12);
     firstStats??=s;assert.equal(s.emitted,firstStats.emitted);assert.equal(s.hits,firstStats.hits);
     const x=await extract(page);runs.push(x);reference??=x;
     const compareTo=ref=>({linear:compare(ref.linear,x.linear),image:compare(ref.image,x.image)});
     const self=compareTo(runs[0]),original=compareTo(reference);
     console.log(i,j,JSON.stringify({self,original}));const order=await page.evaluate(()=>window.arrivals.splice(0));assert.equal(order.length,3);log('order-'+mode+'.jsonl',{i,j,rev:refs[i],s,self,original,order});if(mode==='fixed'){assert.equal(original.linear.max,0);assert.equal(original.image.max,0)}
    }
    assert.deepEqual(errors,[]);assert(!requests.includes('js/spot-simd.wasm'));
   }finally{await page.close()}
  }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
