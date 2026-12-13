#!/usr/bin/env python3
"""OpenSyobonAction main.cpp/main.h -> JavaScript translator.

clang の JSON AST を使って、型に依存する C の意味論を JS に落とす:
  * int 同士の除算        -> idiv(a, b)       (0 方向への切り捨て)
  * double -> int の変換  -> Math.trunc(x)
  * 関数定義              -> function name(args)
  * ローカル変数宣言      -> let
それ以外のソーステキスト(コメント・改行・インデント含む)はそのまま残す。

usage: translate.py <parse_dir> <out_main_js>
  parse_dir には main.cpp / main.h(パース用に調整済み) / DxLib.h(スタブ) / ast.json がある前提
"""
import json, re, sys

sys.setrecursionlimit(100000)
parse_dir, out_js = sys.argv[1], sys.argv[2]
src = open(f'{parse_dir}/main.cpp', encoding='utf-8').read()
srcb = src.encode('utf-8')          # clang offsets are byte offsets
ast = json.load(open(f'{parse_dir}/ast.json'))

# ---- resolve elided "file" fields in document order --------------------
cur = [None]
def annotate(o):
    if isinstance(o, dict):
        if 'offset' in o:
            if 'file' in o:
                cur[0] = o['file']
            o['_f'] = cur[0]
        for v in o.values():
            annotate(v)
    elif isinstance(o, list):
        for v in o:
            annotate(v)
annotate(ast)

def L(loc):
    if 'expansionLoc' in loc:
        loc = loc['expansionLoc']
    return loc

def in_main(loc):
    loc = L(loc)
    return loc.get('_f', '') and loc['_f'].endswith('main.cpp')

def rbeg(n):
    return L(n['range']['begin'])['offset']

def rend(n):
    e = L(n['range']['end'])
    return e['offset'] + e['tokLen']

INT_T = re.compile(r'^(const )?(int|long|unsigned int|unsigned|short|char|byte|Uint32|unsigned char|bool)$')
def is_int(t):
    return bool(INT_T.match(t))

# edits: (offset, order, depth, kind, payload)
#   kind 'ins' : insert text at offset.  order 0 = closer, 2 = opener
#   kind 'rep' : replace [offset, end) with text (order 1)
edits = []
def wrap(n, depth, o, c):
    edits.append((rbeg(n), 2, depth, 'ins', o))
    edits.append((rend(n), 0, -depth, 'ins', c))
def rep(s, e, text):
    edits.append((s, 1, 0, 'rep', (e, text)))

REMOVE = {'main', 'wait2', 'rand', 'deinit', 'setcolor', 'setc0', 'setc1', 'drawpixel',
          'drawline', 'drawrect', 'fillrect', 'drawarc', 'fillarc', 'FillScreen',
          'loadimage', 'drawimage', 'str', 'setfont', 'ot', 'bgmchange'}
ASYNC = {'rpaint', 'Mainprogram'}
removed = []
warnings = []

def visit(n, depth):
    if not isinstance(n, dict):
        return
    k = n.get('kind')
    rng = n.get('range')
    here = rng and 'begin' in rng and 'offset' in L(rng['begin']) and in_main(rng['begin'])

    if k == 'FunctionDecl' and here and n.get('inner') and any(c.get('kind') == 'CompoundStmt' for c in n['inner']):
        name = n['name']
        if name in REMOVE:
            removed.append(name)
            rep(rbeg(n), rend(n), f'/* {name}() は dxlib.js 側に実装 */')
            return
        params = [c['name'] for c in n['inner'] if c.get('kind') == 'ParmVarDecl']
        body = [c for c in n['inner'] if c.get('kind') == 'CompoundStmt'][0]
        kw = 'async function' if name in ASYNC else 'function'
        rep(rbeg(n), rbeg(body), f'{kw} {name}({", ".join(params)})\n')
    elif k == 'DeclStmt' and here:
        vds = [c for c in n.get('inner', []) if c.get('kind') == 'VarDecl']
        first = vds[0]
        rep(rbeg(n), first['loc']['offset'], 'let ')
        for vd in vds:
            nm_end = vd['loc']['offset'] + vd['loc']['tokLen']
            t = vd['type']['qualType']
            init = [c for c in vd.get('inner', [])]
            if '[' in t:   # array with initializer list (stagedatex)
                il = init[0]
                s, e = rbeg(il), rend(il)
                rep(nm_end, s, ' = mkstage(')
                # braces -> brackets (outside // comments)
                i = s
                while i < e:
                    ch = srcb[i:i+1]
                    if srcb[i:i+2] == b'//':
                        i = srcb.index(b'\n', i)
                        continue
                    if ch == b'{':
                        rep(i, i+1, '[')
                    elif ch == b'}':
                        rep(i, i+1, ']')
                    i += 1
                edits.append((e, 0, -10**6, 'ins', ')'))
                return
            if not init:
                edits.append((nm_end, 0, 0, 'ins', ' = 0'))
    elif k == 'BinaryOperator' and here and n['opcode'] == '/' and is_int(n['type']['qualType']):
        a, b = n['inner']
        edits.append((rbeg(a), 2, depth, 'ins', 'idiv('))
        rep(rend(a), rbeg(b), ', ')
        edits.append((rend(b), 0, -depth, 'ins', ')'))
    elif k == 'ImplicitCastExpr' and here and n.get('castKind') == 'FloatingToIntegral':
        wrap(n, depth, 'Math.trunc(', ')')
    elif k == 'CStyleCastExpr' and here and n.get('castKind') == 'FloatingToIntegral':
        wrap(n['inner'][0], depth + 1, 'Math.trunc(', ')')
    elif k == 'CompoundAssignOperator' and here:
        if n['opcode'] == '/=' or ('computeResultType' in n and not is_int(n['computeResultType']['qualType'])):
            warnings.append(f"compound assign {n['opcode']} at byte {rbeg(n)}")
    for c in n.get('inner', []) or []:
        visit(c, depth + 1)

visit(ast, 0)

# ---- apply edits ---------------------------------------------------------
edits.sort(key=lambda e: (e[0], e[1], e[2]))
out = []
pos = 0
for off, order, depth, kind, payload in edits:
    if off < pos:
        # inside a replaced region -> drop
        continue
    out.append(srcb[pos:off].decode('utf-8'))
    pos = off
    if kind == 'ins':
        out.append(payload)
    else:
        e, text = payload
        out.append(text)
        pos = e
out.append(srcb[pos:].decode('utf-8'))
js = ''.join(out)

# ---- textual leftovers -----------------------------------------------------
js = js.replace('#include "main.h"\n', '')
js = re.sub(r'\(int\)\s*', '', js)
js = js.replace('long (GetNowCount())', '(GetNowCount())')
js = re.sub(r"\bint \(", "(", js)
js = js.replace('long(GetNowCount())', '(GetNowCount())')
js = re.sub(r'(?<!function )\bWaitKey\(\)', 'await WaitKey()', js)
js = re.sub(r'(?<!function )\brpaint\(\);', 'await rpaint();', js)

# ---- main.h -> globals ----------------------------------------------------
h = open(f'{parse_dir}/main.h', encoding='utf-8').read()
TYPES = {
    'int': 'i32', 'long': 'num', 'double': 'f64', 'byte': 'u8', 'string': 'str', 'Uint32': 'num',
    'SDL_Surface *': 'ptr', 'Mix_Music *': 'ptr', 'Mix_Chunk *': 'ptr',
}
glines = []
for line in h.split('\n'):
    s = line.strip()
    m = re.match(r'const int (\w+) = (\d+);', s)
    if m:
        glines.append(f'const {m.group(1)} = {m.group(2)};')
        continue
    if s.startswith('//') or not s:
        glines.append(line)
        continue
    glines.append('//' + line if not s.startswith('#') else '// ' + s)
# Declarations may span lines: parse statements separately.
decls = []
body = re.sub(r'//[^\n]*', '', h)
body = re.sub(r'#[^\n]*', '', body)
for stmt in body.split(';'):
    st = ' '.join(stmt.split())
    if not st or '(' in st or st.startswith('using') or st.startswith('const'):
        continue
    m = re.match(r'^(SDL_Surface \*|Mix_Music \*|Mix_Chunk \*|int|long|double|byte|string|Uint32)\s*(.*)$', st)
    if not m:
        warnings.append('main.h skip: ' + st)
        continue
    ty, rest = TYPES[m.group(1)], m.group(2)
    for d in [x.strip() for x in rest.split(',')]:
        dm = re.match(r'^\*?\s*(\w+)((?:\[\w+\])*)\s*(?:=\s*(.+))?$', d)
        name, dims, init = dm.group(1), dm.group(2), dm.group(3)
        dims = re.findall(r'\[(\w+)\]', dims)
        if not dims:
            v = init if init is not None else ({'str': '""', 'ptr': 'null'}.get(ty, '0'))
            decls.append(f'let {name} = {v};')
        else:
            decls.append(f'let {name} = carray("{ty}", {", ".join(dims)});')
header = '''// ==========================================================================
//  main.h  (グローバル変数)  ※ tools/translate.py で自動生成
// ==========================================================================
'''
consts = [l for l in glines if l.startswith('const ')]
main_js = (header + '\n'.join(consts) + '\n\n' + '\n'.join(decls) +
           '\n\n// ==========================================================================\n'
           '//  main.cpp  ※ tools/translate.py で自動生成 (整数除算→idiv, double→int→Math.trunc)\n'
           '// ==========================================================================\n' + js)
open(out_js, 'w', encoding='utf-8').write(main_js)
print('removed:', sorted(set(removed)))
print('warnings:', *warnings, sep='\n  ')
