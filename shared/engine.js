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
     Sans la couleur demandée, on doit piquer si on a du pique (et surmonter si possible). */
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
    /* plus de la couleur : on doit piquer si on a du pique, et surmonter si on peut */
    if (!spades.length) return hand.slice();
    return up.length ? up : spades;
  }
  /* Faute d'une carte : null, ou { kind: 'renonce' | 'surm', ... } */
  function faultOf(hand, trick, card) {
    if (!trick.length || legalPlays(hand, trick).includes(card)) return null;
    const lead = suitOf(trick[0].card);
    if (suitOf(card) !== lead && hand.some(c => suitOf(c) === lead)) return { kind: 'renonce', lead };
    const top = topSpade(trick);
    if (suitOf(card) !== 'S') { const sp = hand.filter(c => suitOf(c) === 'S').sort((a, b) => rankOf(b) - rankOf(a)); return { kind: 'coupe', lead, top: 0, higher: sp[0] }; }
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

  function heuristicBid(hand, ctx) {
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

  function heuristicPlay(hand, trick, bid, won, ctx) {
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


  /* ---------- Bots experts : simulation Monte-Carlo ---------- */
  const SI = { S: 0, H: 1, D: 2, C: 3 }, SL = ['S', 'H', 'D', 'C'];
  const toI = c => SI[c[0]] * 16 + +c.slice(1);
  const toS = n => SL[n >> 4] + (n & 15);
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const MC = { lambda: 0.1, budget: 16, minW: 8, maxW: 400, bidBudget: 16 };

  function legalI(hand, trick) {
    if (!trick.length) return hand;
    const L = trick[0].c >> 4;
    let top = 0;
    for (const t of trick) if ((t.c >> 4) === 0 && (t.c & 15) > top) top = t.c & 15;
    const f = [], up = [], sp = [];
    for (const c of hand) {
      if ((c >> 4) === L) f.push(c);
      if ((c >> 4) === 0) { sp.push(c); if ((c & 15) > top) up.push(c); }
    }
    if (f.length) return L === 0 ? (up.length ? up : f) : f;
    if (!sp.length) return hand;
    return up.length ? up : sp;
  }
  function beats(c, best) { // c bat-il la carte best ?
    const s = c >> 4, b = best >> 4;
    if (s === b) return (c & 15) > (best & 15);
    return s === 0;
  }
  const pw = c => ((c >> 4) === 0 ? 100 : 0) + (c & 15);

  /* Politique rapide utilisée dans les simulations (information complète du monde tiré). */
  function safeWin(c, trick, H, seatsAfter) {
    const t = trick.concat([{ s: -1, c }]);
    let best = t[0].c;
    for (let i = 1; i < t.length; i++) if (beats(t[i].c, best)) best = t[i].c;
    if (best !== c) return false;
    for (const s of seatsAfter) {
      for (const x of legalI(H[s], t)) if (beats(x, c)) return false;
    }
    return true;
  }
  function fastPlay(H, s, trick, need) {
    const hand = H[s], legal = legalI(hand, trick);
    if (legal.length === 1) return legal[0];
    const after = [];
    for (let i = 1; i <= 3 - trick.length; i++) after.push((s + i) % 4);
    let best = -1;
    if (trick.length) { best = trick[0].c; for (let i = 1; i < trick.length; i++) if (beats(trick[i].c, best)) best = trick[i].c; }
    let safeLow = -1, low = -1, lHigh = -1, wHigh = -1, wLow = -1;
    for (const c of legal) {
      if (low < 0 || pw(c) < pw(low)) low = c;
      const wins = best < 0 ? true : beats(c, best);
      if (wins) {
        if (wLow < 0 || pw(c) < pw(wLow)) wLow = c;
        if (wHigh < 0 || pw(c) > pw(wHigh)) wHigh = c;
        if ((safeLow < 0 || pw(c) < pw(safeLow)) && safeWin(c, trick, H, after)) safeLow = c;
      }
      if (!(wins && (best >= 0 ? true : safeWin(c, trick, H, after)))) { if (lHigh < 0 || pw(c) > pw(lHigh)) lHigh = c; }
    }
    if (need > 0) return safeLow >= 0 ? safeLow : low;
    if (lHigh >= 0) return lHigh;
    return after.length ? wLow : wHigh;
  }
  function winnerI(trick) {
    let b = trick[0];
    for (let i = 1; i < trick.length; i++) if (beats(trick[i].c, b.c)) b = trick[i];
    return b.s;
  }
  /* Termine la main dans un monde complet ; renvoie les plis faits. */
  function rollout(hands, trick, leader, bids, won) {
    const H = hands.map(h => h.slice()), W = won.slice();
    let t = trick.slice(), lead = leader;
    while (true) {
      while (t.length < 4) {
        const s = (lead + t.length) % 4, h = H[s];
        if (!h.length) return W;
        const c = fastPlay(H, s, t, bids[s] - W[s]);
        h.splice(h.indexOf(c), 1);
        t.push({ s, c });
      }
      const w = winnerI(t); W[w]++; lead = w; t = [];
      if (!H[lead].length) return W;
    }
  }
  function shuffleI(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; } return a; }

  /* Tire une répartition des cartes inconnues compatible avec ce qu'on a observé. */
  function sampleWorld(unknown, opps, need, allow) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const cards = shuffleI(unknown.slice());
      // cartes les plus contraintes d'abord
      cards.sort((a, b) => opps.filter(o => allow(o, b)).length - opps.filter(o => allow(o, a)).length);
      const hands = {}, left = {};
      opps.forEach(o => { hands[o] = []; left[o] = need[o]; });
      let ok = true;
      for (const c of cards) {
        let tot = 0;
        for (const o of opps) if (left[o] > 0 && (attempt === 5 || allow(o, c))) tot += left[o];
        if (!tot) { ok = false; break; }
        let r = Math.random() * tot;
        for (const o of opps) {
          if (left[o] > 0 && (attempt === 5 || allow(o, c))) { r -= left[o]; if (r <= 0) { hands[o].push(c); left[o]--; break; } }
        }
      }
      if (ok) return hands;
    }
    return null;
  }

  function mcPlay(hand, trick, bid, won, ctx) {
    const me = ctx.seat, bids = ctx.bids, W0 = ctx.won;
    if (me == null || !bids || bids.some(b => b == null) || !W0 || !Array.isArray(ctx.played)) return null;
    const H = hand.map(toI), T = trick.map(t => ({ s: t.seat, c: toI(t.card) }));
    let legal = legalI(H, T);
    if (legal.length === 1) return toS(legal[0]);
    // cartes équivalentes (consécutives d'une même couleur, sans carte dehors entre elles) : n'en tester qu'une
    const seen = new Set(H);
    const played = ctx.played;
    const playedCount = [0, 0, 0, 0];
    played.forEach(p => { seen.add(toI(p.card)); playedCount[p.seat]++; });
    T.forEach(t => seen.add(t.c));
    const unknown = [];
    for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) if (!seen.has(s * 16 + r)) unknown.push(s * 16 + r);
    // contraintes observées : manques de couleur et plafond à pique
    const voids = [{}, {}, {}, {}], capS = [15, 15, 15, 15];
    const all = played.map(p => ({ s: p.seat, c: toI(p.card) }));
    const inTrick = T.length && !(all.length >= T.length && all.slice(-T.length).every((p, i) => p.c === T[i].c)) ? T : [];
    const seq = all.concat(inTrick);
    for (let i = 0; i < seq.length; i += 4) {
      const ch = seq.slice(i, i + 4), L = ch[0].c >> 4;
      let top = (ch[0].c >> 4) === 0 ? ch[0].c & 15 : 0;
      for (let k = 1; k < ch.length; k++) {
        const p = ch[k], su = p.c >> 4, r = p.c & 15;
        if (su !== L) voids[p.s][L] = true;
        if (su !== 0 && su !== L) capS[p.s] = 0; // sans la couleur et sans piquer : plus de pique
        if (L === 0 && su !== 0) capS[p.s] = 0;
        if (top && su === 0 && r < top) capS[p.s] = Math.min(capS[p.s], top);
        if (su === 0 && r > top) top = r;
      }
    }
    const opps = [0, 1, 2, 3].filter(s => s !== me);
    const need = {};
    let total = 0;
    opps.forEach(o => { need[o] = 13 - playedCount[o] - (T.some(t => t.s === o) && !inTrick.length ? 0 : 0); });
    // corrige : les cartes du pli en cours sont déjà comptées dans played (table.js) ; sinon les retirer
    if (inTrick.length) inTrick.forEach(t => { need[t.s]--; });
    opps.forEach(o => { total += need[o]; });
    if (total !== unknown.length) return null;
    const allow = (o, c) => { const su = c >> 4; if (voids[o][su]) return false; if (su === 0 && (c & 15) > capS[o]) return false; return true; };
    const leader = T.length ? T[0].s : me;
    const score = new Float64Array(legal.length);
    const t0 = now();
    let w = 0;
    let per = 0;
    for (; w < MC.maxW; w++) {
      const el = now() - t0;
      if (w >= MC.minW && el + per > MC.budget) break;
      if (el > MC.budget * 1.4) break;
      if (w) per = el / w;
      const world = sampleWorld(unknown, opps, need, allow);
      if (!world) break;
      const hands = [[], [], [], []];
      opps.forEach(o => { hands[o] = world[o]; });
      for (let i = 0; i < legal.length; i++) {
        const c = legal[i];
        hands[me] = H.filter(x => x !== c);
        const t = T.concat([{ s: me, c }]);
        let res;
        if (t.length === 4) {
          const wn = winnerI(t), W = W0.slice(); W[wn]++;
          res = hands[wn].length ? rollout(hands, [], wn, bids, W) : W;
        } else res = rollout(hands, t, leader, bids, W0);
        const mine = scoreHand(bids[me], res[me]);
        let o = 0;
        for (const s of opps) o += scoreHand(bids[s], res[s]);
        score[i] += mine - MC.lambda * o / 3;
      }
    }
    if (w < 1) return null;
    let bi = 0;
    for (let i = 1; i < legal.length; i++) if (score[i] > score[bi] + 1e-9 || (Math.abs(score[i] - score[bi]) < 1e-9 && pw(legal[i]) < pw(legal[bi]))) bi = i;
    MC.lastW = w;
    return toS(legal[bi]);
  }

  function mcBid(hand, ctx) {
    const prev = ctx && Array.isArray(ctx.prevBids) ? ctx.prevBids.filter(x => x != null) : [];
    const pos = prev.length; // ma place dans l'ordre des annonces ; l'index 0 entame
    const H = hand.map(toI), mine = new Set(H);
    const unknown = [];
    for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) if (!mine.has(s * 16 + r)) unknown.push(s * 16 + r);
    const C = [2, 3, 4, 5, 6, 7, 8];
    const ev = new Float64Array(C.length);
    const t0 = now();
    let w = 0;
    let per = 0;
    for (; w < 200; w++) {
      const el = now() - t0;
      if (w >= MC.minW && el + per > MC.bidBudget) break;
      if (el > MC.bidBudget * 1.4) break;
      if (w) per = el / w;
      const cards = shuffleI(unknown.slice());
      const hands = [];
      let k = 0;
      for (let p = 0; p < 4; p++) { if (p === pos) hands.push(H.slice()); else { hands.push(cards.slice(k, k + 13)); k += 13; } }
      const ob = hands.map((h, p) => p === pos ? 0 : p < pos ? prev[p] : Math.max(MIN_BID, Math.min(MAX_BID, Math.round(0.78 * estimateTricks(h.map(toS)) + 1.25))));
      for (let i = 0; i < C.length; i++) {
        const b = ob.slice(); b[pos] = C[i];
        const fb = surmontage(b).bids;
        const res = rollout(hands, [], 0, fb, [0, 0, 0, 0]);
        ev[i] += scoreHand(fb[pos], res[pos]);
      }
    }
    let bi = 0;
    for (let i = 1; i < C.length; i++) if (ev[i] > ev[bi]) bi = i;
    return C[bi];
  }

  function botPlay(hand, trick, bid, won, ctx) {
    if (ctx && MC.on !== false) {
      try { const c = mcPlay(hand, trick, bid, won, ctx); if (c && hand.includes(c)) return c; } catch (e) { /* repli */ }
    }
    return heuristicPlay(hand, trick, bid, won, ctx);
  }
  function botBid(hand, ctx) {
    if (ctx && MC.bidOn) { try { return mcBid(hand, ctx); } catch (e) { /* repli */ } }
    return heuristicBid(hand, ctx);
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
    botBid, botPlay, botVote, estimateTricks, heuristicBid, heuristicPlay, MC
  };
});
