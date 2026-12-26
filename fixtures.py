"""Recreate the benchmark fixtures from a local clone: python fixtures.py ../lens-bench"""
import json
import re
import subprocess
import sys
from pathlib import Path

site = Path(__file__).resolve().parent
base = 'acf1510bf7773b54cdc80e9a75913db7cd4389d6'
js = '03cafe28b32b68bd839c4d5bc0e13e184c5679f7'
full = '2f93439b1afaf0b8c661a73c2267da5f96e5b33e'
lenses = ['viltrox-af-35mm-f1-2-lab', 'sony-fe-12-24mm-f2-8-gm']


def git(*args):
    return subprocess.check_output(['git', '-C', sys.argv[1], *args])


def get(path, ref=base):
    return git('show', f'{ref}:{path}')


def write(path, content):
    p = site / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(content.encode('utf-8') if isinstance(content, str) else content)


write('.nojekyll', '')
write('LICENSE', get('LICENSE'))
for name in ['tools/spot-simd.c', 'tools/build-spot-simd.mjs']:
    write('runs/' + full[:7] + '/' + name, get(name, full))
for name in git('ls-tree', '-r', '--name-only', base, 'js', 'fonts').decode().splitlines():
    if name not in ('js/app.js', 'js/optics.js'):
        assert get(name) == get(name, js) == get(name, full)
        write('runs/' + name, get(name))

# Only the two test lenses are served; no modifications to either prescription.
index = get('data/index.js').decode().split('index:', 1)[1]
entries, end = json.JSONDecoder().raw_decode(index)
subset = [item for item in entries if item['id'] in lenses]
assert len(subset) == len(lenses)
write('runs/data/index.js', 'window.LENSDB={index:' + json.dumps(subset, ensure_ascii=False) + index[end:])
for lens in lenses:
    name = f'data/lenses/{lens}.json'
    assert get(name) == get(name, js) == get(name, full)
    write('runs/' + name, get(name))
    if any(e.get('fc') and e['id'] == lens for e in subset):
        name = f'data/focus/{lens}.json'
        write('runs/' + name, get(name))

# No external counter, payment images or other requests outside this site. The
# application scripts are copied verbatim, not bundled or instrumented.
for ref in (base, js, full):
    short = ref[:7]
    html = get('index.html', ref).decode()
    html = html.replace('<script defer src="https://events.vercount.one/js"></script>', '')
    html = re.sub(r'<picture>.*?</picture>|<img src="img/[^>]+>', '', html)
    html = html.replace('<head>', '<head><meta name="robots" content="noindex">')
    assert not re.search(r'<script[^>]+src="https?://', html)
    for script in ('js/app.js', 'js/optics.js'):
        html = html.replace(f'src="{script}"', f'src="{short}/{script}"')
        write(f'runs/{short}/{script}', get(script, ref))
    if ref == full:
        write(f'runs/{short}/js/spot-simd.wasm', get('js/spot-simd.wasm', ref))
    write(f'runs/{short}.html', html)
write('revisions.js', 'const revisions = ' + json.dumps([base, js, full]) + ';\n')
