#!/usr/bin/env python3
"""Rigenera forma3d-standalone.html: index.html con src/app.js in linea e il WASM di Manifold incorporato.

La pagina pubblicata su claude.ai non può scaricare file con fetch dalla CDN (connect-src), quindi il WASM
(vendor/manifold-3.5.5.wasm, uguale a quello di manifold-3d@3.5.5 su npm) viaggia dentro la pagina in base64.
Uso: python3 tools/build-standalone.py
"""
import base64, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
html = (root / 'index.html').read_text()
js = (root / 'src' / 'app.js').read_text()
wasm = base64.b64encode((root / 'vendor' / 'manifold-3.5.5.wasm').read_bytes()).decode()
tag = '<script type="module" src="./src/app.js"></script>'
assert html.count(tag) == 1, 'tag dello script non trovato in index.html'
out = html.replace(tag, '<script>window.__F3WASM="' + wasm + '";</script>\n<script type="module">\n' + js.replace('</script>', '<\\/script>') + '\n</script>')
(root / 'forma3d-standalone.html').write_text(out)
print('forma3d-standalone.html', len(out) // 1024, 'KB')
