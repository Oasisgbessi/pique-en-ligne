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
  let lobby = [], st = null, tEnd = 0, tTotal = 1, bEnd = 0, prevTrick = 0;
  let sheet = false, backArmed = false, hello = false, iosHelp = false, installEvt = null;
  let selSuit = null, chosen = null, preloaded = false;
  const hm = /^#table-([1-4])$/.exec(location.hash);
  let pendingTable = hm ? +hm[1] - 1 : null;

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
    sock.on('connect', () => { if (name) { hello = true; tx.emit('hello', { clientId, name }); } });
    sock.on('disconnect', () => toast('Connexion perdue, reconnexion…'));
    try { if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) { /* pas de service worker */ }
  }
  const act = a => tx.emit('act', a);

  tx.on('lobby', l => {
    lobby = l;
    if (pendingTable != null && name && !st) { tx.emit('join', { tableId: pendingTable }); pendingTable = null; }
    if (!st) render();
  });
  tx.on('state', s => {
    if (s && (!st || st.id !== s.id)) { selSuit = null; chosen = null; }
    st = s;
    if (s) {
      tEnd = performance.now() + s.remaining; tTotal = Math.max(1, s.remaining);
      if (s.bole && !s.bole.result) bEnd = performance.now() + s.bole.remaining;
      if (!preloaded) { preloaded = true; C.preload(); }
    }
    render();
  });
  tx.on('toast', m => toast(m));

  let toastT;
  function toast(m) {
    const t = document.getElementById('toast');
    t.textContent = m; t.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2800);
  }

  /* ---------- installation ---------- */
  const standalone = (() => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } })();
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (!st) render(); });
  const canInstall = () => !window.PIQUE_LOCAL && !standalone && (installEvt || isIOS);
  const installBtn = () => canInstall() ? '<button class="ghost" id="install">Installer l\'appli</button>' : '';

  /* ---------- effet de couleur au toucher ---------- */
  const COLORS = ['#e0795a', '#7fb7a4', '#e8c36a', '#8fa6e8'];
  let ci = 0;
  const fx = document.getElementById('fx');
  addEventListener('pointerdown', e => {
    if (!fx || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = COLORS[ci++ % COLORS.length];
    for (const k of ['f', 'r']) {
      const s = document.createElement('span');
      s.className = k; s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px'; s.style.setProperty('--c', c);
      s.addEventListener('animationend', () => s.remove());
      fx.appendChild(s);
    }
  }, { passive: true });

  const initial = n => esc(String(n || '?').trim().charAt(0).toUpperCase());
  const link = id => location.origin + location.pathname + '#table-' + (id + 1);

  function render() {
    if (!name) return renderWelcome();
    if (!st) return renderLobby();
    renderTable();
  }

  /* ---------- accueil ---------- */
  const RULES = `<section class="rules"><h2>Les règles de la maison</h2><div class="rgrid">
      <div><h3>Chacun pour soi</h3><p>Quatre joueurs, pas d'équipe. Le pique est l'atout et peut sortir dès le premier pli.</p></div>
      <div><h3>Annonce et surmontage</h3><p>On annonce au moins 2 plis. S'il reste 4 plis ou plus en l'air sur 13, tout le monde monte d'un pli, jusqu'à ce qu'il en reste moins de 4.</p></div>
      <div><h3>Jeu bolé</h3><p>7 cartes d'une même famille, ou aucun pique : tu peux déclarer bolé. Tes cartes s'affichent, et si personne ne verse contre toi, on redistribue.</p></div>
      <div><h3>Verser contre un tricheur</h3><p>Si un bolé est faux et qu'un joueur verse, le tricheur perd 10 fois son annonce (20 s'il n'a pas annoncé). Les autres prennent 10 fois la leur.</p></div>
      <div><h3>Le barème, annonce de 2</h3><div class="scale">
        ${[[1, -20], [2, 22], [3, 23], [4, 24], [5, -20]].map(([t, p]) => `<div><span>${t} pli${t > 1 ? 's' : ''}</span><i class="${p < 0 ? 'n' : ''}" style="width:${Math.abs(p) / 24 * 100}%"></i><b>${p > 0 ? '+' : ''}${p}</b></div>`).join('')}
      </div></div>
      <div><h3>Fin de partie</h3><p>La partie s'arrête dès qu'un joueur atteint la limite de la table. En cas d'égalité en tête, on joue une main de plus.</p></div>
    </div></section>`;

  function renderWelcome() {
    app.innerHTML = `<div class="page"><div class="wrap">
      <section class="hero"><img src="fond-as.svg" alt="As de pique">
        <div><h1>Pique</h1>
          <p class="lead">Le Pique entre amis : quatre tables, chacun pour soi.${pendingTable != null ? ' Un ami t\'invite à la Table ' + (pendingTable + 1) + '.' : ''}</p>
          <form class="join" id="hello"><input type="text" id="pseudo" maxlength="18" autocomplete="nickname" placeholder="Ton pseudo" value="${esc(name)}" aria-label="Ton pseudo"><button class="main">${pendingTable != null ? 'Rejoindre la table' : 'Entrer au salon'}</button></form>
          <div class="install">${installBtn()}</div>
        </div></section>${RULES}</div></div>${iosModal()}`;
  }

  /* ---------- salon ---------- */
  function renderLobby() {
    if (!hello) { hello = true; tx.emit('hello', { clientId, name }); }
    const status = t => t.phase === 'waiting' ? (t.humans ? 'En attente' : 'Libre') : t.phase === 'gameOver' ? 'Terminée' : 'En jeu';
    app.innerHTML = `<div class="page"><div class="wrap">
      <div class="top"><div><h1>Le salon</h1><p>Tu joues sous le nom de <b>${esc(name)}</b></p></div>
        <div class="btns">${installBtn()}<button class="ghost" id="rename">Changer de pseudo</button></div></div>
      <div class="tables">${lobby.map(t => {
        const full = t.seats.every(s => s && !s.bot);
        const playing = !['waiting', 'gameOver'].includes(t.phase);
        return `<article class="tbl"><div class="hd"><h2>${esc(t.name)}</h2><span class="chip ${t.humans ? 'on' : ''}">${status(t)} · ${t.limit} pts</span></div>
          <div class="places">${t.seats.map(s => s ? `<span><i class="av ${s.bot ? '' : 'h'}">${initial(s.name)}</i>${esc(s.name)}${s.bot ? ' · bot' : ''}</span>` : '<span class="e">Place libre</span>').join('')}</div>
          <div class="act"><button class="main" data-join="${t.id}" ${full ? 'disabled' : ''}>${playing ? 'Prendre la place d\'un bot' : 'Rejoindre'}</button><button data-invite="${t.id}">Inviter</button></div>
        </article>`;
      }).join('')}</div>${RULES}</div></div>${iosModal()}`;
  }

  function iosModal() {
    if (!iosHelp) return '';
    return `<div class="veil" data-close="ios"><div class="box"><h2>Installer sur iPhone</h2>
      <p>Sur iPhone, l'installation se fait depuis Safari :</p>
      <ol class="steps"><li>Ouvre ce site dans Safari.</li><li>Touche le bouton Partager, le carré avec une flèche vers le haut.</li><li>Choisis « Sur l'écran d'accueil », puis « Ajouter ».</li></ol>
      <div class="btns"><button id="closeios">Compris</button></div></div></div>`;
  }

  /* ---------- table ---------- */
  const P = ['b', 'l', 't', 'r'];
  const ORDER = { S: 0, H: 1, C: 2, D: 3 };
  const sortAsc = h => h.slice().sort((a, b) => ORDER[a[0]] - ORDER[b[0]] || E.rankOf(a) - E.rankOf(b));
  const handEl = document.createElement('div');
  handEl.id = 'hand'; handEl.className = 'hand';

  const myPlay = () => st && st.phase === 'playing' && st.turn === st.mySeat;
  const forcedSuit = () => {
    if (!myPlay() || !st.trick.length) return null;
    const lead = st.trick[0].card[0];
    return st.hand.some(c => c[0] === lead) ? lead : null;
  };

  function renderTable() {
    const s = st, me = s.mySeat;
    const rel = j => (j - me + 4) % 4;
    const at = r => (me + r) % 4;
    const nm = j => s.seats[j] ? esc(s.seats[j].name) : '?';
    const inPlay = ['bidding', 'playing'].includes(s.phase);
    const bidOf = j => s.finalBids ? s.finalBids[j] : s.bids[j];
    const line = j => {
      const b = bidOf(j);
      if (b != null) return `Annonce ${b}${s.finalBids && s.surmK ? ' (+' + s.surmK + ')' : ''} · Plis ${s.won[j]}`;
      return s.phase === 'bidding' ? 'Réfléchit…' : (s.seats[j] && s.seats[j].bot ? 'Bot' : '');
    };

    const f = forcedSuit();
    if (f) selSuit = f;
    if (selSuit && !s.hand.some(c => c[0] === selSuit)) selSuit = null;
    if (chosen && (!s.hand.includes(chosen) || !myPlay() || !s.legal.includes(chosen))) chosen = null;

    const opp = j => {
      const p = s.seats[j], pos = 'o-' + P[rel(j)];
      if (!p) return `<div class="opp empty ${pos}"><span class="av"></span><div><b>Place libre</b><small>${s.bots ? 'un bot la prendra' : 'en attente'}</small></div></div>`;
      const turn = inPlay && s.turn === j;
      return `<div class="opp ${pos} ${turn ? 'turn' : ''} ${s.trickWinner === j ? 'win' : ''}">
        <span class="av ${p.bot ? '' : 'h'}">${initial(p.name)}</span>
        <div><b>${nm(j)}</b><small>${line(j) || (j === s.host ? 'Hôte' : '&nbsp;')}</small></div>
        <span class="sc" style="grid-column:2">${s.scores[j]} pts${j === s.dealer && s.phase !== 'waiting' ? ' · donne' : ''}</span>
        ${turn && !p.bot ? '<div class="tbar"><i></i></div>' : ''}</div>`;
    };

    let mid = '';
    if (s.phase === 'waiting') mid = waitingHTML();
    else if (s.phase === 'bidding') {
      const sum = s.bids.reduce((a, b) => a + (b || 0), 0);
      mid = `<div class="center"><div class="msg"><h3>Annonces</h3><p>${s.turn === me ? 'À toi d\'annoncer' : nm(s.turn) + ' annonce…'}</p><p>Total annoncé : ${sum} sur 13</p></div></div>`;
    } else if (s.phase === 'surmontage') {
      const sum = s.bids.reduce((a, b) => a + b, 0);
      mid = `<div class="center"><div class="surm"><b>Surmontage</b><span>${13 - sum} plis en l'air : tout le monde +${s.surmK}</span></div></div>`;
    } else if (['playing', 'trickEnd'].includes(s.phase)) {
      if (!s.trick.length) prevTrick = 0;
      mid = `<div class="trick">${s.trick.map((t, i) => `<div class="tc at-${P[rel(t.seat)]} ${i >= prevTrick ? 'in' : ''} ${s.trickWinner === t.seat ? 'best' : ''}"><div class="card">${C.face(t.card)}</div></div>`).join('')}</div>`;
      prevTrick = s.trick.length;
    } else if (s.phase === 'gameOver') mid = `<div class="center"><div class="msg"><h3>Partie terminée</h3></div></div>`;

    const logTxt = (['playing', 'trickEnd'].includes(s.phase) ? 'Pli ' + Math.min(13, s.tricksPlayed + 1) + ' sur 13 · ' : '') + (s.log[s.log.length - 1] || '');

    const acts = [];
    if (s.phase === 'bidding' && s.turn === me) {
      acts.push(`<div class="bidgrid"><span>Ton annonce : combien de plis ?</span>${[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(v => `<button data-bid="${v}">${v}</button>`).join('')}</div>`);
    } else if (myPlay()) {
      acts.push(chosen ? `<button class="main" id="play">Jouer ${E.cardName(chosen)}</button>` : `<span class="say"><i>À toi de jouer.</i> ${f ? 'Tu dois fournir à ' + E.SUIT_NAMES[f] + '.' : 'Touche une carte pour la choisir.'}</span>`);
    }

    const counts = { S: 0, H: 0, C: 0, D: 0 };
    s.hand.forEach(c => counts[c[0]]++);
    const tabs = s.hand.length ? `<div class="tabs">${['S', 'H', 'C', 'D'].map(x => `<button class="${x === 'H' || x === 'D' ? 'r' : ''} ${selSuit === x ? 'on' : ''}" data-suit="${x}" aria-label="${E.SUIT_NAMES[x]}" ${!counts[x] || (f && f !== x) ? 'disabled' : ''}>${C.icon(x)}<span>${counts[x]}</span></button>`).join('')}</div>` : '';

    const mine = me >= 0 && s.seats[me] ? `<div class="mine ${inPlay && s.turn === me ? 'turn' : ''}"><span class="av h">${initial(s.seats[me].name)}</span><div><b>${nm(me)} (toi)</b><small>${line(me) || (me === s.host ? 'Hôte de la table' : '&nbsp;')}</small></div><span class="sc">${s.scores[me]}</span></div>` : '';

    app.innerHTML = `<div class="game">
      <header class="bar"><button class="ghost" id="back">${backArmed ? 'Quitter ? Un bot jouera' : 'Salon'}</button>
        <div class="t"><b>${esc(s.name)}</b><span>Objectif ${s.limit} pts${s.tiebreak ? ' · départage' : ''}</span></div>
        <button class="ghost" id="sheet">Scores</button></header>
      <section class="board">${[1, 2, 3].map(r => opp(at(r))).join('')}${mid}${s.phase !== 'waiting' ? `<div class="log">${esc(logTxt)}</div>` : ''}</section>
      <section class="dock">
        ${s.phase !== 'waiting' ? `<div class="me">${mine}${s.canBole && s.phase !== 'bole' ? '<button class="bole" id="bole">Déclarer bolé</button>' : ''}</div>` : ''}
        ${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}
        ${tabs}<div id="handslot"></div>
      </section>
      ${modal()}
    </div>`;
    const slot = document.getElementById('handslot');
    slot.replaceWith(handEl);
    handEl.style.display = s.hand.length ? '' : 'none';
    syncHand();
  }

  function waitingHTML() {
    const s = st, me = s.mySeat;
    const humans = s.seats.filter(x => x && !x.bot).length;
    const host = s.host === me;
    const missing = 4 - humans;
    const blocked = missing > 0 && !s.bots;
    return `<div class="wait"><div class="wbox">
      <div><h2>${esc(s.name)}</h2><p>${humans} joueur${humans > 1 ? 's' : ''} sur 4 autour de la table.</p></div>
      <div class="places">${s.seats.map((p, j) => p ? `<span><i class="av h">${initial(p.name)}</i>${esc(p.name)}${j === me ? ' (toi)' : ''}${j === s.host ? ' · hôte' : ''}</span>` : '<span class="e">Place libre</span>').join('')}</div>
      <div class="invite"><button class="main" id="invite">Inviter des amis</button><code>${esc(link(s.id))}</code></div>
      ${host ? `<div><p>Limite de points</p><div class="limits" style="margin-top:6px">${[100, 150, 300].map(v => `<button class="${s.limit === v ? 'on' : ''}" data-limit="${v}">${v}</button>`).join('')}
          <input type="number" id="lim" inputmode="numeric" min="20" max="2000" placeholder="Autre" aria-label="Autre limite" value="${[100, 150, 300].includes(s.limit) ? '' : s.limit}"></div></div>
        <label class="sw"><input type="checkbox" id="bots" ${s.bots ? 'checked' : ''}><span></span>Compléter avec des bots</label>
        ${blocked ? `<p class="warn">Il manque ${missing} joueur${missing > 1 ? 's' : ''}. Attends tes amis, ou active les bots.</p>` : ''}
        <button class="main" id="start" ${blocked ? 'disabled' : ''}>Lancer la partie (${humans}/4${missing && s.bots ? ' + ' + missing + ' bot' + (missing > 1 ? 's' : '') : ''})</button>`
      : `<p>${esc(s.seats[s.host] ? s.seats[s.host].name : 'L\'hôte')} lance la partie. Objectif : ${s.limit} points, ${s.bots ? 'avec bots pour les places vides' : 'sans bots'}.</p>`}
    </div></div>`;
  }

  /* ---------- main : éléments gardés d'un rendu à l'autre ---------- */
  function syncHand() {
    const cards = st ? st.hand : [];
    const have = new Map([...handEl.children].map(e => [e.dataset.card, e]));
    have.forEach((e, c) => { if (!cards.includes(c)) e.remove(); });
    cards.forEach(c => {
      if (have.has(c)) return;
      const b = document.createElement('button');
      b.className = 'card'; b.dataset.card = c; b.setAttribute('aria-label', E.cardName(c));
      b.innerHTML = C.face(c);
      handEl.appendChild(b);
    });
    layoutHand();
  }

  function layoutHand() {
    if (!st || !handEl.isConnected) return;
    const cards = sortAsc(st.hand), n = cards.length;
    if (!n) return;
    const els = new Map([...handEl.children].map(e => [e.dataset.card, e]));
    const W = handEl.clientWidth;
    const any = els.get(cards[0]);
    const cw = any.offsetWidth, ch = any.offsetHeight;
    const play = myPlay(), legal = new Set(st.legal);
    const pos = {};
    const row = (list, maxStep, y, sc, z0) => {
      const k = list.length;
      if (!k) return;
      const w = cw * sc;
      const step = k > 1 ? Math.min(maxStep, (W - w) / (k - 1)) : 0;
      const x0 = (W - ((k - 1) * step + w)) / 2;
      list.forEach((c, i) => { pos[c] = { x: x0 + i * step - (cw - w) / 2, y, sc, z: z0 + i }; });
    };
    if (!selSuit) row(cards, cw * 0.56, 0, 1, 1);
    else {
      row(cards.filter(c => c[0] !== selSuit), cw * 0.3, 0, 0.84, 1);
      row(cards.filter(c => c[0] === selSuit), cw * 0.96, -ch * 0.3, 1, 30);
    }
    cards.forEach(c => {
      const e = els.get(c), p = pos[c];
      if (!e || !p) return;
      const lift = c === chosen ? -ch * 0.12 : 0;
      e.style.transform = `translate(${p.x}px,${p.y + lift}px) scale(${p.sc})`;
      e.style.zIndex = p.z;
      e.classList.toggle('dim', !!selSuit && c[0] !== selSuit);
      e.classList.toggle('no', play && !legal.has(c) && !(selSuit && c[0] !== selSuit));
      e.classList.toggle('chosen', c === chosen);
    });
  }
  const handObs = new ResizeObserver(layoutHand);
  handObs.observe(handEl);

  function tapCard(c) {
    const f = forcedSuit();
    if (selSuit && c[0] !== selSuit) {
      if (f) return toast('Tu dois fournir à ' + E.SUIT_NAMES[f] + '.');
      selSuit = c[0]; chosen = null; return renderTable();
    }
    selSuit = c[0];
    if (!myPlay()) { chosen = null; return renderTable(); }
    if (!st.legal.includes(c)) return toast('Tu dois fournir la couleur demandée.');
    if (chosen === c) return playCard(c);
    chosen = c; renderTable();
  }
  function playCard(c) {
    chosen = null;
    act({ type: 'play', card: c });
  }

  /* ---------- fenêtres ---------- */
  function modal() {
    const s = st, me = s.mySeat;
    const nm = j => s.seats[j] ? esc(s.seats[j].name) : '?';
    if (iosHelp) return iosModal();
    if (sheet) return `<div class="veil" data-close="sheet"><div class="box"><h2>Feuille de scores</h2>${sheetTable()}<div class="btns"><button id="closesheet">Fermer</button></div></div></div>`;
    if ((s.phase === 'bole' || s.phase === 'boleResult') && s.bole) {
      const b = s.bole, dn = nm(b.seat);
      let body = '';
      if (b.result === 'accepte') body = `<p class="verdict">Personne n'a versé contre ${dn}. La main est annulée, on redistribue.</p>`;
      else if (b.result === 'valable') body = `<p class="verdict">L'arbitre a vérifié : le jeu est bien bolé (${esc(b.reason)}). Pas de pénalité, on redistribue.</p>`;
      else if (b.result === 'triche') body = `<p class="verdict bad">Triche ! ${dn} n'avait pas de jeu bolé. ${dn} perd ${-b.penalty[b.seat]} points, les autres prennent leur annonce.</p>
        <div class="votes">${b.penalty.map((p, j) => `<span class="${p < 0 ? 'd' : ''}">${nm(j)} ${p > 0 ? '+' : ''}${p}</span>`).join('')}</div>`;
      else if (b.seat === me) body = `<p>Les autres examinent tes cartes. Si personne ne verse contre toi, on redistribue.</p><div class="tbar" style="margin-top:10px"><i class="bb"></i></div>`;
      else if (!b.votes[me]) body = `<p>Regarde bien ses cartes. Le jeu est-il vraiment bolé : 7 cartes d'une même famille, ou aucun pique ?</p>
        <div class="tbar" style="margin-top:10px"><i class="bb"></i></div>
        <div class="btns"><button id="vok">Valider</button><button class="main" id="vno">Verser contre ${dn}</button></div>`;
      else body = `<p>Tu as répondu. En attente des autres…</p><div class="tbar" style="margin-top:10px"><i class="bb"></i></div>`;
      const votes = b.result ? '' : `<div class="votes">${[0, 1, 2, 3].filter(j => j !== b.seat).map(j => `<span class="${b.votes[j] === 'denonce' ? 'd' : ''}">${nm(j)} : ${b.votes[j] === 'denonce' ? 'verse' : b.votes[j] ? 'valide' : '…'}</span>`).join('')}</div>`;
      return `<div class="veil"><div class="box"><h2>${dn} déclare le jeu bolé</h2>
        <div class="reveal">${sortAsc(b.hand).map(c => `<div class="card">${C.face(c)}</div>`).join('')}</div>${body}${votes}</div></div>`;
    }
    if (s.phase === 'handEnd' && s.handResult) {
      const h = s.handResult;
      return `<div class="veil"><div class="box"><h2>Fin de la main</h2>${h.surm ? `<p>Surmontage de +${h.surm} sur cette main.</p>` : ''}
        <div class="scroll"><table><thead><tr><th>Joueur</th><th>Annonce</th><th>Plis</th><th>Points</th><th>Total</th></tr></thead><tbody>
        ${[0, 1, 2, 3].map(j => `<tr><td>${nm(j)}</td><td>${h.bids[j]}</td><td>${h.won[j]}</td><td class="${h.pts[j] > 0 ? 'p' : 'n'}">${h.pts[j] > 0 ? '+' : ''}${h.pts[j]}</td><td>${s.scores[j]}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="tbar" style="margin-top:12px"><i></i></div>
        <div class="btns">${s.host === me ? '<button class="main" id="next">Main suivante</button>' : '<p>La main suivante démarre toute seule.</p>'}</div></div></div>`;
    }
    if (s.phase === 'gameOver' && s.ranking) {
      const place = ['1er', '2e', '3e', '4e'];
      return `<div class="veil"><div class="box"><h2>${nm(s.ranking[0])} gagne la partie</h2><p>Objectif : ${s.limit} points.</p>
        <div class="podium">${s.ranking.map((j, i) => `<div><b>${place[i]}</b><span>${nm(j)}${s.seats[j] && s.seats[j].bot ? ' · bot' : ''}</span><span class="pts">${s.scores[j]}</span></div>`).join('')}</div>
        ${s.host === me ? '<div class="btns"><button class="main" id="again">Rejouer</button><button id="reset">Changer les réglages</button><button id="sheetbtn">Feuille de scores</button></div>' : `<p>${nm(s.host)} peut relancer une partie.</p>`}</div></div>`;
    }
    return '';
  }

  function sheetTable() {
    const s = st;
    const nm = j => s.seats[j] ? esc(s.seats[j].name) : '?';
    if (!s.history.length) return '<p>Aucune main jouée pour l\'instant.</p>';
    const cell = (p, extra) => `<td class="${p > 0 ? 'p' : 'n'}">${extra}${p > 0 ? '+' : ''}${p}</td>`;
    let n = 0;
    return `<div class="scroll"><table><thead><tr><th>Main</th>${[0, 1, 2, 3].map(j => `<th>${nm(j)}</th>`).join('')}</tr></thead><tbody>
      ${s.history.map(h => `<tr><td>${h.type === 'triche' ? 'Triche' : ++n}</td>${h.pts.map((p, j) => cell(p, h.type === 'main' ? `<small>${h.bids[j]}/${h.won[j]}</small> ` : '')).join('')}</tr>`).join('')}
      </tbody><tfoot><tr><td>Total</td>${s.scores.map(x => `<td>${x}</td>`).join('')}</tr></tfoot></table></div>
      <p style="font-size:13px;margin-top:8px">Chaque case : annonce / plis faits, puis les points.</p>`;
  }

  setInterval(() => {
    const now = performance.now();
    document.querySelectorAll('.tbar i:not(.bb)').forEach(i => { i.style.width = Math.max(0, (tEnd - now) / tTotal * 100) + '%'; });
    document.querySelectorAll('.tbar i.bb').forEach(i => { i.style.width = Math.max(0, (bEnd - now) / 20000 * 100) + '%'; });
  }, 200);

  /* ---------- partage du lien ---------- */
  async function invite(id) {
    const url = link(id);
    const t = lobby[id] ? lobby[id].name : 'ma table';
    try {
      if (navigator.share && !window.PIQUE_LOCAL) { await navigator.share({ title: 'Pique', text: 'Viens jouer au Pique avec moi, ' + t + ' :', url }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); toast('Lien copié. Envoie-le à tes amis.'); }
    catch (e) { toast('Copie le lien affiché sous le bouton.'); }
  }

  /* ---------- événements ---------- */
  app.addEventListener('submit', e => {
    e.preventDefault();
    const v = (document.getElementById('pseudo').value || '').replace(/[<>]/g, '').trim().slice(0, 18);
    if (!v) return toast('Choisis un pseudo.');
    name = v; store.set('pq_name', v);
    if (hello) tx.emit('rename', { name: v });
    hello = true; tx.emit('hello', { clientId, name });
    render();
  });
  app.addEventListener('change', e => {
    if (e.target.id === 'lim') act({ type: 'limit', value: e.target.value });
    if (e.target.id === 'bots') act({ type: 'bots', value: e.target.checked });
  });
  app.addEventListener('click', e => {
    const t = e.target.closest('button,[data-close]');
    if (!t) return;
    const d = t.dataset;
    if (d.close) {
      if (e.target !== t) return;
      if (d.close === 'ios') iosHelp = false; else sheet = false;
      return render();
    }
    if (d.join != null) return tx.emit('join', { tableId: +d.join });
    if (d.invite != null) return invite(+d.invite);
    if (d.bid) return act({ type: 'bid', value: +d.bid });
    if (d.card) return tapCard(d.card);
    if (d.suit) {
      const f = forcedSuit();
      if (f && d.suit !== f) return toast('Tu dois fournir à ' + E.SUIT_NAMES[f] + '.');
      selSuit = selSuit === d.suit ? null : d.suit; chosen = null;
      return renderTable();
    }
    if (d.limit) return act({ type: 'limit', value: +d.limit });
    switch (t.id) {
      case 'install':
        if (installEvt) { installEvt.prompt(); installEvt.userChoice.finally(() => { installEvt = null; render(); }); }
        else { iosHelp = true; render(); }
        return;
      case 'closeios': iosHelp = false; return render();
      case 'rename': name = ''; return render();
      case 'invite': return invite(st.id);
      case 'start': case 'again': return act({ type: 'start' });
      case 'reset': return act({ type: 'reset' });
      case 'next': return act({ type: 'next' });
      case 'bole': return act({ type: 'bole' });
      case 'play': if (chosen) playCard(chosen); return;
      case 'vok': return act({ type: 'vote', value: 'ok' });
      case 'vno': return act({ type: 'vote', value: 'denonce' });
      case 'sheet': case 'sheetbtn': sheet = true; return render();
      case 'closesheet': sheet = false; return render();
      case 'back': {
        const playing = st && !['waiting', 'gameOver'].includes(st.phase);
        if (playing && !backArmed) { backArmed = true; render(); setTimeout(() => { backArmed = false; if (st) render(); }, 4000); return; }
        backArmed = false; prevTrick = 0; selSuit = null; chosen = null;
        if (location.hash) history.replaceState(null, '', location.pathname);
        return tx.emit('leave');
      }
    }
  });

  render();
}
