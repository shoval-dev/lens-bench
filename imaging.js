'use strict';
const $=id=>document.getElementById(id);
const config={v:2,id:'viltrox-af-35mm-f1-2-lab',cfg:0,apmode:'fnoinf',fno:1.26,fmode:'height',fov:21.6,defoc:0,objd:3000,freqs:[20,40,80],aim:true,colorby:'field',ngrid:48,nfield:31,nfviz:3,nviz:3};
let job,report;
async function digest(bytes){
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
function stop(message){if(job){job.error=message;job.frame?.remove()}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop('已离开前台，请重新测试。')});
async function measure(run,i){
  const kind=report.kind,mtf=kind==='geo'||kind==='diff';
  const frame=run.frame=document.createElement('iframe');
  frame.title='计算对照';frame.tabIndex=-1;frame.setAttribute('aria-hidden','true');
  const limit=performance.now()+180000;
  async function until(ready){
    while(!run.error && !ready()){
      if(performance.now()>limit)throw Error('超时：请检查设备支持或尝试较小负载。');
      await new Promise(r=>setTimeout(r,30));
    }
    if(run.error)throw Error(run.error);
  }
  try{
    frame.src=`runs/imaging-${imagingRefs[i].slice(0,7)}.html#`+btoa(JSON.stringify({...config,mtfmode:mtf?kind:'geo'}));
    document.body.append(frame);
    const w=frame.contentWindow,el=id=>w.document.getElementById(id);
    await until(()=>w.sampleMTF && el('ex').value===config.id && ['ready','off'].includes(w.poolMTF.st));
    if(mtf){
      const calc=async()=>{const before=w.sampleMTF;w.rerunMTF();await until(()=>w.sampleMTF!==before);return w.sampleMTF.result};
      await calc();
      const full=await calc();el('colorby').value='wvl';const view=await calc();
      if(view.mtf.mode!==kind||view.mtf.rows.length!==config.nfield||view.st.ngrid!==config.ngrid)throw Error('MTF 参数不匹配。');
      const data=x=>[x.mtf,x.lay,x.aber,x.fan,x.ri];
      const bytes=new TextEncoder().encode(JSON.stringify([data(full),data(view)],(k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':Number.isFinite(v)?v:String(v)):v));
      return {full:full.dt,view:view.dt,reused:el('perfBadge').title.includes('复用'),rays:view.mtf.rays,results:await digest(bytes)};
    }
    const backend=kind==='cpu'?'cpu':'gpu';
    if(backend==='gpu'&&!navigator.gpu)throw Error('此环境不支持 WebGPU，请改选 CPU。');
    w.SHOT_SCENES_INDEX={scenes:[]};
    el('shotRes').value=kind==='4k'?'3840x2560':'1080x720';el('shotSpp').value=kind==='4k'?16:4;el('shotBtn').click();
    if(el('shotBackend').value!==backend){el('shotBackend').value=backend;el('shotBackend').dispatchEvent(new w.Event('change',{bubbles:true}))}
    await until(()=>w.sampleShot || el('shotProgTxt').textContent.includes('出错'));
    if(!w.sampleShot||w.sampleShot.type!==backend)throw Error('后端不可用或已自动回退，本次不计分。');
    const {finalState:s,opts,ms}=w.sampleShot,cv=el('shotCanvas');
    if(!s.done||s.hits<=0||s.sppDone!==(kind==='4k'?16:4)||s.outW!==(kind==='4k'?3840:1080))throw Error('拍摄未完成或参数不匹配。');
    const linear=await digest(s.linearRgb);
    const image=await digest(cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data);
    return {ms,backendMs:s.elapsedMs,seed:opts.seed,emitted:s.emitted,hits:s.hits,linear,image};
  }finally{frame.remove()}
}
function median(v){const s=v.slice().sort((a,b)=>a-b);return (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2}
function summary(){
  const pairs=report.pairs;
  const diff=pairs.flatMap(([a,b])=>Object.keys(a).filter(k=>!['ms','view','full','backendMs','reused'].includes(k)&&a[k]!==b[k]));
  const cpuNoise=report.kind==='cpu'&&diff.length&&diff.every(x=>x==='linear');
  $('status').textContent=cpuNoise?'最终图像一致，CPU 原始 RGB 摘要不同':diff.length?'存在差异：'+[...new Set(diff)].join(', '):'本次对照结果一致';
  $('status').className=diff.length?'warn':'ok';
  const lines=[];
  for(const [key,name] of [['full','完整重算'],['view','仅改着色'],['ms','实拍成图'],['backendMs','实拍后端']]){
    if(!(key in pairs[0][0]))continue;
    const [a,b]=[0,1].map(i=>median(pairs.map(p=>p[i][key])));
    lines.push(`${name}　${a.toFixed(1)} → ${b.toFixed(1)} ms`+(!diff.length&&b>0?`　${(a/b).toFixed(2)}×`:''));
  }
  if('view' in pairs[0][1])lines.push('优化版复用 MTF：'+pairs.filter(p=>p[1].reused).length+'/'+pairs.length+' 轮');
  $('log').textContent=lines.join('\n');
}
$('start').onclick=async()=>{
  if(job){stop('测试已停止。');return}
  const run=job={};$('start').textContent='停止';$('status').className='';$('save').disabled=true;$('log').textContent='';
  $('rounds').disabled=$('kind').disabled=true;
  report={refs:imagingRefs,kind:$('kind').value,ua:navigator.userAgent,rounds:+$('rounds').value,pairs:[]};
  try{
    if(!window.crypto?.subtle)throw Error('请通过 HTTPS 或 localhost 打开。');
    for(let k=0;k<report.rounds;k++){
      const pair=[];
      for(const i of k%2?[1,0]:[0,1]){
        $('status').textContent=`第 ${k+1} / ${report.rounds} 轮 · ${i?'优化版':'原版'}计算中…`;
        pair[i]=await measure(run,i);if(run.error)throw Error(run.error);
      }
      report.pairs.push(pair);
    }
    summary();$('save').disabled=false;
  }catch(e){$('status').textContent=run.error||e.message;$('status').className='error'}
  finally{job=null;$('start').textContent='开始对照';$('rounds').disabled=$('kind').disabled=false}
};
$('save').onclick=()=>{
  const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
  link.download=`lens-${report.kind}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000);
};
