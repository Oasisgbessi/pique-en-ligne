/* Moteur de règles du Pique — partagé entre le serveur et le navigateur.
   Une carte s'écrit "S14" : couleur (S pique, H cœur, D carreau, C trèfle) + valeur (2 à 14, 14 = As). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PiqueEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SUITS = ['S', 'H', 'D', 'C'];
  const SUIT_NAMES = { S: 'pique', H: 'cœur', D: 'carreau', C: 'trèfle' };
  const RANK_NAMES = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
  const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 };
  const MIN_BID = 2;
  const MAX_BID = 13;

  const suitOf = c => c[0];
  const rankOf = c => +c.slice(1);
  const rankLabel = r => RANK_NAMES[r] || String(r);
  const cardName = c => rankLabel(rankOf(c)) + ' de ' + SUIT_NAMES[suitOf(c)];

  function newDeck() {
    const d = [];
    for (const s of SUITS) for (let r = 2; r <= 14; r++) d.push(s + r);
    return d;
  }
  function shuffle(a, rnd = Math.random) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function sortHand(h) {
    return h.slice().sort((a, b) => SUIT_ORDER[suitOf(a)] - SUIT_ORDER[suitOf(b)] || rankOf(b) - rankOf(a));
  }
  function deal(rnd) {
    const d = shuffle(newDeck(), rnd);
    return [0, 1, 2, 3].map(i => sortHand(d.slice(i * 13, i * 13 + 13)));
  }

  /* Points d'une main : annonce n, plis faits t.
     t < n → -10n ; n ≤ t ≤ 2n → 10n + t ; t > 2n → -10n */
  function scoreHand(bid, tricks) {
    if (tricks < bid || tricks > 2 * bid) return -10 * bid;
    return 10 * bid + tricks;
  }

  /* Surmontage : tant qu'il reste au moins 4 plis en l'air sur 13, tout le monde +1. */
  function surmontage(bids) {
    let total = bids.reduce((a, b) => a + b, 0);
    let k = 0;
    while (13 - total >= 4) { k++; total += 4; }
    return { k, bids: bids.map(b => b + k) };
  }

  /* Main bolée : 7 cartes ou plus d'une même famille, ou aucun pique. Renvoie la raison, ou null. */
  function boleReason(hand) {
    const n = { S: 0, H: 0, D: 0, C: 0 };
    hand.forEach(c => n[suitOf(c)]++);
    if (n.S === 0) return 'aucun pique';
    for (const s of SUITS) if (n[s] >= 7) return n[s] + ' cartes à ' + SUIT_NAMES[s];
    return null;
  }

  /* On doit fournir la couleur demandée si on peut. Pique jouable dès le premier pli. */
  /* Fournir la couleur demandée si on peut. Surmontage à pique obligatoire : dès qu'un pique est déjà
     dans le pli (entame ou coupe), qui joue pique doit jouer plus fort que le plus fort posé s'il le peut.
     Sans la couleur demandée, on n'est pas obligé de couper. */
  const topSpade = trick => Math.max(0, ...trick.filter(t => suitOf(t.card) === 'S').map(t => rankOf(t.card)));
  function legalPlays(hand, trick) {
    if (!trick.length) return hand.slice();
    const lead = suitOf(trick[0].card);
    const f = hand.filter(c => suitOf(c) === lead);
    const top = topSpade(trick);
    const spades = hand.filter(c => suitOf(c) === 'S');
    const up = top ? spades.filter(c => rankOf(c) > top) : spades;
    if (f.length) {
      if (lead === 'S') return up.length ? up : f;
      return f;
    }
    if (!top || !up.length) return hand.slice();
    return hand.filter(c => suitOf(c) !== 'S').concat(up);
  }
  /* Faute d'une carte : null, ou { kind: 'renonce' | 'surm', ... } */
  function faultOf(hand, trick, card) {
    if (!trick.length || legalPlays(hand, trick).includes(card)) return null;
    const lead = suitOf(trick[0].card);
    if (suitOf(card) !== lead && hand.some(c => suitOf(c) === lead)) return { kind: 'renonce', lead };
    const top = topSpade(trick);
    const up = hand.filter(c => suitOf(c) === 'S' && rankOf(c) > top).sort((a, b) => rankOf(b) - rankOf(a));
    return { kind: 'surm', lead, top, higher: up[0] };
  }

  function trickWinner(trick) {
    let best = trick[0];
    for (const p of trick.slice(1)) {
      const s = suitOf(p.card), bs = suitOf(best.card);
      if (s === bs && rankOf(p.card) > rankOf(best.card)) best = p;
      else if (s === 'S' && bs !== 'S') best = p;
    }
    return best.seat;
  }

  /* ---------- Bots ---------- */
  const P = { want: 0.55, sure: 0.9, margin: 1, rnd: 0.03, bias: 0, sd: 1.25 };
  const power = c => (suitOf(c) === 'S' ? 100 : 0) + rankOf(c);
  const bySuit = h => { const o = { S: [], H: [], D: [], C: [] }; h.forEach(c => o[suitOf(c)].push(rankOf(c))); return o; };

  /* Estimation du nombre de plis d'une main. */
  function estimateTricks(hand) {
    const b = bySuit(hand);
    const sp = b.S.slice().sort((x, y) => y - x), n = sp.length;
    let e = 0, used = 0;
    if (sp.includes(14)) { e += 1; used++; }
    if (sp.includes(13)) { e += n >= 2 ? 0.95 : 0.55; used++; }
    if (sp.includes(12)) { e += n >= 3 ? 0.8 : 0.35; used++; }
    if (sp.includes(11) && n >= 4) { e += 0.5; used++; }
    if (n > 3) e += (n - 3) * 0.85;
    let spare = Math.max(0, n - Math.max(used, 3) + (n >= 2 ? 1 : 0));
    for (const s of ['H', 'D', 'C']) {
      const r = b[s], L = r.length;
      if (r.includes(14)) e += L <= 4 ? 0.95 : L <= 6 ? 0.7 : 0.4;
      if (r.includes(13) && L >= 2 && L <= 4) e += r.includes(14) ? 0.8 : 0.6;
      if (r.includes(12) && L >= 3 && L <= 4 && (r.includes(14) || r.includes(13))) e += 0.35;
      const ruffs = L === 0 ? 1.6 : L === 1 ? 0.8 : L === 2 ? 0.25 : 0;
      const take = Math.min(spare, ruffs);
      e += take * 0.75; spare -= take;
    }
    return e;
  }

  /* Distribution approximative des plis faits autour de l'estimation. */
  function trickDist(e) {
    const sd = P.sd, p = [];
    let t = 0;
    for (let k = 0; k <= 13; k++) { const v = Math.exp(-((k - e) ** 2) / (2 * sd * sd)); p.push(v); t += v; }
    return p.map(v => v / t);
  }

  function botBid(hand, ctx) {
    const e = 0.78 * estimateTricks(hand) + 1.25 + P.bias; // calibré sur des parties simulées
    const dist = trickDist(e);
    const prev = ctx && Array.isArray(ctx.prevBids) ? ctx.prevBids.filter(x => x != null) : [];
    let best = MIN_BID, bestEv = -Infinity;
    for (let n = MIN_BID; n <= MAX_BID; n++) {
      // annonces supposées des joueurs qui n'ont pas encore parlé : environ 3
      const others = prev.concat(Array(Math.max(0, 3 - prev.length)).fill(3));
      const k = surmontage([n].concat(others)).k;
      const f = n + k;
      let ev = 0;
      for (let t = 0; t <= 13; t++) ev += dist[t] * scoreHand(f, t);
      if (ev > bestEv) { bestEv = ev; best = n; }
    }
    return best;
  }

  /* Ce que le bot sait de la main en cours. */
  function knowledge(hand, trick, ctx) {
    const seen = new Set(hand);
    const played = ctx && Array.isArray(ctx.played) ? ctx.played : [];
    played.forEach(p => seen.add(p.card));
    trick.forEach(p => seen.add(p.card));
    const out = { S: [], H: [], D: [], C: [] };
    for (const s of SUITS) for (let r = 2; r <= 14; r++) if (!seen.has(s + r)) out[s].push(r);
    const voids = {};
    const all = played.length ? played : trick;
    for (let i = 0; i < all.length; i += 4) {
      const chunk = all.slice(i, i + 4), lead = suitOf(chunk[0].card);
      chunk.forEach(p => { if (suitOf(p.card) !== lead) { (voids[p.seat] = voids[p.seat] || {})[lead] = true; } });
    }
    return { out, voids };
  }

  const isMaster = (c, K) => !K.out[suitOf(c)].some(r => r > rankOf(c));

  /* Chance que la carte c gagne le pli si on la pose maintenant. */
  function winChance(c, trick, K, after) {
    const t = trick.concat([{ seat: -1, card: c }]);
    if (trickWinner(t) !== -1) return 0;
    if (!after.length) return 1;
    const lead = suitOf(t[0].card), s = suitOf(c);
    const higher = K.out[s].filter(r => r > rankOf(c)).length;
    const spOut = K.out.S.length, leadOut = K.out[lead].length;
    let pSafe = 1;
    for (const seat of after) {
      const v = (K.voids[seat] || {});
      let pBeat;
      if (s === 'S') {
        pBeat = v.S ? 0 : Math.min(0.85, higher * 0.3);
        if (lead !== 'S' && !v.S && !v[lead] && leadOut >= after.length * 2) pBeat *= 0.4;
      } else {
        const pVoid = v[lead] ? 1 : leadOut === 0 ? 1 : leadOut <= after.length ? 0.45 : leadOut <= 4 ? 0.2 : 0.07;
        const pTrump = v.S || !spOut ? 0 : pVoid * 0.85;
        const pHigh = v[lead] ? 0 : Math.min(0.85, higher * 0.3);
        pBeat = 1 - (1 - pTrump) * (1 - pHigh);
      }
      pSafe *= 1 - pBeat;
    }
    return pSafe;
  }

  function botPlay(hand, trick, bid, won, ctx) {
    const legal = legalPlays(hand, trick).sort((a, b) => power(a) - power(b));
    if (legal.length === 1) return legal[0];
    if (Math.random() < P.rnd) return legal[Math.floor(Math.random() * legal.length)];
    const K = knowledge(hand, trick, ctx);
    const seat = ctx && ctx.seat != null ? ctx.seat : null;
    const nAfter = 3 - trick.length;
    const after = [];
    for (let i = 1; i <= nAfter; i++) after.push(seat != null ? (seat + trick.length + i) % 4 : -10 - i);
    // si on ne connaît pas sa place, les sièges fictifs n'ont pas de manques connus
    const left = hand.length;
    const need = bid - won, cap = 2 * bid - won;
    const masters = hand.filter(c => isMaster(c, K) && (suitOf(c) === 'S' || !K.out.S.length)).length;
    let mode;
    if (need > left) mode = 'spoil';
    else if (need > 0) mode = 'want';
    else if (cap <= 0) mode = 'avoid';
    else mode = masters + P.margin >= cap ? 'avoid' : 'neutral';

    const chances = legal.map(c => ({ c, w: winChance(c, trick, K, after) }));
    const cheapest = arr => arr.slice().sort((a, b) => power(a.c) - power(b.c))[0];
    const priciest = arr => arr.slice().sort((a, b) => power(b.c) - power(a.c))[0];
    const b = bySuit(hand);

    if (!trick.length) {
      const side = legal.filter(c => suitOf(c) !== 'S');
      if (mode === 'want' || mode === 'spoil') {
        const spMine = b.S.length, spOut = K.out.S.length;
        const topSp = legal.filter(c => suitOf(c) === 'S' && isMaster(c, K));
        if (topSp.length && spMine >= spOut && spOut > 0) return priciest(topSp.map(c => ({ c }))).c;
        const safeMasters = side.filter(c => isMaster(c, K) && K.out[suitOf(c)].length >= 2);
        if (safeMasters.length) return priciest(safeMasters.map(c => ({ c }))).c;
        if (topSp.length && need >= left - 1) return topSp[0];
        // créer une coupe : entamer un singleton si on a des piques
        if (b.S.length >= 2) {
          const single = side.filter(c => b[suitOf(c)].length === 1 && !isMaster(c, K));
          if (single.length) return single[0];
        }
        const pool = side.length ? side : legal;
        return pool.slice().sort((x, y) => b[suitOf(y)].length - b[suitOf(x)].length || rankOf(x) - rankOf(y))[0];
      }
      // ne pas vouloir de pli : entamer bas là où beaucoup de cartes plus hautes sont dehors
      const pool = (side.length ? side : legal).map(c => ({ c, higher: K.out[suitOf(c)].filter(r => r > rankOf(c)).length }));
      pool.sort((x, y) => y.higher - x.higher || rankOf(x.c) - rankOf(y.c));
      if (mode === 'neutral') {
        const sure = chances.filter(x => x.w >= 0.95 && suitOf(x.c) !== 'S');
        if (sure.length && masters < cap) return cheapest(sure).c;
      }
      return pool[0].c;
    }

    const winners = chances.filter(x => x.w > 0);
    const losers = chances.filter(x => x.w === 0);
    const lead = suitOf(trick[0].card);
    const following = suitOf(legal[0]) === lead && legal.every(c => suitOf(c) === lead);

    if (mode === 'want') {
      const good = winners.filter(x => x.w >= (need >= left ? 0.15 : P.want));
      if (good.length) return cheapest(good).c;
      if (losers.length) {
        if (following) return cheapest(losers).c;
        // défausse : la plus petite carte de la couleur la plus courte, hors maîtresses et hors piques
        const disc = losers.filter(x => suitOf(x.c) !== 'S' && !isMaster(x.c, K));
        const pool = disc.length ? disc : losers;
        return pool.slice().sort((x, y) => b[suitOf(x.c)].length - b[suitOf(y.c)].length || rankOf(x.c) - rankOf(y.c))[0].c;
      }
      return cheapest(winners).c;
    }

    if (mode === 'spoil' && seat != null && ctx.bids && ctx.won) {
      const w = trickWinner(trick);
      const wb = ctx.bids[w], ww = ctx.won[w];
      if (wb != null && ww < wb && winners.length) return cheapest(winners).c; // l'empêcher d'avancer
    }

    if (mode === 'neutral') {
      const sure = winners.filter(x => x.w >= P.sure);
      if (sure.length) return cheapest(sure).c;
    }
    // éviter le pli : la plus haute carte qui perd, sinon jeter gros si on est dernier
    if (losers.length) return priciest(losers).c;
    if (!after.length) return priciest(chances).c;
    return chances.slice().sort((x, y) => x.w - y.w || power(x.c) - power(y.c))[0].c;
  }

  /* Un bot qui voit une déclaration de bolé fausse la dénonce 8 fois sur 10. */
  function botVote(revealedHand, rnd = Math.random) {
    if (boleReason(revealedHand)) return 'ok';
    return rnd() < 0.8 ? 'denonce' : 'ok';
  }

  return {
    SUITS, SUIT_NAMES, MIN_BID, MAX_BID,
    suitOf, rankOf, rankLabel, cardName, faultOf, newDeck, shuffle, sortHand, deal,
    scoreHand, surmontage, boleReason, legalPlays, trickWinner,
    botBid, botPlay, botVote, estimateTricks
  };
});
