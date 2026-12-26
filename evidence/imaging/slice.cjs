const {readFileSync:read}=require('node:fs'),{execFileSync:git}=require('node:child_process'),assert=require('node:assert/strict');
const base=f=>git('git',['show','acf1510:'+f],{encoding:'utf8',maxBuffer:1<<24});
const opt=new Function('module',base('js/glassdb.js')+'\n'+base('js/optics.js')+'\nreturn OPT;')();
const shot=require(process.cwd()+'/js/shot-optics.js');
const n=+(process.env.N||8192), scene={ptRgb:new Float32Array(n*3).fill(.7),ptXyz:new Float32Array(n*3),ptJitter:new Float32Array(n).fill(.2)};
const models=['viltrox-af-35mm-f1-2-lab','canon-ef-50mm-f1-8-stm','sony-fe-12-24mm-f2-8-gm','nikon-z-50mm-f1-8-s','sony-fe-8-14mm-f4-g-fisheye-proto'];
const filename='js/shot-cpu-worker.js';const engines=[base(filename),read(filename,'utf8'),...process.argv.slice(2).map(f=>read(f,'utf8'))].map(s=>new Function('module',s+'\nreturn SHOT_CPU_WORKER_MAIN()')());
function med(a){return a.slice().sort((a,b)=>a-b)[a.length>>1]}
for(const [l,id] of models.slice(0,+(process.env.L||3)).entries()){
 const a=JSON.parse(read('data/lenses/'+id+'.json'));const o={lambdas:a.wl.map(([nm,w])=>({nm,w})),primary:a.pri,stopIdx:a.stop-1,apertureMode:a.apmode,fno:+a.fno,epd:+a.fno,objDist:Infinity,rayAiming:a.aim,sdAp:a.sdAp};
 const sys=opt.buildSystem(opt.parsePrescription(a.tx).surfaces,o);const lens=shot.packLens(opt,sys,o,{focusMm:2000,nBlades:l%2?7:0});
 for(let i=0;i<n;i++)scene.ptXyz.set([((i*17%207)-103)*300/sys.efl,((i*13%157)-78)*300/sys.efl,-2000],i*3);
 for(const pol of process.env.POL?[false,true]:[false]){
  const msg={lens,scene,outW:384,outH:256,usePol:pol,seed:53,splatMode:1,sliceTasks:[{layIdx:0,ptStart:0,ptCount:n,subStart:0,subCount:4,lscale:1,totalNSub:4}]};
  let ref;const times=engines.map(()=>[]);
  for(let j=-2;j<+(process.env.IT||7);j++)for(let k=0;k<engines.length;k++){
    const i=(k+j+engines.length)%engines.length,t=performance.now(),r=engines[i].traceSlice(msg),dt=performance.now()-t;
    ref??=r;assert.equal(r.emitted,ref.emitted);assert.equal(r.hits,ref.hits);assert(r.hits>0);assert(Buffer.from(r.accum.buffer).equals(Buffer.from(ref.accum.buffer)),'pixels: '+id);if(j>=0)times[i].push(dt);
  }
  console.log(JSON.stringify({id,pol,rays:ref.emitted,hits:ref.hits,median:times.map(med),times}));
 }
}
