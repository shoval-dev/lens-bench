'use strict';
const $ = id => document.getElementById(id);
const base = 'acf1510bf7773b54cdc80e9a75913db7cd4389d6';
const rev = document.currentScript.dataset.pr === 'b97ec5a'
  ? 'b97ec5a18925d38bd5eb4b4755d158a8da81b728'
  : '9cff978252d22055ee5d3545733a8b28550d72bd';
const names = ['原版 JS','原版 WebGPU','混合精度 WebGPU'];
const standard = {id:'viltrox-af-35mm-f1-2-lab',R:100000,nf:6,px:400,wl:'all',um:600};
const quick = {...standard,R:20000,nf:4,px:320,wl:'pri'};
const cases = {standard,quick,near:{...quick,objd:1000},sony:{...standard,id:'sony-fe-12-24mm-f2-8-gm'},heavy:{...standard,R:300000,nf:8,px:500}};
const config = ['scenario','rounds','repeat'].map($);
const initial = $('summary').textContent;
const median = a => { a.sort((x,y)=>x-y); return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:null; };
const format = x => x.toLocaleString('zh-CN',{maximumFractionDigits:1});
const statusText = (text,kind='') => { $('status').textContent=text; $('status').className=kind; };
let active, report;
const supported = !!navigator.gpu && typeof Worker==='function';
$('caps').textContent = supported?'浏览器提供 WebGPU 接口 · 实际设备与引擎以运行结果为准':'当前浏览器未提供 WebGPU 或 Worker · 可改用 CPU 测试';
function reset() {
  const c=cases[$('scenario').value], rounds=+$('rounds').value, repeat=+$('repeat').value;
  report={base,rev,parameters:c,rounds,repeat,browser:navigator.userAgent,threads:navigator.hardwareConcurrency,samples:[],completed:false};
  $('settings').textContent=`${c.objd?'1 m':'无限远'} · ${c.nf} 视场 · ${c.wl==='all'?'全部波长':'主波长'} · 每格每波长 ${c.R/10000} 万条 · ${c.px} px · 目标 ${c.um} µm`;
  $('download').disabled=true; $('samples').hidden=true; $('sampleList').replaceChildren();
  $('start').disabled=!supported; $('summary').textContent=initial;
  statusText(supported?'准备就绪。请保持此页面在前台。':'无法启动 GPU 对比。',''); update();
}
function update() {
  const groups=names.map((_,i)=>report.samples.filter(s=>s.variant===i));
  const times=groups.map(g=>[0,1].map(k=>median(g.filter(s=>!s.fallback && Math.min(s.click,1)===k).map(s=>s.ms))));
  const max=Math.max(1,...times.flat());
  function timing(i,k) {
    const ms=times[i][k], orig=times[1][k];
    const ratio=i===2&&orig&&ms?(orig/ms).toFixed(2)+'×':i===1?'速度基线':'数值参照';
    return `<div class="timing">${ms?`${format(ms)} ms<i style="width:${80*ms/max}%"></i><small>${ratio}</small>`:''}</div>`;
  }
  $('rows').innerHTML=groups.map((g,i)=>{
    const valid=g.filter(s=>!s.fallback), skips=g.length-valid.length;
    const diff=valid.reduce((n,s)=>n+s.differences,0), total=valid.reduce((n,s)=>n+3*s.stats.length,0);
    const ref=i===2?rev:base, count=median(valid.map(s=>s.refined));
    return `<div class="row"><div><strong>${names[i]}</strong><small><a href="https://github.com/${i===2?'shoval-dev':'anvcor'}/lens-bench/commit/${ref}">${ref.slice(0,7)}</a>${skips?' · '+skips+' 次回退':''}</small></div>${timing(i,0)}${timing(i,1)}<span class="check ${diff?'warn':'ok'}">${valid.length?(i?`${diff}/${total}`:'参照'):''}</span><span class="check">${i===2&&valid.length?format(count):''}</span></div>`;
  }).join('');
  const total=3*report.rounds*report.repeat;
  $('count').textContent=`${report.samples.length} / ${total}`; $('progress').style.width=100*report.samples.length/total+'%';
  const mixed=groups[2].filter(s=>!s.fallback);
  if (mixed.length) {
    const d=k=>Math.max(...mixed.map(s=>s.delta[k])).toPrecision(4);
    $('summary').textContent=`混合版相对原版 JS 最大绝对差：外径 ${d('diam')} µm，RMS ${d('rms')} µm，T ${d('T')}。复算光线为每次临界光线的中位数；另有 ${mixed.reduce((n,s)=>n+s.primaryReplays,0)} 格复算了主波长。`;
  } else if(groups[2].length) $('summary').textContent='混合版全部回退到 CPU，无有效 GPU 成绩。原因见逐次记录。';
}
function stop(message) {
  if (!active) return;
  active.reason=message; active.frame?.remove(); active.reject?.(Error(message));
}
async function watch(job,promise,ms=180000) {
  if(job.reason) throw Error(job.reason);
  let timer;
  const abort=new Promise((_,reject)=>{ job.reject=reject; timer=setTimeout(()=>reject(Error('等待超时，请先试快速场景。')),ms); });
  try { return await Promise.race([promise,abort]); } finally { clearTimeout(timer); job.reject=null; }
}
async function open(job,i,c) {
  const frame=job.frame=document.createElement('iframe'); frame.title='点列图测试'; frame.tabIndex=-1;
  const loaded=new Promise(resolve=>frame.onload=resolve);
  frame.src=`runs/${i===2?'gpu-'+rev.slice(0,7):base.slice(0,7)}.html#`+btoa(JSON.stringify({v:2,id:c.id,objd:c.objd}));
  document.body.append(frame); await watch(job,loaded,60000);
  const w=frame.contentWindow, el=k=>w.document.getElementById(k), deadline=performance.now()+60000;
  while (!el('fanBadge')?.textContent.includes('视场') || el('ex')?.value!==c.id) {
    if (job.reason || performance.now()>deadline) throw Error(job.reason || '镜头未就绪');
    await new Promise(r=>setTimeout(r,50));
  }
  await watch(job,w.document.fonts.ready);
  const backend=i?'gpu':'js';
  for (const [id,v] of Object.entries({spotBackend:backend,spotN:c.R,spotNF:c.nf,spotWl:c.wl,spotPx:c.px,spotUm:c.um})) {
    el(id).value=v; if(el(id).value!==String(v)) throw Error('预设参数不可用：'+id);
  }
  let run;
  w.Worker=class extends w.Worker {
    constructor(...args) {
      super(...args);
      this.addEventListener('error',()=>{ if(run?.worker===this) run.reject(Error('工作线程出错')); });
      this.addEventListener('message',({data:m})=>{
        if(!run || run.worker!==this || m.seq!==run.seq) return;
        if(m.type==='error') return run.reject(Error(m.message));
        if(m.type==='prep') {run.dd=m.dd; run.stats=[]; run.first=null;}
        if(m.type==='panel') {run.first??=performance.now()-run.start; if(m.stats) run.stats[m.di*c.nf+m.fi]=m.stats;}
        if(m.type==='labels') {run.dd=m.dd; m.stats.forEach((x,k)=>{run.stats[m.di*c.nf+k]=x;});}
        if(m.type==='done') run.resolve({engine:m.engine,ms:performance.now()-run.start,first:run.first,rays:m.rays,
          dd:run.dd,stats:run.stats,refined:m.refined||0,fallback:m.fallback||''});
      });
    }
    postMessage(m,...rest) {
      if (run && m.cmd==='run' && m.targetUm) {
        run.worker=this; run.seq=m.runSeq;
        if ((m.backend!==backend && !m.fallback) || m.R!==c.R || m.fields.length!==c.nf || m.targetUm!==c.um || m.px!==c.px || m.lamIdx.length!==(c.wl==='pri'?1:m.opt.lambdas.length)) run.reject(Error('工作线程参数与测试不符'));
      }
      return super.postMessage(m,...rest);
    }
  };
  return async ()=>{
    if (job.reason) throw Error(job.reason);
    const done=new Promise((resolve,reject)=>{run={start:performance.now(),resolve,reject};el('spotBtn').click();});
    const monitor=setInterval(()=>{if(!el('spotBtn').disabled) run.reject(Error(el('spotBadge').textContent));},500);
    try {
      const result=await watch(job,done,300000);
      if (i && !result.engine.startsWith('WebGPU')) result.fallback||='未走 GPU';
      if (!i && !result.engine.startsWith('JavaScript')) throw Error('参照引擎不符');
      const count=c.nf*(c.objd?3:2);
      if(!result.rays || !result.dd || result.stats?.length!==count || Object.keys(result.stats).length!==count || !result.first) throw Error('输出不完整');
      await new Promise(r=>setTimeout(r,0)); return result;
    } finally { clearInterval(monitor); }
  };
}
function record(s) {
  const ref=report.samples[0]||s;
  s.primaryReplays=s.stats.filter(st=>st.primaryReplayed).length;
  s.delta={diam:0,rms:0,T:0}; s.differences=0;
  s.stats.forEach((x,i)=>{
    for(const k of Object.keys(s.delta)) {
      const v=x[k], r=ref.stats[i][k], digits=k==='T'?2:0;
      if(!Number.isFinite(v)) throw Error('结果中出现非有限值');
      s.delta[k]=Math.max(s.delta[k],Math.abs(v-r));
      if (v.toFixed(digits)!==r.toFixed(digits)) s.differences++;
    }
  });
  s.sameRays=ref.rays===s.rays;
  s.sameDepths=['focus','front','back'].every(k=>ref.dd[k]===s.dd[k]);
  report.samples.push(s); $('samples').hidden=false;
  const line=document.createElement('div');
  line.textContent=`${s.round} / ${names[s.variant]} · ${s.click?'重复':'首次'} ${format(s.ms)} ms · ${s.engine} · ${s.fallback?'不计时：'+s.fallback:`读数差异 ${s.differences} · 物距${s.sameDepths?'一致':'不同'} · ${format(s.rays)} 条 · ΔD ${s.delta.diam.toPrecision(4)} µm · ΔRMS ${s.delta.rms.toPrecision(4)} µm`}`;
  $('sampleList').append(line); update();
}
async function start() {
  if(active) return stop('测试已停止。');
  reset(); const job=active={}; report.startedAt=new Date().toISOString();
  for(const el of config) el.disabled=true;
  $('start').textContent='■ 停止测试'; $('start').className='stop';
  try {
    for(let round=1;round<=report.rounds;round++) for(const variant of round%2?[0,1,2]:[0,2,1]) {
      if(job.reason) throw Error(job.reason);
      statusText(`第 ${round} 轮 · ${names[variant]} · 加载页面…`);
      const generate=await open(job,variant,report.parameters);
      for(let click=0;click<report.repeat;click++) {
        statusText(`第 ${round} 轮 · ${names[variant]} · ${click?'重复生成':'首次生成，含初始化'}…`);
        const result=await generate(); if(job.reason) throw Error(job.reason);
        record({...result,variant,round,click});
      }
      job.frame.remove(); job.frame=null;
    }
    report.completed=true;
    const bad=report.samples.some(s=>s.variant===2&&(s.fallback||!s.sameDepths||!s.sameRays||s.differences));
    statusText(bad?'对比完成。混合版有回退或差异，请查阅逐次记录。':'对比完成。混合版物距、光线数及显示读数与原版 JS 一致。',bad?'warn':'ok');
  } catch(e) { report.error=job.reason||e.message; statusText(report.error,'error'); }
  finally {
    job.frame?.remove(); active=null;
    for(const el of config) el.disabled=false;
    $('download').disabled=!report.samples.length; $('start').textContent='▶ 重新对比'; $('start').className='';
  }
}
config.forEach(el=>el.addEventListener('change',reset)); $('start').onclick=start;
$('download').onclick=()=>{
  const a=document.createElement('a'); a.download=`gpu-spot-${Date.now()}.json`;
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report,(_,x)=>typeof x==='number'&&!Number.isFinite(x)?String(x):x,2)],{type:'application/json'}));
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
document.addEventListener('visibilitychange',()=>{if(document.hidden) stop('页面切到后台，已停止计时。');});
reset();
