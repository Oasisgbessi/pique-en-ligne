/* Interface du Pique en ligne. */
{
  const E = window.PiqueEngine, C = window.PiqueCards;
  const app = document.getElementById('app');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* stockage indisponible */ } }
  };
  let clientId = store.get('pq_id');
  if (!clientId) { clientId = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('pq_id', clientId); }
  let name = store.get('pq_name') || '';
  let lobby = [], st = null, tEnd = 0, tTotal = 1, bEnd = 0, prevTrick = 0, sheet = false, backArmed = false, hello = false;

  /* ---------- transport : serveur en ligne ou démo dans le navigateur ---------- */
  let tx;
  if (window.PIQUE_LOCAL) {
    const h = {};
    const fire = (e, d) => setTimeout(() => (h[e] || []).forEach(f => f(d == null ? d : JSON.parse(JSON.stringify(d)))), 0);
    const hub = new window.PiqueTable.Hub({ send: (c, e, d) => fire(e, d), broadcast: (e, d) => fire(e, d) });
    tx = { on: (e, f) => (h[e] || (h[e] = [])).push(f), emit: (e, d) => setTimeout(() => hub.handle('local', e, d), 0) };
  } else {
    const sock = window.io();
    tx = { on: (e, f) => sock.on(e, f), emit: (e, d) => sock.emit(e, d) };
    sock.on('connect', () => { if (name) tx.emit('hello', { clientId, name }); });
    sock.on('disconnect', () => toast('Connexion perdue, reconnexion…'));
  }
  const act = a => tx.emit('act', a);

  tx.on('lobby', l => { lobby = l; if (!st) render(); });
  tx.on('state', s => {
    st = s;
    if (s) {
      tEnd = performance.now() + s.remaining; tTotal = Math.max(1, s.remaining);
      if (s.bole && !s.bole.result) bEnd = performance.now() + s.bole.remaining;
    }
    render();
  });
  tx.on('toast', m => toast(m));

  let toastT;
  function toast(m) {
    const t = document.getElementById('toast');
    t.textContent = m; t.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600);
  }

  function render() {
    if (!name) return renderWelcome();
    if (!st) return renderLobby();
    renderTable();
  }

  /* ---------- accueil ---------- */
  const FAN = ['S14', 'H13', 'C12', 'D11', 'S10'];
  const fanHTML = () => FAN.map((c, i) => `<div class="card" style="transform:rotate(${(i - 2) * 11}deg) translateY(${Math.abs(i - 2) * 6}px)">${C.face(c)}</div>`).join('');

  const RULES = `
    <div class="rules">
      <div class="rule"><h3>Chacun pour soi</h3><p>Quatre joueurs, pas d'équipe. Le pique est l'atout et peut sortir dès le premier pli, pour vider le jeu des autres.</p></div>
      <div class="rule"><h3>Annonce et surmontage</h3><p>On annonce au moins 2 plis. S'il reste 4 plis ou plus en l'air sur 13, tout le monde monte d'un pli, jusqu'à ce qu'il en reste moins de 4.</p></div>
      <div class="rule"><h3>Jeu bolé</h3><p>7 cartes d'une même famille, ou aucun pique : tu peux déclarer bolé. Tes cartes s'affichent, et si personne ne verse contre toi, on redistribue.</p></div>
      <div class="rule"><h3>Verser contre un tricheur</h3><p>Si un bolé est faux et qu'un joueur verse, le tricheur perd 10 fois son annonce (20 s'il n'a pas annoncé). Les autres prennent 10 fois la leur.</p></div>
      <div class="rule"><h3>Le barème, annonce de 2</h3>
        <div class="scale">
          ${[[1, -20], [2, 22], [3, 23], [4, 24], [5, -20]].map(([t, p]) => `<div><span>${t} pli${t > 1 ? 's' : ''}</span><i class="${p < 0 ? 'neg' : ''}" style="width:${Math.abs(p) / 24 * 100}%"></i><b>${p > 0 ? '+' : ''}${p}</b></div>`).join('')}
        </div></div>
      <div class="rule"><h3>Fin de partie</h3><p>La partie s'arrête dès qu'un joueur atteint la limite de la table. En cas d'égalité en tête, on joue une main de plus.</p></div>
    </div>`;

  function renderWelcome() {
    app.innerHTML = `<div class="page"><section class="band"><div class="wrap hero">
      <div><h1>Pique</h1>
        <p class="lead">Quatre tables, chacun pour soi. Des bots prennent les places vides, et l'arbitre veille sur les jeux bolés.</p>
        <form class="join" id="hello"><input id="pseudo" maxlength="18" autocomplete="nickname" placeholder="Ton pseudo" value="${esc(name)}" aria-label="Ton pseudo"><button class="main">Entrer au salon</button></form>
      </div>
      <div class="fan">${fanHTML()}</div>
    </div></section>
    <section class="band"><div class="wrap"><h2>Les règles de la maison</h2>${RULES}</div></section></div>`;
    setTimeout(() => { const p = document.getElementById('pseudo'); if (p && matchMedia('(min-width:700px)').matches) p.focus(); }, 0);
  }

  /* ---------- salon ---------- */
  function renderLobby() {
    if (!hello) { hello = true; tx.emit('hello', { clientId, name }); }
    const phaseTxt = t => t.phase === 'waiting' ? (t.humans ? 'En attente du lancement' : 'Table libre') : t.phase === 'gameOver' ? 'Partie terminée' : 'Partie en cours';
    app.innerHTML = `<div class="page"><section class="band"><div class="wrap">
      <div class="lobbyhead"><div><h1>Le salon</h1><p class="who">Tu joues sous le nom de <b>${esc(name)}</b></p></div>
        <button id="rename">Changer de pseudo</button></div>
      <div class="tables">${lobby.map(t => `
        <article class="tbl"><h2>${esc(t.name)}</h2>
          <div class="oval"><div class="lim"><div>${t.limit}<small>points</small></div></div>
            ${t.seats.map((s, i) => `<span class="chipseat s${i} ${s ? (s.bot ? '' : 'h') : 'e'}">${s ? esc(s.name) + (s.bot ? ' · bot' : '') : 'libre'}</span>`).join('')}
          </div>
          <p class="st">${phaseTxt(t)} · <b>${t.humans}</b> joueur${t.humans > 1 ? 's' : ''}</p>
          <button class="main" data-join="${t.id}" ${t.seats.every(s => s && !s.bot) ? 'disabled' : ''}>${t.phase === 'waiting' || t.phase === 'gameOver' ? 'S\'asseoir' : 'Prendre la place d\'un bot'}</button>
        </article>`).join('')}
      </div></div></section>
      <section class="band"><div class="wrap"><h2>Les règles de la maison</h2>${RULES}</div></section></div>`;
  }

  /* ---------- table ---------- */
  const P = ['b', 'l', 't', 'r'];
  function renderTable() {
    const s = st, me = s.mySeat;
    const rel = j => (j - me + 4) % 4;
    const at = r => (me + r) % 4;
    const nm = j => s.seats[j] ? esc(s.seats[j].name) : '?';
    const inPlay = ['bidding', 'playing'].includes(s.phase);
    const bidOf = j => s.finalBids ? s.finalBids[j] : s.bids[j];

    const seat = j => {
      const p = s.seats[j];
      const pos = 'pos-' + P[rel(j)];
      if (!p) return `<div class="seat empty ${pos}"><div class="nm">Place libre</div><small>un bot la prendra</small></div>`;
      const turn = inPlay && s.turn === j;
      const b = bidOf(j);
      const tags = [p.bot ? 'bot' : '', j === s.host ? 'hôte' : '', j === s.dealer && s.phase !== 'waiting' ? 'donne' : ''].filter(Boolean);
      return `<div class="seat ${pos} ${turn ? 'turn' : ''} ${s.trickWinner === j ? 'win' : ''}">
        <div class="nm">${nm(j)}${j === me ? ' (toi)' : ''}</div>
        <div class="tags">${tags.map(t => `<i>${t}</i>`).join('')}</div>
        <div class="sc">${s.scores[j]}</div>
        <div class="bp">${b != null ? `Annonce <b>${b}</b>${s.finalBids && s.surmK ? `<small>(+${s.surmK})</small>` : ''} · Plis <b>${s.won[j]}</b>` : (s.phase === 'bidding' ? 'Réfléchit…' : '&nbsp;')}</div>
        ${turn && !p.bot ? '<div class="tbar"><i></i></div>' : ''}
      </div>`;
    };

    let mid = '';
    if (s.phase === 'waiting') {
      const host = s.host === me;
      mid = host ? `<div class="msg"><h3>Prêt à jouer ?</h3><p>Choisis la limite. Les places libres iront aux bots.</p>
        <div class="limits">${[100, 150, 300].map(v => `<button class="${s.limit === v ? 'on' : ''}" data-limit="${v}">${v}</button>`).join('')}
          <input id="lim" type="number" inputmode="numeric" min="20" max="2000" placeholder="Autre" aria-label="Autre limite" value="${[100, 150, 300].includes(s.limit) ? '' : s.limit}"></div>
        <button class="main" id="start">Lancer la partie</button></div>`
        : `<div class="msg"><h3>En attente</h3><p>${nm(s.host)} lance la partie. Objectif : ${s.limit} points.</p></div>`;
    } else if (s.phase === 'bidding') {
      const sum = s.bids.reduce((a, b) => a + (b || 0), 0);
      mid = `<div class="msg"><h3>Annonces</h3><p>${s.turn === me ? 'À toi d\'annoncer' : nm(s.turn) + ' annonce…'}</p><p>Total annoncé : ${sum} sur 13</p></div>`;
    } else if (s.phase === 'surmontage') {
      const sum = s.bids.reduce((a, b) => a + b, 0);
      mid = `<div class="surm"><b>Surmontage</b><span>${13 - sum} plis en l'air : tout le monde +${s.surmK}</span></div>`;
    } else if (['playing', 'trickEnd'].includes(s.phase)) {
      if (!s.trick.length) prevTrick = 0;
      mid = `<div class="trick">${s.trick.map((t, i) => `<div class="tc at-${P[rel(t.seat)]} ${i >= prevTrick ? 'in' : ''} ${s.trickWinner === t.seat ? 'best' : ''}"><div class="card">${C.face(t.card)}</div></div>`).join('')}
</div>`;
      prevTrick = s.trick.length;
    } else if (s.phase === 'gameOver') {
      mid = `<div class="msg"><h3>Partie terminée</h3></div>`;
    }

    const myTurnPlay = s.phase === 'playing' && s.turn === me;
    const actions = [];
    if (s.phase === 'bidding' && s.turn === me) {
      actions.push(`<div class="bidgrid"><span class="lab">Ton annonce (combien de plis ?)</span>${[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(v => `<button data-bid="${v}">${v}</button>`).join('')}</div>`);
    }
    if (myTurnPlay) actions.push(`<div class="yourturn">À toi de jouer</div>`);
    if (s.canBole && s.phase !== 'bole') actions.push(`<button class="bole" id="bole">Déclarer bolé</button>`);

    const legal = new Set(s.legal);
    const hand = s.hand.map(c => `<button class="card ${myTurnPlay ? (legal.has(c) ? 'ok' : 'dim') : ''}" data-card="${c}" aria-label="${E.cardName(c)}">${C.face(c)}</button>`).join('');

    app.innerHTML = `<div class="game">
      <header class="bar"><button id="back">${backArmed ? 'Quitter ? Un bot jouera' : 'Salon'}</button>
        <div class="ttl"><b>${esc(s.name)}</b><span>Objectif ${s.limit} points${s.tiebreak ? ' · départage' : ''}</span></div>
        <button id="sheet">Scores</button></header>
      <main class="felt">${[1, 2, 3].map(r => seat(at(r))).join('')}<div class="mid">${mid}</div><div class="log">${['playing', 'trickEnd'].includes(s.phase) ? 'Pli ' + Math.min(13, s.tricksPlayed + 1) + ' sur 13 · ' : ''}${esc(s.log[s.log.length - 1] || '')}</div></main>
      <section class="me">${seat(me).replace('pos-b', '')}${actions.join('')}</section>
      <div class="hand ${myTurnPlay ? 'mine' : ''}" id="hand">${hand}</div>
      ${modal()}
    </div>`;
    layoutHand();
  }

  function modal() {
    const s = st, me = s.mySeat;
    const nm = j => s.seats[j] ? esc(s.seats[j].name) : '?';
    if (sheet) return `<div class="veil" data-close="1"><div class="box"><h2>Feuille de scores</h2>${sheetTable()}<div class="btns"><button id="closesheet">Fermer</button></div></div></div>`;
    if ((s.phase === 'bole' || s.phase === 'boleResult') && s.bole) {
      const b = s.bole, dn = nm(b.seat);
      let body = '';
      if (b.result === 'accepte') body = `<p class="verdict">Personne n'a versé contre ${dn}. La main est annulée, on redistribue.</p>`;
      else if (b.result === 'valable') body = `<p class="verdict">L'arbitre a vérifié : le jeu est bien bolé (${esc(b.reason)}). Pas de pénalité, on redistribue.</p>`;
      else if (b.result === 'triche') body = `<p class="verdict bad">Triche ! ${dn} n'avait pas de jeu bolé. ${dn} perd ${-b.penalty[b.seat]} points, les autres prennent leur annonce.</p>
        <div class="votes">${b.penalty.map((p, j) => `<span class="${p < 0 ? 'd' : ''}">${nm(j)} ${p > 0 ? '+' : ''}${p}</span>`).join('')}</div>`;
      else if (b.seat === me) body = `<p>Les autres examinent tes cartes. Si personne ne verse contre toi, on redistribue.</p><div class="tbar"><i class="bb"></i></div>`;
      else if (!b.votes[me]) body = `<p>Regarde bien ses cartes. Le jeu est-il vraiment bolé : 7 cartes d'une même famille, ou aucun pique ?</p>
        <div class="tbar"><i class="bb"></i></div>
        <div class="btns"><button id="vok">Valider</button><button class="main" id="vno">Verser contre ${dn}</button></div>`;
      else body = `<p>Tu as répondu. En attente des autres…</p><div class="tbar"><i class="bb"></i></div>`;
      const votes = b.result ? '' : `<div class="votes">${[0, 1, 2, 3].filter(j => j !== b.seat).map(j => `<span class="${b.votes[j] === 'denonce' ? 'd' : 'o'}">${nm(j)} : ${b.votes[j] === 'denonce' ? 'verse' : b.votes[j] ? 'valide' : '…'}</span>`).join('')}</div>`;
      return `<div class="veil"><div class="box"><h2>${dn} déclare le jeu bolé</h2>
        <div class="reveal">${b.hand.map(c => `<div class="card">${C.face(c)}</div>`).join('')}</div>${body}${votes}</div></div>`;
    }
    if (s.phase === 'handEnd' && s.handResult) {
      const h = s.handResult;
      return `<div class="veil"><div class="box"><h2>Fin de la main</h2>${h.surm ? `<p>Surmontage de +${h.surm} sur cette main.</p>` : ''}
        <div class="scroll"><table><thead><tr><th>Joueur</th><th>Annonce</th><th>Plis</th><th>Points</th><th>Total</th></tr></thead><tbody>
        ${[0, 1, 2, 3].map(j => `<tr><td>${nm(j)}</td><td>${h.bids[j]}</td><td>${h.won[j]}</td><td class="${h.pts[j] > 0 ? 'p' : 'n'}">${h.pts[j] > 0 ? '+' : ''}${h.pts[j]}</td><td>${s.scores[j]}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="tbar"><i></i></div>
        <div class="btns">${s.host === me ? '<button class="main" id="next">Main suivante</button>' : '<p>La main suivante démarre toute seule.</p>'}</div></div></div>`;
    }
    if (s.phase === 'gameOver' && s.ranking) {
      const place = ['1er', '2e', '3e', '4e'];
      return `<div class="veil"><div class="box"><h2>${nm(s.ranking[0])} gagne la partie</h2><p>Objectif : ${s.limit} points.</p>
        <div class="podium">${s.ranking.map((j, i) => `<div><b>${place[i]}</b><span>${nm(j)}${s.seats[j] && s.seats[j].bot ? ' · bot' : ''}</span><span class="pts">${s.scores[j]}</span></div>`).join('')}</div>
        ${s.host === me ? '<div class="btns"><button class="main" id="again">Rejouer</button><button id="reset">Changer la limite</button><button id="sheetbtn">Feuille de scores</button></div>' : `<p>${nm(s.host)} peut relancer une partie.</p>`}</div></div>`;
    }
    return '';
  }

  function sheetTable() {
    const s = st;
    const nm = j => s.seats[j] ? esc(s.seats[j].name) : '?';
    if (!s.history.length) return '<p>Aucune main jouée pour l\'instant.</p>';
    const cell = (p, extra) => `<td class="${p > 0 ? 'p' : 'n'}">${extra}${p > 0 ? '+' : ''}${p}</td>`;
    return `<div class="scroll"><table><thead><tr><th>Main</th>${[0, 1, 2, 3].map(j => `<th>${nm(j)}</th>`).join('')}</tr></thead><tbody>
      ${s.history.map((h, i) => `<tr><td>${h.type === 'triche' ? 'Triche' : i + 1}</td>${h.pts.map((p, j) => cell(p, h.type === 'main' ? `<small style="color:var(--mute);font-weight:400">${h.bids[j]}/${h.won[j]}</small> ` : '')).join('')}</tr>`).join('')}
      </tbody><tfoot><tr><td>Total</td>${s.scores.map(x => `<td>${x}</td>`).join('')}</tr></tfoot></table></div>
      <p style="font-size:13px;margin-top:8px">Chaque case : annonce / plis faits, puis les points.</p>`;
  }

  function layoutHand() {
    const h = document.getElementById('hand');
    if (!h) return;
    const cards = [...h.children], n = cards.length;
    if (!n) return;
    const W = h.clientWidth, cw = cards[0].offsetWidth;
    const step = n > 1 ? Math.min(cw * 0.7, (W - cw) / (n - 1)) : 0;
    const start = (W - ((n - 1) * step + cw)) / 2;
    cards.forEach((c, i) => { c.style.left = (start + i * step) + 'px'; c.style.zIndex = i; });
  }
  const handObs = new ResizeObserver(layoutHand);
  handObs.observe(document.body);

  setInterval(() => {
    const now = performance.now();
    document.querySelectorAll('.tbar i:not(.bb)').forEach(i => { i.style.width = Math.max(0, (tEnd - now) / tTotal * 100) + '%'; });
    document.querySelectorAll('.tbar i.bb').forEach(i => { i.style.width = Math.max(0, (bEnd - now) / 20000 * 100) + '%'; });
  }, 200);

  /* ---------- événements ---------- */
  app.addEventListener('submit', e => {
    e.preventDefault();
    const v = (document.getElementById('pseudo').value || '').replace(/[<>]/g, '').trim().slice(0, 18);
    if (!v) return toast('Choisis un pseudo.');
    const renamed = !!name;
    name = v; store.set('pq_name', v);
    if (renamed && hello) tx.emit('rename', { name: v }); else { hello = true; tx.emit('hello', { clientId, name }); }
    render();
  });
  app.addEventListener('change', e => {
    if (e.target.id === 'lim') act({ type: 'limit', value: e.target.value });
  });
  app.addEventListener('click', e => {
    const t = e.target.closest('button,[data-close]');
    if (!t) return;
    if (t.dataset.close && e.target === t) { sheet = false; return render(); }
    const d = t.dataset;
    if (d.join != null) return tx.emit('join', { tableId: +d.join });
    if (d.bid) return act({ type: 'bid', value: +d.bid });
    if (d.card) {
      if (!st || st.phase !== 'playing' || st.turn !== st.mySeat) return toast('Attends ton tour.');
      if (!st.legal.includes(d.card)) return toast('Tu dois fournir la couleur demandée.');
      return act({ type: 'play', card: d.card });
    }
    if (d.limit) return act({ type: 'limit', value: +d.limit });
    switch (t.id) {
      case 'rename': name = ''; return render();
      case 'start': case 'again': return act({ type: 'start' });
      case 'reset': return act({ type: 'reset' });
      case 'next': return act({ type: 'next' });
      case 'bole': return act({ type: 'bole' });
      case 'vok': return act({ type: 'vote', value: 'ok' });
      case 'vno': return act({ type: 'vote', value: 'denonce' });
      case 'sheet': case 'sheetbtn': sheet = true; return render();
      case 'closesheet': sheet = false; return render();
      case 'back': {
        const playing = st && !['waiting', 'gameOver'].includes(st.phase);
        if (playing && !backArmed) { backArmed = true; render(); setTimeout(() => { backArmed = false; if (st) render(); }, 4000); return; }
        backArmed = false; prevTrick = 0;
        return tx.emit('leave');
      }
    }
  });

  render();
}
