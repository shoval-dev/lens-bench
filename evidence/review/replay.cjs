// Recombine *upstream* worker outputs only. No candidate code runs in this test.
process.env.CPU_ORDER='replay';
const {chromium,open,camera,screenshot,log,refs}=require('./order-browser.cjs');
const assert=require('node:assert/strict');
const expected=['d05fa3b8c7dcdc09acc0d767da74fa48cd5b763c80a2f582a8e58a76213ab5dd','f8dfe2605b4d4343f0302b4a8d91e2e751f4b522bb945b5779648e92db686543'];
(async()=>{
 const b=await chromium.launch({headless:true,channel:'chromium'});
 try{
  const {page,errors}=await open(b,0,screenshot);
  const s=await camera(page,{backend:'cpu',scene:'procedural-board',res:'1080x720',spp:4},true);
  const result=await page.evaluate(async expected=>{
    const digest=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),n=>n.toString(16).padStart(2,'0')).join('');
    let seed=815;const rand=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    function shuffle(a){a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
    const W=1080,H=720,rgb=new Float32Array(W*H*3),found={};
    for(let run=0;run<96 && !expected.every(x=>found[x]);run++){
      const order=arrivals.map((a,i)=>run===0?a:run===1?a.slice().sort((x,y)=>x-y):shuffle(a));
      rgb.fill(0);
      for(const [pi,ids] of order.entries())for(const id of ids){
        const acc=slices[pi][id];for(let k=0;k<rgb.length;k++)rgb[k]+=acc[k];
      }
      const rgba=SHOT_ISP.tonemapToRGBA(rgb,W,H,{...settings,fixedScale:null},new Uint8ClampedArray(W*H*4)).rgba;
      const key=await digest(rgba);
      if(!found[key])found[key]={run,order,linear:await digest(rgb),rgba:rgba.slice(),rgb:rgb.slice()};
    }
    const [a,b]=expected.map(k=>found[k]);const changed=[];let max=0;
    if(a&&b){for(let k=0;k<a.rgba.length;k++)if(a.rgba[k]!==b.rgba[k])changed.push([k,a.rgba[k],b.rgba[k]]);
      for(let k=0;k<a.rgb.length;k++)max=Math.max(max,Math.abs(a.rgb[k]-b.rgb[k]));}
    for(const f of Object.values(found)){delete f.rgba;delete f.rgb}
    return {found,changed,max};
  },expected);
  assert.deepEqual(errors,[]);console.log(Object.keys(result.found),result.changed,result.max);
  assert.equal(result.found[s.image].linear,s.linear);assert(expected.every(k=>result.found[k]));
  log('replay.jsonl',{rev:refs[0],s,expected,...result});
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
