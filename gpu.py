"""Export the uninstrumented mixed-precision preview. Run after imaging.py."""
import re
import subprocess
import sys
from pathlib import Path

site = Path(__file__).resolve().parent
runs = site / 'runs'
rev = '9cff978252d22055ee5d3545733a8b28550d72bd'
key = rev[:7]


def git(*args):
    return subprocess.check_output(['git', '-C', sys.argv[1], *args])


html = git('show', rev + ':index.html').decode()
html = html.replace('<script defer src="https://events.vercount.one/js"></script>', '')
html = re.sub(r'<picture>.*?</picture>|<img src="img/[^>]+>', '', html)
html = html.replace('<head>', '<head><meta name="robots" content="noindex">')
assert not re.search(r'<script[^>]+src="https?://', html)
for path in git('ls-tree', '-r', '--name-only', rev, 'js').decode().splitlines():
    blob = git('show', rev + ':' + path)
    if (runs / path).exists() and (runs / path).read_bytes() == blob:
        continue
    # Pin byte-identical assets to the earlier fixtures. Wasm resolves relative to optics.js.
    prior = 'gpu-c1a18e7/' + path
    if (runs / prior).exists() and (runs / prior).read_bytes() == blob:
        if path.endswith('.js'):
            html = html.replace(f'src="{path}"', f'src="{prior}"')
        continue
    previous = 'imaging-f376b1b/' + path
    target = 'gpu-' + key + '/' + path
    if path.endswith('.js') and (runs / previous).exists() and (runs / previous).read_bytes() == blob:
        target = previous
    else:
        (runs / target).parent.mkdir(parents=True, exist_ok=True)
        (runs / target).write_bytes(blob)
    if path.endswith('.js'):
        assert html.count(f'src="{path}"') == 1, path
        html = html.replace(f'src="{path}"', f'src="{target}"')
(runs / ('gpu-' + key + '.html')).write_bytes(html.encode())
preview = html.replace('<title>', '<title>性能分支演示 · ')
preview = preview.replace('<body>', f'''<body>
<div style="padding:8px 14px;background:#0c5062;color:white;font:14px/1.6 system-ui;text-align:center">
  性能分支演示 · {key} · 两款镜头 / 内置标板 · 非官方站点　
  <a style="color:white;text-decoration:underline" href="../gpu.html">WebGPU 点列图对照</a>　
  <a style="color:white;text-decoration:underline" href="../imaging.html">实拍与 MTF 对照</a>　
  <a style="color:white;text-decoration:underline" href="../">CPU 点列图对照</a>　
  <a style="color:white;text-decoration:underline" href="https://github.com/shoval-dev/lens-bench/tree/{rev}">源码</a>
</div>''')
anchor = '<script src="data/index.js"></script>'
preview = preview.replace(anchor, anchor + '''
<script>
window.SHOT_SCENES_INDEX = {scenes: []};
if (!location.hash) history.replaceState(null, '', '#' + btoa(JSON.stringify({v:2,id:'viltrox-af-35mm-f1-2-lab',cfg:0,objd:3000})));
</script>''')
(runs / 'preview.html').write_bytes(preview.encode())
