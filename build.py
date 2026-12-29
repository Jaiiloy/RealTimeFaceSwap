"""Build a static, browser-only distribution for Vercel."""
from pathlib import Path
from shutil import copyfile

import prepare  # Verify bundled assets and extract the pinned runtime.

base = Path(__file__).resolve().parent
out = base / 'dist'
(out / 'vendor').mkdir(parents=True, exist_ok=True)
for name in ('face.task', 'hair.task', 'LICENSE', 'vision_bundle.mjs',
             'vision_wasm_internal.js', 'vision_wasm_internal.wasm',
             'vision_wasm_nosimd_internal.js', 'vision_wasm_nosimd_internal.wasm'):
    copyfile(prepare.root / name, out / 'vendor' / name)
for name in ('app.js', 'foreground.js', 'neural.js', 'track.js', 'mesh.js', 'style.css', 'obs.css', 'obs.html', 'obs.js'):
    copyfile(base / 'web' / name, out / name)
html = (base / 'web/index.html').read_text(encoding='utf-8')
html = html.replace('<html lang="en">', '<html lang="en" data-hosted>')
(out / 'index.html').write_text(html, encoding='utf-8')
