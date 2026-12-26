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
let rows = 0, rays = 0, hits = 0, slices = 0, checks = 0;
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
    rows += out.rows.length;
  }
  const lens = shot.packLens(versions[0].optics,systems[0],opts,{focusMm:2000,nBlades:i%2 ? 7 : 0});
  const n = quick ? 32 : 1024;
  const scene = {ptRgb:new Float32Array(n*3).fill(0.7), ptXyz:new Float32Array(n*3), ptJitter:new Float32Array(n).fill(0.2)};
  for (let j=0;j<n;j++) scene.ptXyz.set([(j*17%207-103)*300/lens.efl,(j*13%157-78)*300/lens.efl,-2000], j*3);
  for (const usePol of [false,true]) {
    const msg = {lens,scene,outW:384,outH:256,usePol,seed:53,splatMode:1,
      sliceTasks:[{layIdx:0,ptStart:0,ptCount:n,subStart:0,subCount:4,lscale:1,totalNSub:4}]};
    const [ref,out] = versions.map(({worker})=>worker.traceSlice(msg));
    assert.equal(out.emitted,ref.emitted); assert.equal(out.hits,ref.hits);
    assert(out.hits>0 && out.accum.some(v=>v>0),id);
    assert(Buffer.from(out.accum.buffer).equals(Buffer.from(ref.accum.buffer)),id);
    rays += out.emitted; hits += out.hits; slices++;
    for (let j=0;j<n;j++) {
      const x = ((37*j)%101-50)*lens.epSd/50, y = ((11*j)%103-51)*lens.epSd/51;
      const args = [lens,x,y,0,0,0,1,j%lens.nWl,usePol];
      const [r,t] = versions.map(({worker})=>worker.traceOneRay(...args));
      assert.equal(t.status,r.status);
      if (r.ok) assert.deepEqual(t,r); // position, direction and power, before Float32 storage
      checks++;
    }
  }
}
console.log({base,arch:process.arch,rows,rays,hits,slices,checks});
