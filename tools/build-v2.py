#!/usr/bin/env python3
"""Forma3D 2: unisce v2/src/*.js (in ordine di nome) in v2/app.js e crea forma3d2-standalone.html
(pagina unica con il JS in linea e il WASM di Manifold in base64, come tools/build-standalone.py).
Uso: python3 tools/build-v2.py
"""
import base64, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
v2 = root / 'v2'
js = '\n'.join(p.read_text() for p in sorted((v2 / 'src').glob('*.js')))
(v2 / 'app.js').write_text('/* file generato da tools/build-v2.py: modificare v2/src/*.js */\n' + js)
html = (v2 / 'index.html').read_text()
wasm = base64.b64encode((root / 'vendor' / 'manifold-3.5.5.wasm').read_bytes()).decode()
tag = '<script type="module" src="./app.js"></script>'
assert html.count(tag) == 1, 'tag dello script non trovato in v2/index.html'
out = html.replace(tag, '<script>window.__F3WASM="' + wasm + '";</script>\n<script type="module">\n' + js.replace('</script>', '<\\/script>') + '\n</script>')
(root / 'forma3d2-standalone.html').write_text(out)
print('v2/app.js', len(js) // 1024, 'KB · forma3d2-standalone.html', len(out) // 1024, 'KB')
