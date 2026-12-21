/* Cartes : vraies images (Vectorized Playing Cards de Chris Aguilar, licence LGPL, dossier cartes/). */
(function (root) {
  const R = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
  const file = c => (R[+c.slice(1)] || c.slice(1)) + c[0];
  const base = root.PIQUE_CARDS_BASE || 'cartes/';
  const face = c => `<img src="${base}${file(c)}.svg" alt="" draggable="false">`;
  const back = () => `<img src="${base}Red_Back.svg" alt="" draggable="false">`;
  const PATH = {
    H: 'M0 9C-3 5-10 1-10-4C-10-9-3-10 0-5C3-10 10-9 10-4C10 1 3 5 0 9Z',
    D: 'M0-10Q3.5-4.5 7.5 0Q3.5 4.5 0 10Q-3.5 4.5-7.5 0Q-3.5-4.5 0-10Z',
    S: 'M0-10C3-5 10-2 10 3C10 8 4 9 1 5.5C1.4 8 2.6 9.3 4.5 10L-4.5 10C-2.6 9.3-1.4 8-1 5.5C-4 9-10 8-10 3C-10-2-3-5 0-10Z',
    C: 'M-1 1.5C-1.5 6.5-2.7 8.9-4.5 10L4.5 10C2.7 8.9 1.5 6.5 1 1.5C2 5.2 9.5 6.5 9.5 0.7C9.5-3.8 4.2-4.8 2.4-2.2C5.2-4.6 4.6-10 0-10C-4.6-10-5.2-4.6-2.4-2.2C-4.2-4.8-9.5-3.8-9.5 0.7C-9.5 6.5-2 5.2-1 1.5Z'
  };
  const icon = (s, size) => `<svg viewBox="-11 -11 22 22" width="${size || 18}" height="${size || 18}" aria-hidden="true"><path d="${PATH[s]}" fill="currentColor"/></svg>`;
  const preload = () => ['S', 'H', 'D', 'C'].forEach(s => { for (let r = 2; r <= 14; r++) { const i = new Image(); i.src = base + file(s + r) + '.svg'; } });
  root.PiqueCards = { face, back, icon, preload };
})(typeof self !== 'undefined' ? self : this);
