// Compare complete geometric/diffraction rows and LensShot's JS worker with the
// published implementation, before display rounding or multi-worker reduction.
// Run from the repository root. --quick is useful under architecture emulation.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {readFileSync: read} = require('node:fs');
const base = process.env.SPOT_BASE || 'acf1510bf7773b54cdc80e9a75913db7cd4389d6';
const original = f => execFileSync('git', ['show', `${base}:${f}`], {maxBuffer: 16 << 20});
const quick = process.argv.includes('--quick');
const ids = ['viltrox-af-35mm-f1-2-lab', 'canon-ef-50mm-f1-8-stm', 'sony-fe-12-24mm-f2-8-gm',
  'nikon-z-50mm-f1-8-s', 'sony-fe-8-14mm-f4-g-fisheye-proto', 'canon-ef-400mm-f4-do-is-ii-usm'];
function load(get) {
  const optics = new Function('module', get('js/glassdb.js')+'\n'+get('js/optics.js')+'\nreturn OPT;')();
  const worker = new Function('module', get('js/shot-cpu-worker.js')+'\nreturn SHOT_CPU_WORKER_MAIN();')();
  return {optics,worker};
}
const versions = [load(original),load(read)];
const shot = require('../js/shot-optics.js');
let rows = 0, rays = 0, hits = 0, slices = 0, checks = 0, accepted = 0, oblique = 0;
function checkRay(lens, x, y, dx, dy, iwl, usePol) {
  const dz = Math.sqrt(1 - dx*dx - dy*dy);
  const args = [lens,x,y,0,dx,dy,dz,iwl,usePol];
  const [r,t] = versions.map(({worker})=>worker.traceOneRay(...args));
  assert.equal(t.status,r.status);
  assert.equal(t.ok,r.ok);
  checks++;
  if (!r.ok) return false; // the worker reuses output slots after a miss
  assert([t.x,t.y,t.z,t.dx,t.dy,t.dz,t.power].every(Number.isFinite));
  assert.deepEqual(t,r); // before Float32 storage
  accepted++;
  if (dx || dy) oblique++;
  return true;
}
for (const [i,id] of ids.slice(0, quick ? 1 : ids.length).entries()) {
  const a = JSON.parse(read(`data/lenses/${id}.json`));
  const opts = {lambdas:a.wl.map(([nm,w])=>({nm,w})), primary:a.pri, stopIdx:a.stop-1,
    apertureMode:a.apmode, fno:+a.fno, epd:+a.fno, sdAp:a.sdAp, objDist:i%2 ? Infinity : 3000,
    defocus:i%2 ? 0.005 : 0, rayAiming:i!==1, freqs:[20,40,80], fieldsMTF:[0,6,15]};
  if (i===4) opts.fieldsMTF.push(85);
  const systems = versions.map(({optics:o})=>o.buildSystem(o.parsePrescription(a.tx).surfaces,opts));
  for (const nGrid of quick ? [12] : [12,32,48]) for (const mtfMode of ['geo','diff']) {
    const [ref,out] = versions.map(({optics:o},j)=>o.mtfVsField(systems[j],{...opts,nGrid,mtfMode}));
    assert.deepEqual(out,ref,`${id} ${mtfMode} ${nGrid}`);
    assert(out.rays>0 && out.rows.some(r=>r.thru>0));
    for (const row of out.rows) {
      assert.equal(row.S.length,opts.freqs.length);
      assert.equal(row.T.length,opts.freqs.length);
      assert([row.thru,row.imgH,row.rms,...row.S,...row.T].every(Number.isFinite),id);
    }
    rows += out.rows.length;
  }
  const lens = shot.packLens(versions[0].optics,systems[0],opts,{focusMm:2000,nBlades:i%2 ? 7 : 0});
  if (i===0) {
    // Rebind the same lens with an obstruction on an otherwise fast sphere.
    const k = lens.isRefr.findIndex((v,s)=>v && !lens.surfType[s] && lens.curv[s] && s!==lens.istop && !lens.doeCount[s]);
    assert(k>=0);
    const blocked = {...lens,minSd2:lens.minSd2.slice()};
    blocked.minSd2[k] = 1;
    for (const pack of [lens,blocked,lens]) assert.equal(checkRay(pack,0,0,0,0,0,false),pack===lens);
  }
  const n = quick ? 32 : 1024;
  const scene = {ptRgb:new Float32Array(n*3).fill(0.7), ptXyz:new Float32Array(n*3), ptJitter:new Float32Array(n).fill(0.2)};
  for (let j=0;j<n;j++) scene.ptXyz.set([(j*17%207-103)*300/lens.efl,(j*13%157-78)*300/lens.efl,-2000], j*3);
  for (const usePol of [false,true]) {
    const msg = {lens,scene,outW:384,outH:256,usePol,seed:53,splatMode:1,
      sliceTasks:[{layIdx:0,ptStart:0,ptCount:n,subStart:0,subCount:4,lscale:1,totalNSub:4}]};
    const [ref,out] = versions.map(({worker})=>worker.traceSlice(msg));
    assert.equal(out.emitted,ref.emitted); assert.equal(out.hits,ref.hits);
    assert(out.hits>0 && out.accum.some(v=>v>0),id);
    assert(out.accum.every(Number.isFinite),id);
    assert(Buffer.from(out.accum.buffer,out.accum.byteOffset,out.accum.byteLength)
      .equals(Buffer.from(ref.accum.buffer,ref.accum.byteOffset,ref.accum.byteLength)),id);
    rays += out.emitted; hits += out.hits; slices++;
    for (let j=0;j<n;j++) {
      const x = ((37*j)%101-50)*lens.epSd/50, y = ((11*j)%103-51)*lens.epSd/51;
      checkRay(lens,x,y,0,0,j%lens.nWl,usePol);
      checkRay(lens,x,y,(j%17-8)/50,(j%19-9)/50,j%lens.nWl,usePol);
    }
  }
}
assert(oblique>0 && accepted<checks);
console.log({base,arch:process.arch,rows,rays,hits,slices,checks,accepted,oblique});
