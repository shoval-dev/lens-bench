const assert = require('node:assert/strict');
const {readFileSync:read}=require('node:fs');
const git=(...args)=>require('node:child_process').execFileSync('git',args,{maxBuffer:32<<20});
const load=s=>new Function('module',read('js/glassdb.js')+'\n'+s+'\nreturn OPT;')();
const refs = ['acf1510bf7773b54cdc80e9a75913db7cd4389d6','d7e1ad8b640e525db278731db0e5bd6298561db6','f376b1b5c3023748207446e0a0f880bf448f97c7'];
const engines = refs.map(ref=>load(git('show',`${ref}:js/optics.js`)));
const ids=['viltrox-af-35mm-f1-2-lab','sony-fe-12-24mm-f2-8-gm','canon-ef-50mm-f1-8-stm','nikon-z-50mm-f1-8-s','sony-fe-8-14mm-f4-g-fisheye-proto'];
for(const id of ids.slice(0,+(process.env.L||1)))for(const mode of ['geo','diff']){
 const l=JSON.parse(read('data/lenses/'+id+'.json'));
 const opts={lambdas:l.wl.map(([nm,w])=>({nm,w})),stopIdx:l.stop-1,primary:l.pri,apertureMode:l.apmode,epd:+l.fno,fno:+l.fno,sdAp:l.sdAp,objDist:3000,rayAiming:true,nGrid:+(process.env.GRID||48),mtfMode:mode,maxFov:27,nField:+(process.env.NF||4),freqs:[20,40,80]};
 const sys=engines.map(api=>api.buildSystem(api.parsePrescription(l.tx).surfaces,opts));
 let ref;const times=engines.map(()=>[]);
 for(let j=-3;j<+(process.env.IT||6);j++)for(let k=0;k<engines.length;k++){
   const i=(k+j+2*engines.length)%engines.length;const t=performance.now();const r=engines[i].mtfVsField(sys[i],opts);const dt=performance.now()-t;ref??=r;assert.deepEqual(r,ref);if(j>=0)times[i].push(dt);
 }
 console.log(JSON.stringify({refs,id,mode,median:times.map(t=>t.toSorted((a,b)=>a-b)[t.length>>1]),times}));
}
