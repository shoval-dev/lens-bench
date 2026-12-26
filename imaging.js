'use strict';
const $ = id => document.getElementById(id);
const config = {v:2,id:'viltrox-af-35mm-f1-2-lab',cfg:0,apmode:'fnoinf',fno:1.26,fmode:'height',fov:21.6,
  defoc:0,objd:3000,freqs:[20,40,80],aim:true,colorby:'field',ngrid:48,nfield:31,nfviz:3,nviz:3};
let job, report;

async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('');
}
function stop(message) {
  if (job) { job.error = message; job.frame?.remove(); }
}
document.addEventListener('visibilitychange', ()=>{ if (document.hidden) stop('已离开前台，请重新测试。'); });
function checkConfig(w, x, color) {
  const {st,mtf} = x;
  const controls = ['apmode','fno','fmode','fov','defoc','objd','aim','ngrid','nfield','nfviz','nviz'];
  if (w.document.getElementById('ex').value!==config.id || +w.document.getElementById('cfg').value!==config.cfg ||
      controls.some(k=>st[k]!==config[k]) || st.colorby!==color || JSON.stringify(st.freqs)!==JSON.stringify(config.freqs) ||
      mtf.mode!==report.inputs.mtfmode || mtf.rows.length!==config.nfield || !(mtf.rays>0)) {
    throw Error('镜头、视场或采样设置不匹配，本次不计分。');
  }
  for (const row of mtf.rows) {
    if (row.T.length!==config.freqs.length || row.S.length!==config.freqs.length ||
        ![row.imgH,row.thru,row.rms,...row.T,...row.S].every(Number.isFinite)) throw Error('MTF 数据不完整或含非有限值。');
  }
}
async function measureMTF(w, el, until, i) {
  async function calc() {
    const before = w.sampleMTF;
    w.rerunMTF();
    await until(()=>w.sampleMTF!==before);
    return w.sampleMTF.result;
  }
  await calc();
  const full = await calc();
  checkConfig(w, full, 'field');
  if (el('perfBadge').title.includes('复用')) throw Error('完整重算未实际执行。');
  el('colorby').value = 'wvl';
  const view = await calc();
  checkConfig(w, view, 'wvl');
  const data = x=>[x.mtf,x.lay,x.aber,x.fan,x.ri];
  const text = JSON.stringify([data(full),data(view)], (_,v)=>typeof v==='number' ?
    (Object.is(v,-0)?'-0':Number.isFinite(v)?v:String(v)) : v);
  const sample = [0,15,30].map(k=>[view.mtf.rows[k].T[1],view.mtf.rows[k].S[1]]);
  $('sample'+i).textContent = sample.map(([t,s],k)=>`${['中心','中场','边缘'][k]}　${t.toFixed(6)} / ${s.toFixed(6)}`).join('\n');
  return {full:full.dt,view:view.dt,reused:el('perfBadge').title.includes('复用'),rays:view.mtf.rays,
    results:await digest(new TextEncoder().encode(text))};
}
async function measureShot(w, el, until, i, pair) {
  const {backend,width,height,spp,seed,focus,scene} = report.shot;
  if (backend==='gpu' && !w.navigator.gpu) throw Error('此环境不支持 WebGPU，请改选 CPU。');
  w.SHOT_SCENES_INDEX = {scenes:[]};
  el('shotRes').value = `${width}x${height}`;
  el('shotSpp').value = spp;
  el('shotBtn').click();
  if (el('shotBackend').value!==backend) {
    el('shotBackend').value = backend;
    el('shotBackend').dispatchEvent(new w.Event('change',{bubbles:true}));
  }
  const finished = ()=>w.sampleShot || el('shotProgTxt').textContent.includes('出错') || el('shotBackend').value!==backend;
  await until(finished);
  if (seed===2 && w.sampleShot?.type===backend) {
    w.sampleShot = null;
    el('shotRunBtn').click(); // UI increments the seed on reshoot; time only the reshoot.
    await until(finished);
  }
  const shot = w.sampleShot;
  if (!shot || shot.type!==backend) throw Error('后端不可用或已自动回退，本次不计分。');
  const {finalState:s,opts,ms} = shot, cv = el('shotCanvas');
  if (!s.done || s.cancelled || !(s.emitted>=s.hits && s.hits>0) || s.sppDone!==spp || opts.seed!==seed ||
      s.outW!==width || s.outH!==height || cv.width!==width || cv.height!==height ||
      shot.focus!==focus || shot.scene!==scene || shot.fno!==config.fno || shot.blades!==0 || opts.usePol ||
      s.linearRgb?.length!==width*height*3) throw Error('实拍参数或输出尺寸不匹配，本次不计分。');
  // Inspect the full linear image outside the timer. Only CPU tests retain one small reference frame.
  const rgb = s.linearRgb;
  let maxAbs = 0, changed = 0, bright = false;
  for (let k=0;k<rgb.length;k++) {
    if (!Number.isFinite(rgb[k])) throw Error('实拍 RGB 含非有限值。');
    if (rgb[k]>0) bright = true;
    if (pair.reference && rgb[k]!==pair.reference[k]) {
      changed++;
      maxAbs = Math.max(maxAbs, Math.abs(rgb[k]-pair.reference[k]));
    }
  }
  if (!bright) throw Error('实拍得到空图像。');
  const rgba = cv.getContext('2d').getImageData(0,0,width,height).data;
  if (backend==='cpu') {
    if (pair.reference) {
      let rgbaMax = 0, rgbaChanged = 0;
      for (let k=0;k<rgba.length;k++) if (rgba[k]!==pair.image[k]) {
        rgbaChanged++;
        rgbaMax = Math.max(rgbaMax, Math.abs(rgba[k]-pair.image[k]));
      }
      report.cpuDeltas.push({maxAbs,changed,channels:rgb.length,rgbaMax,rgbaChanged,rgbaChannels:rgba.length});
      pair.reference = pair.image = null;
    } else {
      pair.reference = new Float32Array(rgb);
      pair.image = new Uint8ClampedArray(rgba);
    }
  }
  const thumb = $('thumb'+i);
  thumb.getContext('2d').drawImage(cv,0,0,thumb.width,thumb.height);
  $('sample'+i).textContent = `命中 ${s.hits.toLocaleString()} / ${s.emitted.toLocaleString()}`;
  const linear = await digest(rgb);
  const image = await digest(rgba);
  return {ms,backendMs:s.elapsedMs,seed:opts.seed,emitted:s.emitted,hits:s.hits,linear,image};
}
async function measure(run, i, pair) {
  const frame = run.frame = document.createElement('iframe');
  frame.title = '计算对照'; frame.tabIndex = -1; frame.setAttribute('aria-hidden','true');
  const limit = performance.now()+180000;
  async function until(ready) {
    while (!run.error && !ready()) {
      if (performance.now()>limit) throw Error('超时：请检查设备支持或尝试较小负载。');
      await new Promise(r=>setTimeout(r,30));
    }
    if (run.error) throw Error(run.error);
  }
  try {
    frame.src = `runs/imaging-${imagingRefs[i].slice(0,7)}.html?v=${imagingRefs[1].slice(0,7)}#`+btoa(JSON.stringify(report.inputs));
    frame.onload = ()=>{
      if (!frame.contentDocument?.getElementById('ex')) run.error = '测试副本载入失败，请刷新页面或检查网络。';
    };
    document.body.append(frame);
    const w = frame.contentWindow, el = id=>w.document.getElementById(id);
    await until(()=>w.sampleMTF && el('ex').value===config.id && ['ready','off'].includes(w.poolMTF.st));
    checkConfig(w, w.sampleMTF.result, 'field');
    return report.shot ? await measureShot(w,el,until,i,pair) : await measureMTF(w,el,until,i);
  } finally { frame.onload = null; frame.remove(); run.frame = null; }
}
function median(v) {
  const s = v.slice().sort((a,b)=>a-b);
  return (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2;
}
function summary() {
  const pairs = report.pairs;
  const diff = pairs.flatMap(([a,b])=>Object.keys(a).filter(k=>!['ms','view','full','backendMs','reused'].includes(k) && a[k]!==b[k]));
  report.differences = [...new Set(diff)];
  const cpuNoise = report.shot?.backend==='cpu' && diff.length && diff.every(x=>x==='linear');
  $('status').textContent = cpuNoise ? '最终图像一致，CPU 原始 RGB 摘要不同' : diff.length ? '存在差异：'+report.differences.map(k=>({image:'最终 RGBA',linear:'线性 RGB',results:'MTF 或配套结果'}[k]||k)).join('、') : '本次对照结果一致';
  $('status').className = diff.length?'warn':'ok';
  const lines = [];
  for (const [key,name] of [['full','完整重算'],['view','仅改着色'],['ms','实拍成图'],['backendMs','实拍后端']]) {
    if (!(key in pairs[0][0])) continue;
    const [a,b] = [0,1].map(i=>median(pairs.map(p=>p[i][key])));
    lines.push(`${name}　${a.toFixed(1)} → ${b.toFixed(1)} ms`+(!diff.length&&b>0?`　${(a/b).toFixed(2)}×`:''));
  }
  if (report.cpuDeltas.length) {
    const worst = Math.max(...report.cpuDeltas.map(d=>d.maxAbs));
    lines.push(`线性 RGB 最大绝对差 ${worst.toExponential(3)}（全图，所有轮次）`);
    const maxByte = Math.max(...report.cpuDeltas.map(d=>d.rgbaMax));
    const changed = Math.max(...report.cpuDeltas.map(d=>d.rgbaChanged));
    lines.push(`最终 RGBA 最大差 ${maxByte} / 255，单轮最多 ${changed} 个通道值不同`);
  }
  if (!report.shot) lines.push(`优化版复用 MTF：${pairs.filter(p=>p[1].reused).length}/${pairs.length} 轮`);
  $('log').textContent = lines.join('\n');
  $('examples').hidden = false;
}
function reset() {
  $('status').className = ''; $('status').textContent = '等待开始'; $('save').disabled = true;
  $('examples').hidden = true; $('log').textContent = ''; report = null;
}
$('kind').onchange = $('rounds').onchange = reset;
$('start').onclick = async()=>{
  if (job) { stop('测试已停止。'); return; }
  reset();
  const run = job = {}, kind = $('kind').value, mtf = kind==='geo'||kind==='diff', large = kind==='4k';
  $('start').textContent = '停止'; $('start').className = 'stop';
  $('rounds').disabled = $('kind').disabled = true;
  try {
    if (!window.crypto?.subtle) throw Error('请通过 HTTPS 或 localhost 打开。');
    if (typeof imagingRefs==='undefined' || imagingRefs[1].slice(0,7)!=='f376b1b') throw Error('页面版本不一致，请强制刷新后重试。');
    if (document.hidden) throw Error('请保持本页在前台。');
    const shot = mtf ? null : {backend:kind.startsWith('cpu')?'cpu':'gpu',width:large?3840:1080,height:large?2560:720,
      spp:large?16:4,seed:kind==='cpu2'?2:1,focus:2000,scene:'procedural-board'};
    report = {refs:imagingRefs,kind,ua:navigator.userAgent,rounds:+$('rounds').value,inputs:{...config,mtfmode:mtf?kind:'geo'},shot,pairs:[],cpuDeltas:[]};
    $('exampleTitle').textContent = mtf ? '末轮读数 · 40 cyc/mm · T / S' : '末轮成图 · 缩略图';
    for (const i of [0,1]) $('thumb'+i).hidden = mtf;
    for (let k=0;k<report.rounds;k++) {
      const pair = [], scratch = {};
      for (const i of k%2?[1,0]:[0,1]) {
        $('status').textContent = `第 ${k+1} / ${report.rounds} 轮 · ${i?'优化版':'原版'}计算中…`;
        pair[i] = await measure(run,i,scratch);
        if (run.error) throw Error(run.error);
      }
      report.pairs.push(pair);
    }
    summary(); $('save').disabled = false;
  } catch(e) { $('status').textContent = run.error||e.message; $('status').className = 'error'; }
  finally { job = null; $('start').textContent = '开始对照'; $('start').className = ''; $('rounds').disabled = $('kind').disabled = false; }
};
$('save').onclick = ()=>{
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
  link.download = `lens-${report.kind}.json`; link.click(); setTimeout(()=>URL.revokeObjectURL(link.href),3000);
};
