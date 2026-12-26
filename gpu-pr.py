"""Export the Spot-only PR fixture from a local lens-bench clone (after gpu.py)."""
import re
import subprocess
import sys
from pathlib import Path

site = Path(__file__).resolve().parent
runs = site / 'runs'
rev = 'b97ec5a18925d38bd5eb4b4755d158a8da81b728'
key = rev[:7]
base = 'acf1510bf7773b54cdc80e9a75913db7cd4389d6'


def blob(ref, path):
    return subprocess.check_output(['git', '-C', sys.argv[1], 'show', f'{ref}:{path}'])


def asset(match):
    path = match[1]
    data = blob(rev, path)
    # Reuse a fixture only if it is byte-identical to the actual PR file.
    for prefix in ('', 'gpu-c1a18e7/', 'gpu-9cff978/'):
        existing = runs / (prefix + path)
        if existing.is_file() and existing.read_bytes() == data:
            return f'src="{prefix}{path}"'
    target = 'gpu-' + key + '/' + path
    (runs / target).parent.mkdir(parents=True, exist_ok=True)
    (runs / target).write_bytes(data)
    return f'src="{target}"'


html = blob(rev, 'index.html').decode()
html = html.replace('<script defer src="https://events.vercount.one/js"></script>', '')
html = re.sub(r'<picture>.*?</picture>|<img src="img/[^>]+>', '', html)
html = html.replace('<head>', '<head><meta name="robots" content="noindex">')
html = re.sub(r'^[ \t]+$', '', html, flags=re.MULTILINE)
html = re.sub(r'src="(js/[^"/]+\.js)"', asset, html)
for commit, fixture in [(base, (runs / 'acf1510.html').read_text('utf8')), (rev, html)]:
    assert not re.search(r'<script[^>]+src="https?://', fixture)
    paths = re.findall(r'<script[^>]+src="([^"]+)"', fixture)
    assert 'data/index.js' in paths
    assert sorted(Path(p).name for p in paths if p != 'data/index.js') == sorted(
        re.findall(r'src="js/([^"/]+\.js)"', blob(commit, 'index.html').decode()))
    for path in paths:
        if path != 'data/index.js':
            assert (runs / path).read_bytes() == blob(commit, 'js/' + Path(path).name), path
    for file in (runs / 'data').glob('*/*.json'):
        assert file.read_bytes() == blob(commit, file.relative_to(runs).as_posix()), file
    print(commit[:7], len(paths) - 1, 'verified JS files')
(runs / f'gpu-{key}.html').write_bytes(html.encode())

page = (site / 'gpu.html').read_text('utf8')
page = page.replace('src="gpu.js?v=9cff978"', f'src="gpu.js?v={key}" data-pr="{key}"')
assert f'data-pr="{key}"' in page
page = page.replace('WebGPU 点列图精度与性能', 'Spot WebGPU 独立补丁对照')
page = page.replace('gh-pages/GPU.md', f'gh-pages/evidence/spot-gpu/{key}/README.md')
page = page.replace('tree/spot-performance', 'tree/' + rev)
page = page.replace('WEBGPU BENCHMARK', 'WEBGPU · PR ' + key)
page = page.replace('WebGPU 点列图对照', 'Spot WebGPU 补丁对照')
page = re.sub(r'  <p>用原版 JavaScript .*?</p>', f'''  <p>对照上游 {base[:7]} 与独立补丁 {key}，不含其他性能改动。<br>用原版 JS 逐格核对外径、RMS 和透过率，单独记录 CPU 回退。<br><a href="https://github.com/shoval-dev/lens-bench/tree/gh-pages/evidence/spot-gpu/{key}">查看 13 组复测和故障回退记录 →</a></p>''', page)
page = page.replace(' · <a href="runs/preview-v2.html">上一版演示</a>', '')
(site / 'gpu-pr.html').write_bytes(page.encode())
