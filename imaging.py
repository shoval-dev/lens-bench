"""Run after fixtures.py: python imaging.py /path/to/lens-bench"""
from pathlib import Path
import subprocess,sys,json
site=Path(__file__).resolve().parent
runs=site/'runs'
base='acf1510bf7773b54cdc80e9a75913db7cd4389d6'
new='d7e1ad8b640e525db278731db0e5bd6298561db6'
def read(rev,path):
    return subprocess.check_output(['git','-C',sys.argv[1],'show',rev+':'+path])
def put(name,data):
    path=runs/name
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes(data if isinstance(data,bytes) else data.encode())
def tap(data,anchor,extra):
    assert data.count(anchor)==1
    return data.replace(anchor,anchor+extra)
for rev in (base,new):
    key=rev[:7]
    html=(runs/'acf1510.html').read_text(encoding='utf8')
    for path in subprocess.check_output(['git','-C',sys.argv[1],'ls-tree','-r','--name-only',rev,'js']).decode().splitlines():
        raw=read(rev,path)
        if path=='js/app.js':
            raw=tap(raw.decode(),'writeHash(hashState(st));',' window.sampleMTF={result:last,ready:MTFW.st}; window.rerunMTF=compute; window.poolMTF=MTFW;')
        elif path=='js/shot-ui.js':
            raw=tap(raw.decode(),'function startRender(bumpSeed) {',' window.shotStart=performance.now();')
            raw=tap(raw,'if (finalState) handleRenderFrame(finalState, true);',' window.sampleShot={finalState,opts,type:info.type,ms:performance.now()-window.shotStart};')
        elif (runs/path).exists() and (runs/path).read_bytes()==raw:
            continue
        dest='imaging-'+key+'/'+path
        put(dest,raw)
        if path.endswith('.js'):
            src='acf1510/'+path if path in ('js/app.js','js/optics.js') else path
            assert 'src="'+src+'"' in html
            html=html.replace('src="'+src+'"','src="'+dest+'"')
    put('imaging-'+key+'.html',html)
put('imaging-refs.js','const imagingRefs='+json.dumps([base,new])+';\n')
