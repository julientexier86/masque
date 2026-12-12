"""Assemble masque.html (fichier unique, hors ligne). Usage : npm ci && python3 build.py"""
import pathlib, base64, re
root = pathlib.Path(__file__).parent
mod = root / 'node_modules'
def js(p): return '<script>\n' + p.read_text().replace('</script', '<\\/script') + '\n</script>\n'
libs = [mod / 'jszip/dist/jszip.min.js',
        mod / 'pdfjs-dist/legacy/build/pdf.worker.min.js',
        mod / 'pdfjs-dist/legacy/build/pdf.min.js'] + [root / 'src' / f for f in ('data.js', 'engine.js', 'files.js', 'ui.js')]
fonts = ''
for fam, slug, weights in [('Atkinson Hyperlegible', 'atkinson-hyperlegible', [400, 700]), ('Bricolage Grotesque', 'bricolage-grotesque', [700])]:
    d = mod / '@fontsource' / slug
    for w in weights:
        for block in re.findall(r'@font-face\s*{[^}]*}', (d / f'{w}.css').read_text()):
            m = re.search(r'files/([^)]*?-(latin|latin-ext)-\d+-normal\.woff2)', block)
            if not m: continue
            data = base64.b64encode((d / 'files' / m.group(1)).read_bytes()).decode()
            rng = re.search(r'unicode-range:[^;]*;', block)
            fonts += f"@font-face{{font-family:'{fam}';font-weight:{w};font-display:swap;src:url(data:font/woff2;base64,{data}) format('woff2');{rng.group(0) if rng else ''}}}\n"
html = (root / 'src/page.html').read_text().replace('/*FONTS*/', fonts).replace('/*SCRIPTS*/', ''.join(map(js, libs)))
(root / 'masque.html').write_text(html)
(root / 'index.html').write_text(html)  # page servie par GitHub Pages
print('masque.html', len(html))
