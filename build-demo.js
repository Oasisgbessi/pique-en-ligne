/* Construit demo.html : une seule page, jouable hors ligne contre 3 bots (sans serveur). */
const fs = require('fs');
const path = require('path');
const read = p => fs.readFileSync(path.join(__dirname, p), 'utf8');
let html = read('public/index.html');
const inline = (src, file) => { html = html.replace(`<script src="${src}"></script>`, () => `<script>\n${read(file)}\n</script>`); };
html = html.replace('<script src="/socket.io/socket.io.js"></script>', '<script>window.PIQUE_LOCAL = true;</script>');
inline('/shared/engine.js', 'shared/engine.js');
inline('/shared/table.js', 'shared/table.js');
inline('cards.js', 'public/cards.js');
inline('app.js', 'public/app.js');
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${read('public/style.css')}\n</style>`);
fs.writeFileSync(path.join(__dirname, 'demo.html'), html);
console.log('demo.html prêt (' + Math.round(html.length / 1024) + ' Ko)');
