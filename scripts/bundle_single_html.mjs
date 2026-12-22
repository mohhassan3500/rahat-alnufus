import fs from 'fs';
import path from 'path';

const distDir = path.resolve('dist');
const htmlPath = path.join(distDir, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf-8');

const cssFiles = fs.readdirSync(path.join(distDir, 'assets')).filter(f => f.endsWith('.css'));
const jsFiles = fs.readdirSync(path.join(distDir, 'assets')).filter(f => f.endsWith('.js'));

let cssContent = '';
for (const f of cssFiles) {
  cssContent += fs.readFileSync(path.join(distDir, 'assets', f), 'utf-8') + '\n';
}

let jsContent = '';
for (const f of jsFiles) {
  jsContent += fs.readFileSync(path.join(distDir, 'assets', f), 'utf-8') + '\n';
}

// Remove external stylesheets
html = html.replace(/<link[^>]*rel=["']stylesheet["'][^>]*>/gi, '');
// Inject inline CSS
html = html.replace('</head>', `<style>\n${cssContent}\n</style>\n</head>`);

// Remove external module scripts
html = html.replace(/<script[^>]*src=["'][^"']*["'][^>]*><\/script>/gi, '');
// Inject inline JS
html = html.replace('</body>', `<script type="module">\n${jsContent}\n</script>\n</body>`);

const outPath = path.resolve('app.html');
fs.writeFileSync(outPath, html, 'utf-8');
console.log('Successfully generated app.html, size=', fs.statSync(outPath).size);
