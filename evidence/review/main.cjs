const {open,chromium,screenshot,refs,log}=require('./browser.cjs');
const assert=require('node:assert/strict');
const root=screenshot.id;
const cases=[screenshot,{...screenshot,mtfmode:'diff'},
 ...[0,1,2,3,4].map((cfg,i)=>({id:root,cfg,mtfmode:i%2?'geo':'diff',ngrid:i===4?48:32,nfield:9})),
 {...screenshot,ngrid:48,nfield:31,mtfmode:'diff',defoc:.005,fno:2.8,colorby:'wvl',nviz:7,nfviz:5},
 {...screenshot,mtfmode:'geo',aim:false,nfield:11,defoc:-.01,fno:4},
 ...[0,1,4,8,9].map((cfg,i)=>({id:'sony-fe-12-24mm-f2-8-gm',cfg,mtfmode:i%2?'geo':'diff',ngrid:32,nfield:6})),
 {id:'canon-ef-50mm-f1-8-stm',cfg:3,mtfmode:'geo',nfield:15},
 {id:'nikon-z-50mm-f1-8-s',cfg:2,mtfmode:'diff',nfield:11},
 {id:'sony-fe-8-14mm-f4-g-fisheye-proto',cfg:0,mtfmode:'geo',nfield:6},
 {id:'sony-fe-8-14mm-f4-g-fisheye-proto',cfg:4,mtfmode:'diff',nfield:6}];
async function read(page,c){
 const result=await page.evaluate(async()=>{
  const e=id=>document.getElementById(id),x=window.__main;
  function canon(v){
   if(typeof v==='number' && (!Number.isFinite(v)||Object.is(v,-0)))return {'number':Object.is(v,-0)?'-0':String(v)};
   if(Array.isArray(v))return v.map(canon);
   if(ArrayBuffer.isView(v))return Array.from(v,canon);
   if(v && typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canon(v[k])]));
   return v;
  }
  async function digest(v){const text=JSON.stringify(canon(v));const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return Array.from(new Uint8Array(h),b=>b.toString(16).padStart(2,'0')).join('')}
  const hashes={};
  for (const k of ['mtf','lay','aber','ri','fan'])hashes[k]=await digest(x[k]);
  for (const id of ['layout','mtf','aber','ri','fan','mtfTable']){
   if(id==='ri' && !x.ri.full)continue; const t=e(id).innerHTML;if(!t)throw Error('No rendered output: '+id);hashes[id+'DOM']=await digest(t);
  }
  const input={id:e('ex').value,cfg:+e('cfg').value};
  for(const k of ['apmode','fno','fmode','fov','defoc','objd','freqs','mtfmode','aim','colorby','ngrid','nfield','nfviz','nviz'])input[k]=x.st[k]===Infinity?null:x.st[k];
  return {input,hashes,mtf:canon(x.mtf),riFields:x.ri.rows.length,fanFields:x.fan.rows.length,summary:{efl:x.sys.efl,bfl:x.sys.bfl,epd:x.sys.epd},threads:e('perfBadge').title,rows:e('mtfTable').tBodies[0].rows.length,dt:x.dt};
 });
 for(const [k,v] of Object.entries(c))assert.deepEqual(result.input[k],v,'Wrong '+k);
 assert.equal(result.rows,result.input.nfield);assert.equal(result.mtf.mode,c.mtfmode);assert.equal(result.mtf.rows.length,result.rows);assert(result.mtf.rays>0);
 assert(result.mtf.rows.every(q=>[...q.S,...q.T,q.rms,q.thru].every(Number.isFinite)));return result;
}
async function sample(browser,i,c,repeat){
 const {page,errors,requests}=await open(browser,i,c);
 try{
  const initial=await read(page,c);
  await page.waitForFunction(()=>__mtfw.st==='ready');
  const start=await page.evaluate(()=>{const n=window.__mainCount;window.__again();return n});
  await page.waitForFunction(n=>window.__mainCount>n,start);
  const first=await read(page,c),times=[first.dt];
  assert.equal(first.threads.includes('单线程'),false);assert.deepEqual(first.hashes,initial.hashes);
  for(let k=0;k<repeat;k++){
   const n=await page.evaluate(()=>{const n=window.__mainCount;window.__again();return n});
   await page.waitForFunction(n=>window.__mainCount>n,n);
   const next=await read(page,c);assert.deepEqual(next.hashes,first.hashes);times.push(next.dt);
  }
  await page.evaluate(()=>document.getElementById('riToggle').click());
  const full=await read(page,c);assert.equal(full.riFields,21);assert.deepEqual(first.mtf,full.mtf);
  assert(!requests.includes('js/spot-simd.wasm'));assert.deepEqual(errors,[]);
  return {...first,initialThreads:initial.threads,initialMs:initial.dt,times,riFull:full.hashes.ri,riFullDOM:full.hashes.riDOM};
 }finally{await page.close()}
}
(async()=>{
 const b=await chromium.launch({headless:true,channel:'chromium',args:['--enable-gpu']});
 try{
  const runs=[...Array(6).fill(0),...cases.slice(1).map((_,i)=>i+1)];
  for(const [round,j] of runs.entries()){
   const c=cases[j], pair=[];
   for(const i of round%2?[1,0]:[0,1])pair[i]=await sample(b,i,c,j===0?3:0);
   const withoutTime=({times,dt,initialThreads,initialMs,...rest})=>rest;
   log('main-verified.jsonl',{round,j,refs,c,pair});
   assert.deepEqual(withoutTime(pair[1]),withoutTime(pair[0]));
   console.log(round,j,c.id,c.cfg,c.mtfmode,pair[0].rows,pair[0].mtf.rays,'equal');
  }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
