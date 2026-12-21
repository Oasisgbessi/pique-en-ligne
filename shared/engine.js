/* Moteur de règles du Pique — partagé entre le serveur et le navigateur.
   Une carte s'écrit "S14" : couleur (S pique, H cœur, D carreau, C trèfle) + valeur (2 à 14, 14 = As). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PiqueEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SUITS = ['S', 'H', 'D', 'C'];
  const SUIT_NAMES = { S: 'pique', H: 'cœur', D: 'carreau', C: 'trèfle' };
  const RANK_NAMES = { 11: 'V', 12: 'D', 13: 'R', 14: 'A' };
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
  function legalPlays(hand, trick) {
    if (!trick.length) return hand.slice();
    const lead = suitOf(trick[0].card);
    const f = hand.filter(c => suitOf(c) === lead);
    return f.length ? f : hand.slice();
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
  function botBid(hand) {
    const by = { S: [], H: [], D: [], C: [] };
    hand.forEach(c => by[suitOf(c)].push(rankOf(c)));
    let e = 0;
    const sp = by.S;
    sp.forEach(r => { if (r === 14 || r === 13) e += 1; else if (r === 12) e += 0.7; });
    if (sp.length > 3) e += (sp.length - 3) * 0.8;
    for (const s of ['H', 'D', 'C']) {
      const r = by[s];
      if (r.includes(14)) e += r.length >= 6 ? 0.6 : 1;
      if (r.includes(13) && r.length >= 2 && r.length <= 4) e += 0.6;
      if (sp.length >= 3 && r.length === 0) e += 0.8;
      else if (sp.length >= 3 && r.length === 1) e += 0.4;
    }
    return Math.max(MIN_BID, Math.min(MAX_BID, Math.round(e)));
  }

  const power = c => (suitOf(c) === 'S' ? 100 : 0) + rankOf(c);

  function botPlay(hand, trick, bid, won) {
    const legal = legalPlays(hand, trick).sort((a, b) => power(a) - power(b));
    const want = won < bid;
    if (!trick.length) {
      if (want) {
        const aces = legal.filter(c => rankOf(c) === 14 && suitOf(c) !== 'S');
        return aces[0] || legal[legal.length - 1];
      }
      const side = legal.filter(c => suitOf(c) !== 'S');
      return (side[0] || legal[0]);
    }
    const wins = c => trickWinner(trick.concat([{ seat: -1, card: c }])) === -1;
    if (want) {
      const w = legal.filter(wins);
      return w.length ? w[0] : legal[0];
    }
    const l = legal.filter(c => !wins(c));
    return l.length ? l[l.length - 1] : legal[0];
  }

  /* Un bot qui voit une déclaration de bolé fausse la dénonce 8 fois sur 10. */
  function botVote(revealedHand, rnd = Math.random) {
    if (boleReason(revealedHand)) return 'ok';
    return rnd() < 0.8 ? 'denonce' : 'ok';
  }

  return {
    SUITS, SUIT_NAMES, MIN_BID, MAX_BID,
    suitOf, rankOf, rankLabel, cardName, newDeck, shuffle, sortHand, deal,
    scoreHand, surmontage, boleReason, legalPlays, trickWinner,
    botBid, botPlay, botVote
  };
});
