from pathlib import Path
from statistics import median
import json

root=Path(__file__).resolve().parent
base='acf1510bf7773b54cdc80e9a75913db7cd4389d6'
rev='f376b1b5c3023748207446e0a0f880bf448f97c7'
refs=[base,rev]
def read(name):
    return [json.loads(line) for line in (root/(name+'.jsonl')).read_text(encoding='utf8').splitlines()]

def report(name,a,b):
    assert len(a)==len(b) and len(a)>0
    print('%s n=%s: %.2f -> %.2f ms (%.2fx), faster=%d' % (name,len(a),median(a),median(b),median(a)/median(b),sum(y<x for x,y in zip(a,b))))

for file in ['camera','multi']:
    for j in range(5 if file=='camera' else 2):
        a,b=([v for v in read(file) if v['i']==i and v['j']==j] for i in (0,1))
        assert len(a)==len(b)==((5 if j<2 else 1) if file=='camera' else 4)
        for x,y in zip(a,b):
            if file=='camera':assert [x['rev'],y['rev']]==refs
            assert x['info']['type']==y['info']['type']==('gpu' if file=='camera' and j<4 else 'cpu')
            for k in ('round','hits','emitted','scene','spp','passes','focus','fno','blades','defoc','linearBytes','rgbaBytes'):
                assert x[k]==y[k],(file,j,k)
            for k in ('seed','outW','outH','targetSpp','usePol','splatMode'):assert x['opts'][k]==y['opts'][k]
            if x['info']['type']=='gpu':
                assert x['linear']==y['linear'] and x['image']==y['image']
            elif x['image']!=y['image']:
                print('CPU RGBA mismatch:',file,'round',x['round'],'seed',x['opts']['seed'],x['image'],y['image'])
        for key in ['wall','ms']:report(file+str(j)+' '+key,[v[key] for v in a],[v[key] for v in b])
for j in range(3):
    vals=read('final-steady')
    assert all(v['rev']==refs[v['i']] for v in vals)
    report('recompute '+str(j),*[[v['ms'] for v in vals if v['i']==i and v['test']==j and v['k']>=0] for i in (0,1)])
for name in ('layout-chromium','layout-firefox','layout-webkit','first-view'):
    a=read(name)
    for v in a:
        x,y=v['pair']; assert v['refs']==refs and x['hash']==y['hash']
        assert not x['reused'] and y['reused']==(len(v['input'])==1)
    print(name,len(a),'pairs OK')
    if name=='layout-chromium':
        for mode in ('geo','diff'):
            report(mode+' layout',*[[v['pair'][i]['ms'] for v in a if v['mode']==mode and 4<=v['k']<16] for i in (0,1)])
bycase={}
for v in read('main-verified'):
    x,y=v['pair'];assert v['refs']==refs;bycase[v['j']]=x['rows']
    for k in ['mtf','hashes','riFull','riFullDOM']:assert x[k]==y[k]
print('MTF:',len(bycase),'settings,',sum(bycase.values()),'rows')
for v in read('mixed'):
    assert v['refs'][::2]==refs
    print(v['id'],v['mode'],*[round(median(t),2) for t in v['times']])
a=read('gpu-control');assert len(a)==1 and a[0]['rev']==rev
one,full,cancel,limited,again,retry1,retry2=a[0]['result']
assert one==retry1==retry2 and full==again and cancel['sha'] is None and cancel['cancelled']
for k in ('sha','hits','emitted','spp'):assert full[k]==limited[k]
print('GPU cancel, restart and two mapping faults OK')
vals=read('spot');print('Spot:',len(vals),'generations',sum(len(v['rgba']) for v in vals),'panels')
for j in range(5):
    group=[r for r in vals if r['j']==j]
    for r in group:
        for k in ['rays','dd','stats','rgba']:assert r[k]==group[0][k]
        assert ('SIMD' in r['engine'])==(r['variant']=='simd')
    if j==0:
        for c in (0,1):report('Spot '+str(c),*[[r['ms'] for r in group if r['variant']==v and r['click']==c] for v in ['base','simd']])
a=read('cpu');assert len(a)==6 and all(r['rev']==refs[r['i']] and r['original']['image']['max']==0 and r['original']['linear']['nonfinite']==0 for r in a)
print('CPU original self / vs original',*(max(v['original']['linear']['max'] for v in a if v['i']==i) for i in [0,1]))
assert len(vals)==32 and len(bycase)==18
assert len(read('final-steady'))==3*30*2
assert [len(read(name)) for name in ('layout-chromium','layout-firefox','layout-webkit','first-view')]==[60,40,40,16]
for mode in ('native','fixed'):
    runs=read('order-'+mode)
    assert len(runs)==(4 if mode=='fixed' else 8)
    assert all(r['rev']==refs[r['i']] and r['s']['opts']['seed']==2 for r in runs)
    for field in ('linear','image'):
        assert all(r['original'][field]['nonfinite']==0 for r in runs)
        peak=max(r['original'][field]['max'] for r in runs)
        if mode=='fixed':assert peak==0
        print(mode,field,'max abs',peak)
r,=read('replay')
assert r['rev']==base and r['s']['opts']['seed']==2
assert all(k in r['found'] for k in r['expected'])
assert set(r['expected'])=={v['image'] for v in read('camera') if v['j']==4}
assert len(r['changed'])==4 and max(abs(a-b) for _,a,b in r['changed'])==1
print('Upstream-only replay:',r['changed'],'max linear',r['max'])
