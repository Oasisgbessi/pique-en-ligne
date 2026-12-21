/* Génère le jeu « circuit » : 52 cartes + dos, viewBox 0 0 240 336. */
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, 'public', 'cartes');
fs.mkdirSync(OUT, { recursive: true });
const BG = '#c9cac6', EDGE = '#7c7e79', TEX = '#b9bbb6', GREEN = '#3e8a5a', BLACK = '#151617', RED = '#e0141e';
const P = {
  H: 'M0 9C-3 5-10 1-10-4C-10-9-3-10 0-5C3-10 10-9 10-4C10 1 3 5 0 9Z',
  D: 'M0-10L7.5 0L0 10L-7.5 0Z',
  S: 'M0-10C3-5 10-2 10 3C10 8 4 9 1 5.5C1.4 8 2.6 9.3 4.5 10L-4.5 10C-2.6 9.3-1.4 8-1 5.5C-4 9-10 8-10 3C-10-2-3-5 0-10Z',
  C: 'M-1 1.5C-1.5 6.5-2.7 8.9-4.5 10L4.5 10C2.7 8.9 1.5 6.5 1 1.5C2 5.2 9.5 6.5 9.5 0.7C9.5-3.8 4.2-4.8 2.4-2.2C5.2-4.6 4.6-10 0-10C-4.6-10-5.2-4.6-2.4-2.2C-4.2-4.8-9.5-3.8-9.5 0.7C-9.5 6.5-2 5.2-1 1.5Z'
};
const col = s => (s === 'H' || s === 'D') ? RED : BLACK;
const pip = (s, x, y, k, flip) => `<path d="${P[s]}" fill="${col(s)}" transform="translate(${x} ${y}) scale(${k})${flip ? ' rotate(180)' : ''}"/>`;
const via = (x, y, c, r = 3.4) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${BG}" stroke="${GREEN}" stroke-width="1.3"/>`;
/* piste à 45° : vertical puis diagonale */
function trace(x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  if (Math.abs(dy) >= Math.abs(dx)) { const my = y2 - Math.sign(dy || 1) * Math.abs(dx); return `M${x1} ${y1}V${my}L${x2} ${y2}`; }
  const mx = x2 - Math.sign(dx) * Math.abs(dy); return `M${x1} ${y1}H${mx}L${x2} ${y2}`;
}
const tr = (d, c, w = 1.5, o = .8) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" opacity="${o}"/>`;

/* fond commun : carte grise, liseré, légère texture de pistes */
function chamfer(i) {
  const k = 22 - (i - 6) * 0.41;
  return `M${i + k} ${i}H${240 - i - k}L${240 - i} ${i + k}V${336 - i - k}L${240 - i - k} ${336 - i}H${i + k}L${i} ${336 - i - k}V${i + k}Z`;
}
function bus() {
  const lines = [6.5, 10, 13.5].map(i => tr(chamfer(i), GREEN, 1.1, .65)).join('');
  const pads = [[120, 10], [120, 326], [10, 168], [230, 168]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="${BG}" stroke="${GREEN}" stroke-width="1.2" opacity=".8"/>`).join('');
  return lines + pads;
}
function base(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 336">
<rect x="1.5" y="1.5" width="237" height="333" rx="15" fill="${BG}" stroke="${EDGE}" stroke-width="3"/>
${bus()}${inner}</svg>`;
}
const LAB = { 11: 'V', 12: 'D', 13: 'R', 14: 'A' };
function corner(s, r) {
  const t = LAB[r] || String(r);
  const g = `<text x="33" y="54" text-anchor="middle" font-family="'Arial Narrow',Arial,Helvetica,sans-serif" font-weight="700" font-size="${t.length > 1 ? 39 : 46}" letter-spacing="${t.length > 1 ? -3 : 0}" fill="${col(s)}">${t}</text>${pip(s, 33, 79, 1.2)}`;
  return `<g>${g}</g><g transform="rotate(180 120 168)">${g}</g>`;
}

const L = 82, R = 158, C = 120;
const LAYOUT = {
  2: [[C, 84], [C, 252]], 3: [[C, 84], [C, 168], [C, 252]],
  4: [[L, 84], [R, 84], [L, 252], [R, 252]], 5: [[L, 84], [R, 84], [C, 168], [L, 252], [R, 252]],
  6: [[L, 84], [R, 84], [L, 168], [R, 168], [L, 252], [R, 252]],
  7: [[L, 84], [R, 84], [C, 126], [L, 168], [R, 168], [L, 252], [R, 252]],
  8: [[L, 84], [R, 84], [C, 126], [L, 168], [R, 168], [C, 210], [L, 252], [R, 252]],
  9: [[L, 80], [R, 80], [L, 136], [R, 136], [C, 168], [L, 200], [R, 200], [L, 256], [R, 256]],
  10: [[L, 80], [R, 80], [C, 108], [L, 136], [R, 136], [L, 200], [R, 200], [C, 228], [L, 256], [R, 256]]
};

function numberCard(s, r) {
  const pts = LAYOUT[r], c = col(s);
  let d = [];
  for (let i = 0; i < pts.length - 1; i++) d.push(trace(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
  /* bus vers les bords haut et bas */
  const top = pts[0], bot = pts[pts.length - 1];
  d.push(`M${top[0]} ${top[1]}V40`, `M${bot[0]} ${bot[1]}V296`);
  const vias = via(top[0], 36, c) + via(bot[0], 300, c);
  return base(d.map(x => tr(x, GREEN)).join('') + vias + pts.map(([x, y]) => pip(s, x, y, 1.75, y > 170)).join('') + corner(s, r));
}

function ace(s) {
  const c = col(s);
  const ends = [[120, 40], [196, 92], [196, 244], [120, 296], [44, 244], [44, 92]];
  const d = ends.map(([x, y]) => trace(120, 168, x, y));
  return base(`<circle cx="120" cy="168" r="66" fill="none" stroke="${GREEN}" stroke-width="1.2" stroke-dasharray="3 7" opacity=".7"/>`
    + d.map(x => tr(x, GREEN, 1.4, .7)).join('') + ends.map(([x, y]) => via(x, y, c, 5)).join('')
    + `<circle cx="120" cy="168" r="54" fill="${BG}" stroke="${c}" stroke-width="2.5"/>` + pip(s, 120, 166, 4.1) + corner(s, 14));
}

function chip(s, r) {
  const c = col(s), letter = LAB[r];
  const x0 = 64, y0 = 96, w = 112, h = 144;
  let pins = '', d = [];
  for (let i = 0; i < 6; i++) {
    const y = y0 + 16 + i * 22.4;
    pins += `<rect x="${x0 - 12}" y="${y - 3.5}" width="12" height="7" fill="#7d7f7b"/><rect x="${x0 + w}" y="${y - 3.5}" width="12" height="7" fill="#7d7f7b"/>`;
    if (i % 2 === 0) { d.push(trace(x0 - 12, y, 26, y + (i < 3 ? -14 : 14))); d.push(trace(x0 + w + 12, y, 214, y + (i < 3 ? -14 : 14))); }
  }
  const vv = d.map(p => { const m = p.match(/L([\d.]+) ([\d.]+)$/); return m ? via(+m[1], +m[2], c, 3.5) : ''; }).join('');
  const tb = [tr(trace(120, y0, 120, 40), GREEN), tr(trace(120, y0 + h, 120, 296), GREEN), via(120, 36, c), via(120, 300, c)].join('');
  const body = `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="7" fill="${c}"/>
<path d="M${120 - 11} ${y0}a11 11 0 0 0 22 0" fill="${BG}" opacity=".9"/>
<circle cx="${x0 + 14}" cy="${y0 + 22}" r="4" fill="${BG}" opacity=".55"/>
<rect x="${x0 + 8}" y="${y0 + 8}" width="${w - 16}" height="${h - 16}" rx="4" fill="none" stroke="${BG}" stroke-width="1.2" opacity=".35"/>
<text x="120" y="${y0 + 98}" text-anchor="middle" font-family="'Arial Narrow',Arial,Helvetica,sans-serif" font-weight="700" font-size="64" fill="${BG}">${letter}</text>
<path d="${P[s]}" fill="${BG}" transform="translate(120 ${y0 + 120}) scale(1.05)"/>
<text x="120" y="${y0 + h - 6}" text-anchor="middle" font-family="'Courier New',monospace" font-size="9" fill="${BG}" opacity=".6">PQ-${r}${s}</text>`;
  return base(d.map(p => tr(p, GREEN)).join('') + vv + tb + pins + body + corner(s, r));
}

function back() {
  let d = [], v = '';
  const rows = [52, 86, 120, 216, 250, 284], cols = [36, 72, 168, 204];
  rows.forEach((y, i) => { d.push(`M26 ${y}H${i % 2 ? 90 : 64}L${i % 2 ? 104 : 78} ${y + (y < 168 ? 14 : -14)}`); d.push(`M214 ${y}H${i % 2 ? 150 : 176}L${i % 2 ? 136 : 162} ${y + (y < 168 ? 14 : -14)}`); });
  cols.forEach(x => { d.push(`M${x} 26V40`, `M${x} 310V296`); v += via(x, 44, GREEN, 3) + via(x, 292, GREEN, 3); });
  d.push('M120 26V110', 'M120 310V226', 'M26 168H62', 'M214 168H178');
  rows.forEach((y, i) => { const e = i % 2 ? 104 : 78; v += via(e, y + (y < 168 ? 14 : -14), GREEN, 3) + via(240 - e, y + (y < 168 ? 14 : -14), GREEN, 3); });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 336">
<rect x="1.5" y="1.5" width="237" height="333" rx="15" fill="${BG}" stroke="${EDGE}" stroke-width="3"/>
${bus()}
${d.map(x => tr(x, GREEN, 1.4, .75)).join('')}${v}
<rect x="62" y="110" width="116" height="116" rx="10" fill="${BLACK}"/>
<rect x="72" y="120" width="96" height="96" rx="6" fill="none" stroke="${BG}" stroke-width="1.2" opacity=".4"/>
<path d="${P.S}" fill="${BG}" transform="translate(120 168) scale(3)"/></svg>`;
}

const FN = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
for (const s of ['S', 'H', 'D', 'C']) for (let r = 2; r <= 14; r++) {
  const svg = r === 14 ? ace(s) : r >= 11 ? chip(s, r) : numberCard(s, r);
  fs.writeFileSync(path.join(OUT, (FN[r] || r) + s + '.svg'), svg);
}
fs.writeFileSync(path.join(OUT, 'Red_Back.svg'), back());
console.log('53 fichiers écrits dans', OUT);
