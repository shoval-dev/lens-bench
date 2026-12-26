// Run with Node from the lens-bench repository. No production file is modified.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const git=(...a)=>require('node:child_process').execFileSync('git',a,{maxBuffer:32<<20});
const base='acf1510bf7773b54cdc80e9a75913db7cd4389d6',rev='d7e1ad8b640e525db278731db0e5bd6298561db6';
const read=(r,name)=>git('show',r+':'+name);
const target=Number(process.env.SPOT_DENSITY || 1024);
const workers=4;
function load(r){
 let src=read(r,'js/optics.js').toString();
 const pattern='if (!O.OK[k] || (ap && O.APM[k] > 1.0000001)) continue;';
 assert.equal(src.split(pattern).length,2);
 const raw=[];
 const capture=(o,n,ap)=>{
  const coords=new Float64Array(3*n);
  for(let k=0;k<n;k++)if(o.OK[k] && !(ap && o.APM[k]>1.0000001)) {coords[3*k]=1;coords[3*k+1]=o.X[k];coords[3*k+2]=o.Y[k]}
  raw.push(Buffer.from(coords.buffer));
 };
 const api=new Function('capture','module',read(r,'js/glassdb.js')+'\n'+src.replace(pattern,'if(!k) capture(O,nc,ap); '+pattern)+'\nreturn OPT;')(capture);
 // Reuse the site's row parser, configuration overlays and vignetting rules.
 const app=read(r,'js/app.js').toString();
 const excerpt=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i);assert(i>=0&&j>i);return app.slice(i,j)};
 const rows=new Function(excerpt('function blankRow()', 'function isAsph(')+excerpt('function cfgRows(L, ci)','function same(a, b)')+'return (L,i)=>rowsToText(cfgRows(L,i))')();
 const setup=new Function('OPT','p','opt','st','state',excerpt('var sys = OPT.buildSystem(p.surfaces, opt);','// 渐晕表的归一化瞳坐标')+'}\nreturn sys;');
 function prepare(L,i){
  const c=L.cfgs?.[i],obj=c?c.obj:L.objd;
  const fno=+(c?.fno??L.fno),fov=+(c?.fov??L.fov), st={fov,fmode:L.fmode,aim:L.aim};
  const p=api.parsePrescription(rows(L,i));assert(p.surfaces.length>=2);
  const o={lambdas:L.wl.map(([nm,w])=>({nm:+nm,w:+w})),primary:L.pri,stopIdx:Math.min(L.stop-1,p.surfaces.length-1),apertureMode:c?.apmode||L.apmode,fno,epd:fno,rayAiming:!!L.aim,defocus:0,maxFov:fov,objDist:obj??Infinity,sdAp:L.sdAp,sdDraw:L.sdDraw};
  const sys=setup(api,p,o,st,{cfg:i,cfgs:L.cfgs,vigAuto:L.vigAuto,vigCoord:L.vigCoord,vigH:c?.vigH||L.vigH});
  const fields=[0,.5,1].map(t=>L.fmode==='height'?api.angleForHeight(sys,fov*t,o.lambdas[o.primary].nm/1000):fov*t);
  assert(fields.every(Number.isFinite));
  const ctx=api.spotPrepare(sys,{...o,spotFields:fields,spotDepths:[{role:'focus',D:o.objDist}],spotRays:target});
  return {ctx,fields,obj:o.objDist};
 }
 return {api,raw,prepare};
}
const buffer=v=>Buffer.from(v.buffer,v.byteOffset,v.byteLength);
if(!isMainThread){
 const old=load(base),next=load(rev),bytes=read(rev,'js/spot-simd.wasm');
 for(const name of workerData){
  const text=fs.readFileSync('data/lenses/'+name,'utf8'),L=JSON.parse(text);
  for(let ci=0;ci<(L.cfgs?.length||1);ci++){
   const item={id:name,ci,grids:0,simd:0,rays:0,valid:0,empty:0,noBatch:0,nonfinite:0};
   try{
    const a=old.prepare(JSON.parse(text),ci),b=next.prepare(JSON.parse(text),ci);assert.deepEqual(a.fields,b.fields);
    const x=a.ctx,y=b.ctx,accel={bytes};assert.equal(x.lam.length,5);assert.equal(y.lam.length,5);
    item.edge=a.fields[2];item.obj=a.obj;item.ap=x.vigMode;
    for(let fi=0;fi<3;fi++){
     for(let li=0;li<x.lam.length;li++){
      item.at=[fi,li];accel.used=false;
      const h=old.api.spotTrace(x,0,fi,li),g=next.api.spotTrace(y,0,fi,li,accel);
      item.grids++;item.simd+=+accel.used;item.valid+=g.n;item.empty+=+(g.n===0);
      assert.equal(h.n,g.n);assert.equal(h.nIn,g.nIn);assert.equal(next.raw.length,old.raw.length);
      if(!old.raw.length){assert.equal(h.n,0);assert.equal(g.n,0);item.noBatch++}
      if(!g.n)(item.emptyAt??=[]).push([fi,li]);
      for(let j=0;j<old.raw.length;j++) assert(old.raw[j].equals(next.raw[j]),'Double precision / mask mismatch');
      old.raw.length=next.raw.length=0;
      for(const k of ['xs','ys'])assert(buffer(h[k]).equals(buffer(g[k])),'Float32 mismatch');
     }
     const stats=old.api.spotStats(x,0,fi);assert.deepEqual(next.api.spotStats(y,0,fi),stats);
     item.nonfinite+=+!Object.values(stats).every(Number.isFinite);
    }
    delete item.at;assert.equal(x.nRays,y.nRays);item.rays=x.nRays;
   }catch(e){item.error=e.message.slice(0,200);old.raw.length=next.raw.length=0}
   parentPort.postMessage(item);
  }
 }
}else{
 assert.equal(git('diff','--name-only',base,'HEAD','--','data/lenses').length,0);
 assert.equal(git('status','--porcelain','--','data/lenses').length,0);
 const all=fs.readdirSync('data/lenses').filter(n=>n.endsWith('.json')).sort();
 const files=process.env.LIMIT?all.slice(0,+process.env.LIMIT):all;
 const results=[];
 Promise.all(Array.from({length:workers},(_,i)=>new Promise((resolve,reject)=>{
  const w=new Worker(__filename,{workerData:files.filter((_,j)=>j%workers===i)});
  w.on('message',m=>{results.push(m); if(m.error&&results.filter(e=>e.error).length<6)console.log('FAIL',m); if(results.length%1000===0)console.log(results.length,'configs');});
  w.on('error',reject); w.on('exit',n=>n?reject(Error('worker '+n)):resolve());
 }))).then(()=>{
  const cols=['grids','simd','rays','valid','empty','noBatch','nonfinite'];
  const totals=Object.fromEntries(cols.map(k=>[k,results.reduce((s,x)=>s+x[k],0)]));
  const summary={base,rev,node:process.version,arch:process.arch,target,files:files.length,configs:results.length,errors:results.filter(m=>m.error).length,finite:results.filter(m=>Number.isFinite(m.obj)).length,aperture:results.filter(m=>m.ap==='aperture').length,...totals};
  const dest=path.join(__dirname,process.env.LIMIT?'pilot':'catalog');console.log(summary);
  fs.writeFileSync(dest+'.json',JSON.stringify(summary,null,2));fs.writeFileSync(dest+'.jsonl',results.sort((a,b)=>a.id.localeCompare(b.id)||a.ci-b.ci).map(v=>JSON.stringify(v)).join('\n')+'\n');
  assert.equal(summary.errors,0);assert.equal(summary.grids,summary.configs*15);assert(summary.simd>0);
 }).catch(e=>{console.error(e);process.exitCode=1});
}
