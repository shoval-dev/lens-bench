// Node 20+. Compare to the published JS, not to the candidate's own fallback.
// --full: screenshot density; --all: one prescription per catalog file.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.join(__dirname, '..');
const rev = process.env.SPOT_BASE || 'acf1510bf7773b54cdc80e9a75913db7cd4389d6';
const read = f => fs.readFileSync(path.join(root, f));
const original = f => execFileSync('git', ['show', `${rev}:${f}`], {cwd:root, maxBuffer:16<<20});
const bytes = read('js/spot-simd.wasm');
const endian = require('node:os').endianness();
const supported = endian === 'LE' && typeof WebAssembly !== 'undefined' && WebAssembly.validate(bytes);
const full = process.argv.includes('--full');
const raw = process.argv.includes('--raw');
// Optional diagnostic: observe the original doubles *before* Float32 storage,
// including the order and validity of each ray in a batch. No changes on disk.
function load(get) {
  const batches = [];
  let src = get('js/optics.js').toString();
  if (raw) {
    const loop = 'if (!O.OK[k] || (ap && O.APM[k] > 1.0000001)) continue;';
    assert.equal(src.split(loop).length, 2);
    src = src.replace(loop, `if (!k) capture(O, nc, ap); ${loop}`);
  }
  function capture(out,n,ap) {
    const hits = new Float64Array(3*n);
    for(let k=0;k<n;k++) if(out.OK[k] && !(ap && out.APM[k]>1.0000001)) {
      hits[3*k]=1; hits[3*k+1]=out.X[k]; hits[3*k+2]=out.Y[k];
    }
    batches.push(Buffer.from(hits.buffer));
  }
  const opt = new Function('capture','module', get('js/glassdb.js')+'\n'+src+'\nreturn OPT;')(capture);
  return {opt,batches};
}
const old = load(original), next = load(read);
const total = {grids:0,simd:0,rays:0,valid:0,panels:0};
const sample = 'viltrox-af-35mm-f1-2-lab';
function prepare(api, lens, fields, R, edits, screenshot) {
  const o = {lambdas:lens.wl.map(([nm,w])=>({nm:+nm,w:+w})), primary:lens.pri,
    stopIdx:lens.stop-1, apertureMode:lens.apmode, fno:+lens.fno, epd:+lens.fno,
    objDist:lens.objd || Infinity, rayAiming:lens.aim, sdAp:lens.sdAp, ...edits};
  const sys = api.buildSystem(api.parsePrescription(lens.tx).surfaces,o);
  let dd, depths = [o.objDist];
  if (screenshot) {
    const {f,vuy,vly,vux,vlx}=lens.vigAuto[0];
    const angle = frac => api.angleForHeight(sys,lens.fov*frac,o.lambdas[o.primary].nm/1000);
    sys.vig={th:f.map(angle),vuy,vly,vux,vlx,auto:1};
    fields=Array.from({length:6},(_,i)=>angle(i/5));
    dd=api.defocusDepths(sys,o,600); depths=[dd.focus,dd.front];
  }
  const ctx=api.spotPrepare(sys,{...o,spotFields:fields || [0,Math.min(35,Math.atan(12/Math.abs(sys.efl))*180/Math.PI)],
    spotDepths:depths.map((D,i)=>({D,role:i?'front':'focus'})),spotLambdas:screenshot?null:[o.primary],spotRays:R});
  return {ctx,dd};
}
function compare(id, fields, R, edits={}, screenshot=false, accel={bytes}) {
  const lens=JSON.parse(read(`data/lenses/${id}.json`));
  const a=prepare(old.opt,lens,fields,R,edits,screenshot), b=prepare(next.opt,lens,fields,R,edits,screenshot);
  assert.deepEqual(b.dd,a.dd);
  const ref=a.ctx, ctx=b.ctx;
  for (const [di,d] of ref.depths.entries()) for (let fi=0;fi<d.fields.length;fi++) {
    for (let li=0;li<ref.lam.length;li++) {
      const msg=`${id} ${di}/${fi}/${li}`;
      accel.used=false;
      const h=old.opt.spotTrace(ref,di,fi,li), g=next.opt.spotTrace(ctx,di,fi,li,accel);
      assert.equal(g.n,h.n,msg); assert.equal(g.nIn,h.nIn,msg);
      for (const axis of ['xs','ys']) {
        const buf=v=>Buffer.from(v.buffer,v.byteOffset,v.byteLength);
        assert(g[axis] instanceof Float32Array && buf(g[axis]).equals(buf(h[axis])),msg+' '+axis);
      }
      if (raw) {
        assert.equal(next.batches.length,old.batches.length,msg);
        next.batches.forEach((buf,i)=>assert(buf.equals(old.batches[i]),msg+' raw batch '+i));
        next.batches.length=old.batches.length=0;
      }
      total.grids++; total.simd+=+accel.used; total.valid+=g.n;
    }
    const stats=next.opt.spotStats(ctx,di,fi);
    assert.deepEqual(stats,old.opt.spotStats(ref,di,fi),id);
    if (screenshot) assert(Object.values(stats).every(Number.isFinite),id);
    total.panels++;
  }
  assert.equal(ctx.nRays,ref.nRays,id); total.rays+=ctx.nRays;
  return accel.used;
}
console.log({rev,arch:process.arch,node:process.version,endian,supported,raw});
if (process.argv.includes('--require-simd')) assert(supported,'Wasm SIMD unavailable');
if (process.argv.includes('--require-fallback')) assert(!supported,'Unexpected SIMD support');
assert.equal(compare(sample,null,full?100000:513,{},true),supported);
if (full) assert.equal(total.rays,6005832);
assert.equal(total.simd,supported?60:0);
console.log('Viltrox',total);
compare('canon-ef-50mm-f1-8-stm',[0,13.5],4523,{sdAp:null,rayAiming:false,objDist:750});
assert.equal(compare(sample,[81],311),false);
const memory={buffer:new ArrayBuffer(16),grow(){throw new RangeError()}};
const trap={memory:{buffer:new ArrayBuffer(262144)},trace(){throw new Error('trap')}};
const mock = w=>({bytes,wasm:{...w,__heap_base:{value:16}}});
for(const fault of [{bytes:null},{bytes:Buffer.alloc(5)},mock({memory}),mock(trap)]) {
  assert.equal(compare(sample,[0],127,{},false,fault),false);
}
if (process.argv.includes('--all')) {
  const before={...total};
  const files=fs.readdirSync(path.join(root,'data/lenses')).filter(f=>f.endsWith('.json'));
  for (const file of files) compare(file.slice(0,-5),null,311);
  console.log(`Catalog: ${files.length} prescriptions`,Object.fromEntries(Object.keys(total).map(k=>[k,total[k]-before[k]])));
}
console.log('Total',total);
