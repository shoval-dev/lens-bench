// Reuse the repository's original browser driver. Only override the inputs,
// measured shot sizes, and expected count (finite distance adds a depth row).
const fs=require('node:fs'), path=require('node:path'),assert=require('node:assert/strict');
const {screenshot,chromium,log}=require('./browser.cjs');
const f=path.resolve('tools/bench-spot.cjs');
let src=fs.readFileSync(f,'utf8').split('async function compare(')[0]
 .replace('{v:2,id:c.id,objd:c.objd}','{v:2,...c.input}')
 .replace("    Object.defineProperty(navigator,'hardwareConcurrency',{value:cores});",'')
 .replace('window.result.seq=m.runSeq;','window.result.seq=m.runSeq; window.result.threads=m.threads;')
 .replace('c.nf*(c.objd?3:2)','c.nf*(c.input.objd?3:2)')
 .replace('if(c.id===sample.id && c.R===100000 && c.nf===6) assert.equal(r.rays,6005832);','assert.equal(r.dd.focus,c.input.objd);');
const {open,run}=new Function('require','__dirname',src+'\nreturn {open,run}')(require,path.dirname(f));
const main={input:screenshot,id:screenshot.id,R:100000,nf:6,wl:'all',px:400};
const matrix=[main,{...main,input:{...screenshot,cfg:4,objd:205,fno:1.359087693189},R:20000,nf:4,px:320},
 {...main,input:{...screenshot,defoc:0.005,fno:2.8},R:50000,nf:8,px:500},
 {...main,input:{id:'sony-fe-12-24mm-f2-8-gm',cfg:9,objd:380},id:'sony-fe-12-24mm-f2-8-gm',R:20000,nf:4,px:320},
 {...main,input:{...screenshot,aim:false,fno:4},R:20000,nf:4,wl:'pri',px:320}];
(async()=>{
 const b=await chromium.launch({headless:true,channel:'chromium'});
 try{
  for (const [j,c] of matrix.entries()){
   let ref;
   for(let round=0;round<(j===0?4:1);round++)for(const variant of round%2?['simd','base']:['base','simd']){
    const {page,errors}=await open(b,c,variant);
    try{
     const inputs=await page.evaluate(()=>Object.fromEntries(['ex','cfg','objd','fno','mtfmode','ngrid','nfield','freqs','aim','defoc'].map(k=>[k,k==='aim'?document.getElementById(k).checked:document.getElementById(k).value])));
     assert.equal(inputs.ex,c.input.id); assert.equal(+inputs.cfg,c.input.cfg); assert.equal(+inputs.objd,c.input.objd);
     for(let click=0;click<2;click++){
      const {ms,first,engine,threads,rays,dd,stats,rgba}=await run(page,c);
      const data={rays,dd,stats,rgba};ref??=data;
      assert.deepEqual(data,ref);assert.equal(engine.includes('SIMD'),variant==='simd');
      log('spot.jsonl',{j,c,inputs,round,variant,click,ms,first,engine,threads,...data});
      console.log(j,round,variant,click,ms,rays,rgba.length);
     }
     assert.deepEqual(errors,[]);
    }finally{await page.close()}
   }
  }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
