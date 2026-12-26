const {open,camera,screenshot,chromium,log}=require('./browser.cjs');const assert=require('node:assert/strict');
(async()=>{const b=await chromium.launch({channel:'chromium',headless:true,args:['--enable-gpu']});try{
for (let round=0;round<+(process.env.ROUNDS||1);round++)for(const i of round%2?[1,0]:[0,1]){
 const {page,errors}=await open(b,i,screenshot);
 if(process.env.PROFILE)page.on('console',e=>{if(e.text()[0]==='[')console.log(e.text())});
 for(let j=0;j<+(process.env.REPEAT||2);j++){
 const s=await camera(page,{res:process.env.RES||'1080x720',spp:+(process.env.SPP||4),backend:'cpu',scene:'procedural-board'},j===0);console.log(round,i,j,s.ms,s.wall,s.image.slice(0,10),s.opts.seed);log(process.env.FILE||'pilot-camera.jsonl',{round,i,j,...s});}
 assert.deepEqual(errors,[]);await page.close();
}}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
