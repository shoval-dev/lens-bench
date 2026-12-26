'use strict';
const $ = id => document.getElementById(id);
const names = ['原版 JS', '纯 JS 优化', 'JS + 可选 SIMD'];
const base = { id: 'viltrox-af-35mm-f1-2-lab', R: 100000, nf: 6, px: 400, wl: 'all', um: 600 };
const quick = { ...base, R: 20000, nf: 4, px: 320, wl: 'pri' };
const cases = { standard: base, quick, near: { ...quick, objd: 1000 },
  sony: { ...base, id: 'sony-fe-12-24mm-f2-8-gm' }, heavy: { ...base, R: 300000, nf: 8, px: 500 } };
const orders = [[0,1,2],[2,1,0],[1,2,0],[0,2,1],[2,0,1],[1,0,2]];
const config = ['scenario','rounds','mode'].map($);
const threads = Math.max(1, Math.min(15, (navigator.hardwareConcurrency || 4) - 1));
const canHash = !!(window.crypto && crypto.subtle);
const canWork = typeof Worker === 'function';
const littleEndian = !!new Uint8Array(new Uint16Array([1]).buffer)[0];
let simd = false;
try {
  // () -> v128, i32.const 0; i8x16.splat. Do not warm up the tested module.
  simd = WebAssembly.validate(Uint8Array.of(0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,8,1,6,0,65,0,253,15,11));
} catch (_) { /* An unavailable module is not fatal. */ }
for (const [text, good] of [[`CPU 并行度上限 ${threads}`, true], ['Worker', canWork],
    ['Wasm SIMD', simd && littleEndian], ['像素校验', canHash]]) {
  const item = document.createElement('span');
  item.textContent = text + (text.startsWith('CPU') ? '' : good ? ' 可用' : ' 不可用');
  item.className = good ? 'ok' : 'warn'; $('caps').append(item);
}
const median = values => {
  const a = values.slice().sort((x,y) => x-y);
  return a.length ? (a[(a.length-1)>>1] + a[a.length>>1]) / 2 : null;
};
const asText = (_, v) => typeof v === 'number' && !Number.isFinite(v) ? String(v) : Object.is(v,-0) ? '-0' : v;
const equal = (a,b) => JSON.stringify(a,asText) === JSON.stringify(b,asText);
const format = t => t.toLocaleString('en-US',{maximumFractionDigits:1});
const note = (text, cls='') => { $('status').textContent = text; $('status').className = cls; };
const initialSummary = $('summary').textContent;
let active = null, report = null;

function reset() {
  const c = cases[$('scenario').value], n = +$('rounds').value;
  report = { revisions, scenario: $('scenario').value, parameters: c, mode: $('mode').value, rounds: n,
    environment: { logicalCores: navigator.hardwareConcurrency, threads, simd, littleEndian }, samples: [] };
  $('settings').textContent = `${c.objd ? '1 m' : '无限远'} · ${c.nf} 视场 · ${c.wl === 'pri' ? '主波长' : '全部波长'} · 每格每波长 ${c.R/10000} 万条 · ${c.px} px · 目标 ${c.um} µm · 共 ${6*n} 次生成`;
  $('count').textContent = `0 / ${6*n}`; $('progress').style.width = '0%';
  $('summary').textContent = initialSummary;
  $('download').disabled = true;
  for (const id of ['panels','samples']) { $(id).hidden = true; $(id).open = false; }
  $('preview').replaceChildren(); $('sampleList').replaceChildren();
  if (!canHash || !canWork) {
    $('start').disabled = true;
    note(!canWork ? '浏览器不支持 Worker。' : '请通过 HTTPS 或 localhost 打开，并允许使用 Web Crypto。','error');
  } else note('准备就绪。测试时请保持此页面在前台。');
  updateRows();
}
function updateRows(current=-1) {
  const groups = names.map((_,i) => report.samples.filter(s => s.variant === i));
  const times = groups.map(group => [0,1].map(k => median(group.filter(s => s.click === k).map(s => s.ms))));
  const max = Math.max(1, ...times.flat());
  const timing = (i,k) => {
    const ms = times[i][k], original = times[0][k];
    const ratio = i && original ? (original / ms).toFixed(2)+'×' : '基线';
    return `<div class="timing">${ms ? `${format(ms)} ms<i style="width:${80*ms/max}%"></i><small>${ratio}</small>` : ''}</div>`;
  };
  const check = (g,key,i) => !g.length ? '<span class="check"></span>' : g.every(s=>s[key]) ?
    `<span class="check ok">${i || g.length>1 ? '一致' : '基准'}</span>` : '<span class="check error">有差异</span>';
  $('rows').innerHTML = groups.map((g,i) => {
    const count = g.filter(s=>s.engine.includes('SIMD')).length;
    const tag = i!==2 || !g.length ? '' : count ? ` · SIMD ${count}/${g.length}` : ' · 已回退 JS';
    const owner = i ? 'shoval-dev' : 'anvcor';
    return `<div class="row${i===current?' active':''}"><div><strong>${names[i]}</strong><small><a href="https://github.com/${owner}/lens-bench/commit/${revisions[i]}">${revisions[i].slice(0,7)}</a>${tag}</small></div>${timing(i,0)}${timing(i,1)}${check(g,'numericMatch',i)}${check(g,'pixelMatch',i)}</div>`;
  }).join('');
}
function stop(reason) {
  if (!active) return;
  active.reason = reason;
  if (active.frame) active.frame.remove();
  if (active.reject) active.reject(new Error(reason));
}
function guard(job) { if (job.reason) throw new Error(job.reason); }
function watch(job, op, timeout, failure) {
  guard(job);
  let timer;
  const fail = new Promise((_,reject) => {
    job.reject = reject;
    timer = setTimeout(() => reject(new Error(failure)),timeout);
  });
  return Promise.race([op,fail]).finally(() => { clearTimeout(timer); job.reject = null; });
}
async function openRun(job, variant, c) {
  const frame = document.createElement('iframe');
  frame.tabIndex = -1; frame.setAttribute('aria-hidden','true'); frame.title = '点列图计算';
  job.frame = frame;
  const loaded = new Promise(resolve => frame.onload = resolve);
  frame.src = `runs/${revisions[variant].slice(0,7)}.html#` + btoa(JSON.stringify({v:2,id:c.id,objd:c.objd}));
  document.body.append(frame);
  await watch(job,loaded,90000,'载入测试页面超时，请检查网络。');
  const w = frame.contentWindow, doc = w.document, el = id => doc.getElementById(id);
  const until = performance.now()+90000;
  while (!el('ex') || el('ex').value !== c.id || !el('fanBadge').textContent.includes('视场')) {
    guard(job);
    if (performance.now()>until) throw new Error('镜头或光学库未能就绪。');
    await new Promise(resolve => setTimeout(resolve,50));
  }
  if (doc.fonts) await watch(job,doc.fonts.ready,30000,'字体未就绪。');
  if (variant===2 && report.mode==='fallback') Object.defineProperty(w,'WebAssembly',{value:undefined});
  for (const [id,value] of Object.entries({spotBackend:'js',spotN:c.R,spotNF:c.nf,spotWl:c.wl,spotPx:c.px,spotUm:c.um})) {
    el(id).value = value;
    if (el(id).value !== String(value)) throw new Error('不支持的测试参数：'+id);
  }
  // Listen to the unmodified app's public Worker messages. Filter non-Spot jobs.
  let run;
  w.Worker = class extends w.Worker {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', ({data:m}) => {
        if (!run || this!==run.worker || m.seq!==run.seq) return;
        if (m.type==='error') return run.reject(new Error(m.message));
        if (m.type==='prep') { run.dd=m.dd; run.panels=m.depths.length*c.nf; }
        if (m.type==='panel') {
          if (run.first==null) run.first=performance.now()-run.start;
          run.stats[m.di*c.nf+m.fi]={...m.stats,half:m.half};
        }
        if (m.type==='done') run.resolve({ms:performance.now()-run.start, firstPanelMs:run.first,
          rays:m.rays, engine:m.engine, dd:run.dd, stats:run.stats, threads:run.threads});
      });
      this.addEventListener('error', () => { if (run && this===run.worker) run.reject(new Error('计算线程出错。')); });
    }
    postMessage(m,...rest) {
      if (run && m.cmd==='run' && m.targetUm) {
        run.worker=this; run.seq=m.runSeq; run.threads=m.threads;
        if (m.backend!=='js' || m.R!==c.R || m.fields.length!==c.nf || m.px!==c.px || m.targetUm!==c.um ||
            m.lamIdx.length!==(c.wl==='pri'?1:m.opt.lambdas.length) || (report.mode==='fallback' && m.simdUrl)) {
          run.reject(new Error('实际计算参数与预设不符。')); return;
        }
      }
      return super.postMessage(m,...rest);
    }
  };
  return async function generate() {
    guard(job);
    const result = new Promise((resolve,reject) => {
      run={resolve,reject,stats:[],start:performance.now()};
      el('spotBtn').click();
    });
    const monitor = setInterval(() => {
      if (!el('spotBtn').disabled && !el('spotBadge').textContent.includes('JavaScript'))
        run.reject(new Error(el('spotBadge').textContent || '无法启动计算。'));
    },500);
    let s;
    try { s=await watch(job,result,240000,'本次计算超过 4 分钟，请先试快速场景。'); }
    finally { clearInterval(monitor); }
    // Let the app's own done listener unlock the next click (not timed).
    await new Promise(resolve => setTimeout(resolve,0));
    guard(job);
    if (el('spotBtn').disabled) throw new Error('上一轮尚未完成。');
    const cv = [...doc.querySelectorAll('#spotGrid canvas')];
    if (!s.dd || !s.rays || !s.engine.startsWith('JavaScript') || !run.panels || cv.length!==run.panels ||
        cv.length!==(c.objd ? 3 : 2)*c.nf || cv.some((x,i)=>!s.stats[i] || x.width!==c.px || x.height!==c.px) ||
        (report.scenario==='standard' && s.rays!==6005832)) throw new Error('生成结果不完整或场景不匹配。');
    // Read pixels only after the timer stops. Keep just one reference contact sheet.
    s.rgba=[];
    for (const canvas of cv) {
      guard(job);
      const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      const hash=await crypto.subtle.digest('SHA-256',data);
      s.rgba.push(Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''));
      if (!report.samples.length) {
        const copy=document.createElement('canvas'); copy.width=canvas.width; copy.height=canvas.height;
        copy.getContext('2d').drawImage(canvas,0,0); $('preview').append(copy);
      }
    }
    guard(job);
    return s;
  };
}
function record(s) {
  const ref=report.samples[0] || s;
  s.numericMatch=s.rays===ref.rays && equal(s.dd,ref.dd) && equal(s.stats,ref.stats);
  s.pixelMatch=equal(s.rgba,ref.rgba);
  s.diffPanels=s.stats.flatMap((v,i)=>equal(v,ref.stats[i]) && s.rgba[i]===ref.rgba[i] ? [] : [i]);
  report.samples.push(s);
  const done=report.samples.length, total=report.rounds*6;
  $('count').textContent=`${done} / ${total}`;
  $('progress').style.width=100*done/total+'%';
  $('preview').style.setProperty('--nf',report.parameters.nf);
  $('previewLabel').textContent=`查看原版点列图 · ${ref.stats.length} 格 · ${format(ref.rays)} 条光线`;
  $('panels').hidden=$('samples').hidden=false;
  const line=document.createElement('div');
  line.textContent=`${s.round} / ${names[s.variant]} · ${s.click?'重复':'首次'} ${format(s.ms)} ms · 首格 ${format(s.firstPanelMs)} ms · ${s.engine} · 数值${s.numericMatch?'一致':'不同'} / 像素${s.pixelMatch?'一致':'不同'}`;
  $('sampleList').append(line);
  updateRows(s.variant);
}
async function start() {
  if (active) return stop('已停止。未完成的轮次不能用于正式比较。');
  reset();
  const job = active = {};
  report.startedAt=new Date().toISOString();
  report.environment.browser=navigator.userAgent;
  for (const el of config) el.disabled=true;
  $('start').textContent='■  停止测试'; $('start').className='stop';
  try {
    for (let round=1; round<=report.rounds; round++) {
      for (const variant of orders[round-1]) {
        guard(job); updateRows(variant);
        const label=`第 ${round}/${report.rounds} 轮 · ${names[variant]}`;
        note(label+' · 加载镜头和页面…');
        const generate=await openRun(job,variant,report.parameters);
        for (let click=0;click<2;click++) {
          note(label+(click?' · 重复生成…':' · 首次生成…'));
          const sample=await generate();
          record({...sample,round,click,variant});
        }
        job.frame.remove(); job.frame=null;
      }
    }
    const samples=report.samples;
    const matched=samples.every(s=>s.numericMatch && s.pixelMatch);
    const ran=samples.filter(s=>s.variant===2 && s.engine.includes('SIMD')).length;
    report.completed=true;
    note(matched?'测试完成，全部数值与像素均与原版一致。':'发现差异，请查看逐次记录并导出报告。',matched?'ok':'error');
    const actual = ran ? `第三版 ${ran}/${2*report.rounds} 次实际使用 SIMD。` : '第三版未启用 SIMD，显示的是 JS 回退耗时。';
    $('summary').textContent=`每次 ${format(samples[0].rays)} 条光线，共校验 ${samples.length*samples[0].stats.length} 格。${actual}中位耗时，倍数相对原版。`;
  } catch (err) {
    report.completed=false; report.error=job.reason || err.message;
    note(report.error,'error'); $('summary').textContent='未完成对比，仅保留已采集的样本。';
  } finally {
    if (job.frame) job.frame.remove();
    for (const el of config) el.disabled=false;
    $('download').disabled=!report.samples.length;
    $('start').innerHTML='<span>▶</span> 重新对比'; $('start').className='';
    active=null; updateRows();
  }
}
for (const el of config) el.addEventListener('change',reset);
$('start').addEventListener('click',start);
$('download').addEventListener('click',()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report,asText,2)],{type:'application/json'}));
  a.download=`spot-${report.scenario}-${Date.now()}.json`; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
});
document.addEventListener('visibilitychange',()=>{ if (document.hidden) stop('页面已转到后台，已停止计时。请在前台重新测试。'); });
reset();
