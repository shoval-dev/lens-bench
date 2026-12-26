from pathlib import Path
from statistics import median
import json
here=Path(__file__).resolve().parent
read=lambda f: [json.loads(l) for l in (here/(f+'.jsonl')).read_text(encoding='utf-8').splitlines()]
def report(name,a,b):
    assert len(a)==len(b) and len(a)>0
    print('%s n=%s: %.2f -> %.2f ms (%.2fx), faster=%d' % (name,len(a),median(a),median(b),median(a)/median(b),sum(y<x for x,y in zip(a,b))))
for file in ('camera','multi'):
    for j in range(5 if file=='camera' else 2):
        a,b=([r for r in read(file) if r['i']==i and r['j']==j] for i in (0,1))
        for x,y in zip(a,b):
            for field in ['hits','emitted','scene','passes','spp','image']+(['linear'] if x['info']['type']=='gpu' else []): assert x[field]==y[field],field
            assert x['opts']['seed']==y['opts']['seed']
        for f in ('ms','wall'):report(file+str(j)+' '+f,[r[f] for r in a],[r[f] for r in b])
for j in range(3):
    vals=read('final-steady')
    report('recompute '+str(j),*[[v['ms'] for v in vals if v['i']==i and v['test']==j and v['k']>=0] for i in (0,1)])
for browser in ['chromium','firefox','webkit']:
    a=read('layout-'+browser)
    for v in a:
        x,y=v['pair'];assert x['hash']==y['hash'];assert not x['reused'] and y['reused']==(len(v['input'])==1)
    print(browser,len(a),'pairs OK')
    if browser=='chromium':
        for mode in ('geo','diff'):
            report(mode+' layout',*[[v['pair'][i]['ms'] for v in a if v['mode']==mode and 4<=v['k']<16] for i in (0,1)])
vals=read('spot');print('Spot:',len(vals),'generations',sum(len(v['rgba']) for v in vals),'panels')
for j in range(5):
    group=[r for r in vals if r['j']==j]
    for r in group:
        for k in ['rays','dd','stats','rgba']:assert r[k]==group[0][k]
        assert ('SIMD' in r['engine'])==(r['variant']=='simd')
    if j==0:
        for c in (0,1):report('Spot '+str(c),*[[r['ms'] for r in group if r['variant']==v and r['click']==c] for v in ['base','simd']])
a=read('main-verified');bycase={}
for v in a:
    x,y=v['pair'];bycase[v['j']]=x['rows']
    for f in ['mtf','hashes','riFull','riFullDOM']:assert x[f]==y[f]
print('MTF:',len(bycase),'settings,',sum(bycase.values()),'rows')
a=read('cpu');assert all(r['original']['image']['max']==0 and r['original']['linear']['nonfinite']==0 for r in a)
print('CPU original self / vs original',*(max(v['original']['linear']['max'] for v in a if v['i']==i) for i in [0,1]))
print('catalog',json.loads((here/'catalog.json').read_text()))
