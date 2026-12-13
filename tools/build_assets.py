#!/usr/bin/env python3
"""res/ SE/ BGM/ を base64 で js/assets.js に埋め込む (file:// で直接開けるように)。
フォントは main.cpp 内の文字列で使う文字だけにサブセット化する (pyftsubset)。
usage: build_assets.py <OpenSyobonAction dir> <out assets.js>"""
import base64, glob, json, os, re, subprocess, sys, tempfile
root, out = sys.argv[1], sys.argv[2]
assets = {}
def add(name, typ, path):
    assets[name] = {'type': typ, 'data': base64.b64encode(open(path, 'rb').read()).decode()}
for p in sorted(glob.glob(f'{root}/res/*.PNG')):
    add('res/' + os.path.basename(p), 'image', p)
for d in ('SE', 'BGM'):
    for p in sorted(glob.glob(f'{root}/{d}/*.ogg')):
        add(f'{d}/' + os.path.basename(p), 'audio', p)
src = open(f'{root}/main.cpp', encoding='utf-8').read()
chars = set(''.join(re.findall(r'"((?:[^"\\\n]|\\.)*)"', src))) | {chr(c) for c in range(0x20, 0x7f)}
with tempfile.TemporaryDirectory() as td:
    open(f'{td}/chars.txt', 'w', encoding='utf-8').write(''.join(sorted(chars)))
    subprocess.run(['pyftsubset', f'{root}/res/sazanami-gothic.ttf', f'--text-file={td}/chars.txt',
                    f'--output-file={td}/font.ttf', '--no-hinting'], check=True, capture_output=True)
    add('res/sazanami-gothic.ttf', 'font', f'{td}/font.ttf')
with open(out, 'w', encoding='utf-8') as f:
    f.write('// 自動生成: tools/build_assets.py (OpenSyobonAction の res/ SE/ BGM/ を埋め込み)\n')
    f.write('window.SYOBON_ASSETS = {\n')
    for k, v in assets.items():
        f.write(f'  {json.dumps(k)}: {{ type: {json.dumps(v["type"])}, data: "{v["data"]}" }},\n')
    f.write('};\n')
print(out, os.path.getsize(out))
