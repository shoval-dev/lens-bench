"""Build the benchmark and the separate, uninstrumented preview after fixtures.py."""
import json
from pathlib import Path
import subprocess
import sys

site = Path(__file__).resolve().parent
runs = site / 'runs'
base = 'acf1510bf7773b54cdc80e9a75913db7cd4389d6'
new = 'f376b1b5c3023748207446e0a0f880bf448f97c7'


def git(*args):
    return subprocess.check_output(['git', '-C', sys.argv[1], *args])


def put(name, data):
    dest = runs / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data if isinstance(data, bytes) else data.encode())


def tap(text, anchor, extra):
    assert text.count(anchor) == 1, anchor
    return text.replace(anchor, anchor + extra)


def script(html, src, dest):
    attr = f'src="{src}"'
    assert html.count(attr) == 1, src
    return html.replace(attr, f'src="{dest}"')


for rev in (base, new):
    key = rev[:7]
    bench = preview = (runs / 'acf1510.html').read_text(encoding='utf8')
    for path in git('ls-tree', '-r', '--name-only', rev, 'js').decode().splitlines():
        raw = git('show', rev + ':' + path)
        src = 'acf1510/' + path if path in ('js/app.js', 'js/optics.js') else path
        dest = 'imaging-' + key + '/' + path
        # Compare Git blobs, not CRLF-normalized working files. Share unchanged files.
        if rev == new and (path in ('js/app.js', 'js/optics.js') or not (runs / path).exists()
                           or git('show', base + ':' + path) != raw):
            put(dest, raw)
            if path.endswith('.js'):
                preview = script(preview, src, dest)
                bench = script(bench, src, dest)
                src = dest
        if path == 'js/app.js':
            probe = tap(raw.decode(), 'writeHash(hashState(st));',
                        ' window.sampleMTF={result:last}; window.rerunMTF=compute; window.poolMTF=MTFW;')
        elif path == 'js/shot-ui.js':
            probe = tap(raw.decode(), 'function startRender(bumpSeed) {', ' window.shotStart=performance.now();')
            probe = tap(probe, 'if (finalState) handleRenderFrame(finalState, true);',
                        ' window.sampleShot={finalState,opts,type:info.type,focus:S.focusMm,fno:S.fno,'
                        'scene:S.sceneId,blades:S.nBlades,ms:performance.now()-window.shotStart};')
        else:
            continue
        probe_path = dest.replace('.js', '.probe.js')
        put(probe_path, probe)
        bench = script(bench, src, probe_path)
    put(f'imaging-{key}.html', bench)

# Demo has no timing hooks. Use only the two published prescriptions and built-in board.
preview = preview.replace('<title>', '<title>性能分支演示 · ')
preview = tap(preview, '<body>', f'''
<div style="padding:8px 14px;background:#0c5062;color:white;font:14px/1.6 system-ui;text-align:center">
  性能分支演示 · {new[:7]} · 两款镜头 / 内置标板 · 非官方站点　
  <a style="color:white;text-decoration:underline" href="../imaging.html">实拍与 MTF 对照</a>　
  <a style="color:white;text-decoration:underline" href="../">点列图对照</a>　
  <a style="color:white;text-decoration:underline" href="https://github.com/shoval-dev/lens-bench/tree/{new}">源码</a>
</div>''')
preview = tap(preview, '<script src="data/index.js"></script>', '''
<script>
window.SHOT_SCENES_INDEX = {scenes: []};
if (!location.hash) history.replaceState(null, '', '#' + btoa(JSON.stringify({v:2,id:'viltrox-af-35mm-f1-2-lab',cfg:0,objd:3000})));
</script>''')
put('preview-v2.html', preview)
put('imaging-refs.js', 'const imagingRefs=' + json.dumps([base, new]) + ';\n')
