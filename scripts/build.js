const esbuild = require('esbuild'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'dist'), nm = path.join(root, 'node_modules');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
esbuild.buildSync({ entryPoints: [path.join(root, 'src/ui/app.js')], bundle: true, splitting: true, format: 'esm', outdir: out, minify: true, target: 'chrome140', external: ['*.woff2'], logLevel: 'error' });
esbuild.buildSync({ entryPoints: [path.join(nm, 'pdfjs-dist/build/pdf.worker.mjs')], bundle: true, format: 'esm', outfile: path.join(out, 'pdf.worker.js'), minify: true, target: 'chrome140', logLevel: 'error' });
for (const f of ['index.html', 'app.css']) fs.copyFileSync(path.join(root, 'src/ui', f), path.join(out, f));
for (const [a, b] of [['standard_fonts', 'fonts'], ['cmaps', 'cmaps'], ['wasm', 'wasm']]) fs.cpSync(path.join(nm, 'pdfjs-dist', a), path.join(out, b), { recursive: true });
fs.mkdirSync(path.join(out, 'text'));
for (const f of fs.readdirSync(path.join(nm, '@fontsource/carlito/files'))) if (/-latin(-ext)?-.*woff2$/.test(f)) fs.copyFileSync(path.join(nm, '@fontsource/carlito/files', f), path.join(out, 'text', f));
