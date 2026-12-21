/* Dessin des cartes en SVG (52 faces + dos). */
(function (root) {
  const RED = '#c4162f', BLACK = '#16181d', GOLD = '#d9a62e', BLUE = '#1f3f86', SKIN = '#f2d4b0', IVORY = '#fffdf7';
  const PATH = {
    H: 'M0 9C-3 5-10 1-10-4C-10-9-3-10 0-5C3-10 10-9 10-4C10 1 3 5 0 9Z',
    D: 'M0-10Q3.5-4.5 7.5 0Q3.5 4.5 0 10Q-3.5 4.5-7.5 0Q-3.5-4.5 0-10Z',
    S: 'M0-10C3-5 10-2 10 3C10 8 4 9 1 5.5C1.4 8 2.6 9.3 4.5 10L-4.5 10C-2.6 9.3-1.4 8-1 5.5C-4 9-10 8-10 3C-10-2-3-5 0-10Z',
    C: 'M-1 1.5C-1.5 6.5-2.7 8.9-4.5 10L4.5 10C2.7 8.9 1.5 6.5 1 1.5C2 5.2 9.5 6.5 9.5 0.7C9.5-3.8 4.2-4.8 2.4-2.2C5.2-4.6 4.6-10 0-10C-4.6-10-5.2-4.6-2.4-2.2C-4.2-4.8-9.5-3.8-9.5 0.7C-9.5 6.5-2 5.2-1 1.5Z'
  };
  const color = s => (s === 'H' || s === 'D') ? RED : BLACK;
  const pip = (s, x, y, sc, flip) =>
    `<path d="${PATH[s]}" fill="${color(s)}" transform="translate(${x} ${y}) scale(${sc})${flip ? ' rotate(180)' : ''}"/>`;
  const LABEL = { 11: 'V', 12: 'D', 13: 'R', 14: 'A' };

  const L = 31, R = 69, CX = 50;
  const LAYOUT = {
    2: [[CX, 30], [CX, 110]],
    3: [[CX, 30], [CX, 70], [CX, 110]],
    4: [[L, 30], [R, 30], [L, 110], [R, 110]],
    5: [[L, 30], [R, 30], [CX, 70], [L, 110], [R, 110]],
    6: [[L, 30], [R, 30], [L, 70], [R, 70], [L, 110], [R, 110]],
    7: [[L, 30], [R, 30], [CX, 50], [L, 70], [R, 70], [L, 110], [R, 110]],
    8: [[L, 30], [R, 30], [CX, 50], [L, 70], [R, 70], [CX, 90], [L, 110], [R, 110]],
    9: [[L, 28], [R, 28], [L, 55], [R, 55], [CX, 70], [L, 85], [R, 85], [L, 112], [R, 112]],
    10: [[L, 28], [R, 28], [CX, 43], [L, 56], [R, 56], [L, 84], [R, 84], [CX, 97], [L, 112], [R, 112]]
  };

  function corner(s, r) {
    const t = LABEL[r] || r;
    const fs = String(t).length > 1 ? 14 : 17;
    return `<g><text x="10.5" y="21" text-anchor="middle" font-family="'Playfair Display',Georgia,serif" font-weight="800" font-size="${fs}" fill="${color(s)}" letter-spacing="-1">${t}</text>${pip(s, 10.5, 31, 0.5)}</g>`;
  }

  /* Figures : moitié haute, recopiée tête-bêche. */
  function figure(s, r) {
    const robe = s === 'H' || s === 'D' ? RED : BLUE;
    const trim = s === 'H' || s === 'D' ? BLUE : RED;
    let hat = '', face = '', extra = '';
    if (r === 13) {
      hat = `<path d="M40 30L40 19L44.5 24L50 16L55.5 24L60 19L60 30Z" fill="${GOLD}" stroke="#7a5a12" stroke-width=".8"/><circle cx="50" cy="16" r="1.8" fill="${RED}"/><rect x="40" y="27.5" width="20" height="3" fill="#b8861b"/>`;
      face = `<path d="M43 39Q50 52 57 39Q57 45 50 48Q43 45 43 39Z" fill="#e9e3d6" stroke="#8d8573" stroke-width=".6"/>`;
      extra = `<path d="M66 70L64 36" stroke="#7a5a12" stroke-width="2"/><path d="M64 36l-2.5-4h5z" fill="${GOLD}"/>`;
    } else if (r === 12) {
      hat = `<path d="M41 29Q50 17 59 29Z" fill="${GOLD}" stroke="#7a5a12" stroke-width=".8"/><circle cx="45" cy="25" r="1.1" fill="${RED}"/><circle cx="50" cy="22" r="1.3" fill="${BLUE}"/><circle cx="55" cy="25" r="1.1" fill="${RED}"/>`;
      face = `<path d="M41 31Q38 44 42 50L44 36Z M59 31Q62 44 58 50L56 36Z" fill="#3b2516"/>`;
      extra = `<circle cx="33" cy="52" r="4" fill="${trim}"/><path d="M33 48q2-6 6-6" stroke="#2f6b3b" stroke-width="1.4" fill="none"/>`;
    } else {
      hat = `<path d="M40 30Q40 19 50 19Q61 19 62 28L66 27Q64 31 60 30Z" fill="${trim}" stroke="${BLACK}" stroke-width=".6"/><path d="M58 21q10-6 9 5" stroke="${GOLD}" stroke-width="1.6" fill="none"/>`;
      face = `<path d="M42 31Q41 40 44 43M58 31Q59 40 56 43" stroke="#6b3f1f" stroke-width="2" fill="none"/>`;
      extra = `<path d="M34 70L36 40" stroke="#9aa4b4" stroke-width="2.2"/><path d="M31 46h10" stroke="${GOLD}" stroke-width="2"/>`;
    }
    const half = `
      <path d="M26 70Q27 52 41 48L59 48Q73 52 74 70Z" fill="${robe}"/>
      <path d="M41 48L50 70L59 48Z" fill="${IVORY}"/>
      <path d="M44 48L50 62L56 48" fill="none" stroke="${GOLD}" stroke-width="1.6"/>
      <path d="M26 70Q28 58 36 53L38 70Z" fill="${trim}" opacity=".85"/>
      <path d="M74 70Q72 58 64 53L62 70Z" fill="${trim}" opacity=".85"/>
      <circle cx="50" cy="38" r="9" fill="${SKIN}" stroke="#a8774e" stroke-width=".6"/>
      <circle cx="46.8" cy="37" r=".9" fill="${BLACK}"/><circle cx="53.2" cy="37" r=".9" fill="${BLACK}"/>
      <path d="M48 42.5q2 1.2 4 0" stroke="#a03b2b" stroke-width=".9" fill="none"/>
      ${face}${hat}${extra}
      ${pip(s, 30, 30, 0.42)}`;
    return `<rect x="17" y="15" width="66" height="110" rx="3" fill="${s === 'H' || s === 'D' ? '#fbeee6' : '#eef0f6'}" stroke="${color(s)}" stroke-width="1"/>
      <clipPath id="fc${s}${r}"><rect x="17" y="15" width="66" height="110" rx="3"/></clipPath>
      <g clip-path="url(#fc${s}${r})">${half}<g transform="rotate(180 50 70)">${half}</g></g>
      <path d="M17 70H83" stroke="${color(s)}" stroke-width=".7"/>`;
  }

  function ace(s) {
    if (s === 'S') {
      return `<circle cx="50" cy="70" r="31" fill="none" stroke="${GOLD}" stroke-width="1.4"/>
        <circle cx="50" cy="70" r="27" fill="none" stroke="${BLACK}" stroke-width=".6" stroke-dasharray="1.5 2"/>
        ${pip('S', 50, 69, 2.15)}
        <path d="M44 66q6-8 12 0" stroke="${GOLD}" stroke-width="1.2" fill="none"/>
        <text x="50" y="114" text-anchor="middle" font-family="'Playfair Display',Georgia,serif" font-style="italic" font-size="9" fill="${BLACK}">Pique</text>`;
    }
    return pip(s, 50, 70, 2.1);
  }

  const cache = {};
  function face(card) {
    if (cache[card]) return cache[card];
    const s = card[0], r = +card.slice(1);
    let body = '';
    if (r === 14) body = ace(s);
    else if (r >= 11) body = figure(s, r);
    else body = LAYOUT[r].map(([x, y]) => pip(s, x, y, 0.85, y > 72)).join('');
    const svg = `<svg viewBox="0 0 100 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x=".6" y=".6" width="98.8" height="138.8" rx="8" fill="${IVORY}" stroke="#cfc8b8" stroke-width="1.2"/>
      ${body}${corner(s, r)}<g transform="rotate(180 50 70)">${corner(s, r)}</g></svg>`;
    return (cache[card] = svg);
  }

  function back() {
    if (cache.back) return cache.back;
    let lines = '';
    for (let i = -140; i < 240; i += 9) {
      lines += `<path d="M${i} 0l140 140M${i + 140} 0l-140 140" />`;
    }
    return (cache.back = `<svg viewBox="0 0 100 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x=".6" y=".6" width="98.8" height="138.8" rx="8" fill="#5c0f1d" stroke="#2a0710" stroke-width="1.2"/>
      <clipPath id="bk"><rect x="7" y="7" width="86" height="126" rx="4"/></clipPath>
      <rect x="7" y="7" width="86" height="126" rx="4" fill="#7d1626"/>
      <g clip-path="url(#bk)" stroke="#a3283c" stroke-width="1.1">${lines}</g>
      <rect x="7" y="7" width="86" height="126" rx="4" fill="none" stroke="${GOLD}" stroke-width="1.2"/>
      <ellipse cx="50" cy="70" rx="19" ry="25" fill="#5c0f1d" stroke="${GOLD}" stroke-width="1.4"/>
      <path d="${PATH.S}" fill="${GOLD}" transform="translate(50 69) scale(1.15)"/></svg>`);
  }

  function suitIcon(s, size) {
    return `<svg viewBox="-11 -11 22 22" width="${size || 16}" height="${size || 16}" aria-hidden="true"><path d="${PATH[s]}" fill="currentColor"/></svg>`;
  }

  root.PiqueCards = { face, back, suitIcon, color };
})(typeof self !== 'undefined' ? self : this);
