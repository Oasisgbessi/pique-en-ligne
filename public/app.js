/* Interface du Pique en ligne. */
{
  const E = window.PiqueEngine, C = window.PiqueCards;
  const app = document.getElementById('app');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* stockage indisponible */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* stockage indisponible */ } }
  };
  let clientId = store.get('pq_id');
  if (!clientId) { clientId = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('pq_id', clientId); }
  let name = store.get('pq_name') || '';
  const ONLINE = !window.PIQUE_LOCAL;
  let auth = null, authStep = 'login', authName = '', authBusy = false, authErr = '', kicked = null, board = null;
  let token = store.get('pq_tok');
  if (ONLINE) name = '';
  let lastNote = null, qmode = false, qsel = [];
  let lobby = [], st = null, tEnd = 0, tTotal = 1, bEnd = 0, prevTrick = 0;
  let lastVeil = '', histOn = false;
  /* bouton retour du téléphone : reste dans l'appli (ferme le panneau ouvert, sinon revient au salon) */
  function syncHist() { if (st && !histOn) { try { history.pushState({ pq: 1 }, '', location.href); histOn = true; } catch (e) { /* rien */ } } }
  addEventListener('popstate', () => {
    if (!histOn) return; histOn = false;
    if (!st) return;
    if (sheet) { sheet = false; render(); return; }
    if (chatPanel.classList.contains('on') || chatForm.classList.contains('on')) { closeChat(); syncHist(); return; }
    const b = document.getElementById('back') || document.getElementById('quit');
    if (b) b.click(); else syncHist();
  });
  let sheet = false, backArmed = false, hello = false, iosHelp = false, installEvt = null;
  let selSuit = null, chosen = null, preloaded = false;
  const hm = /^#table-([1-9]|1[0-3])$/.exec(location.hash);
  let pendingTable = hm ? +hm[1] - 1 : null;
  const tm = /^#tournoi-([A-Za-z0-9]{5})$/.exec(location.hash);
  let pendingTour = tm ? tm[1].toUpperCase() : null;
  let section = 'home', tours = [], tour = null, tourHidden = false, bracket = false;
  const tf = { name: '', limit: 100, formula: 'four' };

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
    sock.on('connect', () => {
      if (token && !kicked) { authBusy = true; tx.emit('auth-token', { token }); }
      if (V.on) setTimeout(() => { closePeers(); tx.emit('voice-join'); }, 700);
    });
    sock.on('disconnect', () => toast('Connexion perdue, reconnexion…'));
    try { if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) { /* pas de service worker */ }
  }
  const act = a => tx.emit('act', a);

  /* ---------- comptes ---------- */
  tx.on('auth-ok', a => {
    auth = a; name = a.name; clientId = 'u' + a.id; token = a.token; store.set('pq_tok', a.token); store.set('pq_name', a.name);
    authBusy = false; authErr = ''; authStep = 'login'; kicked = null; hello = true;
    render();
  });
  tx.on('auth-new', a => { authBusy = false; authErr = ''; authStep = 'create'; authName = a.name; render(); setTimeout(() => { const f = document.getElementById('pin2'); if (f) f.focus(); }, 0); });
  tx.on('auth-fail', a => {
    authBusy = false;
    if (a.reason === 'token') { store.del('pq_tok'); token = null; auth = null; name = ''; }
    authErr = a.error || 'Connexion impossible.';
    if (auth) toast(authErr); else render();
  });
  tx.on('auth-out', () => { store.del('pq_tok'); token = null; auth = null; name = ''; st = null; tour = null; section = 'home'; authStep = 'login'; render(); });
  tx.on('kicked', k => { kicked = k.msg; auth = null; name = ''; st = null; tour = null; if (V.on) voiceLeave(true); render(); });
  tx.on('leaderboard', b => { board = b; if (section === 'board' && !st) render(); });

  tx.on('tournaments', l => { tours = l || []; if (!st && (!tour || tourHidden)) render(); });
  tx.on('tour', v => {
    if (v && (!tour || tour.code !== v.code)) tourHidden = false;
    tour = v; window.__pqTour = v;
    if (!v) bracket = false;
    if (!st || bracket || (st.tour && st.phase === 'gameOver')) render();
  });
  tx.on('lobby', l => {
    lobby = l;
    if (pendingTour && name) { tx.emit('tour-join', { code: pendingTour }); pendingTour = null; section = 'tours'; }
    if (pendingTable != null && name && !st) { tx.emit('join', { tableId: pendingTable }); pendingTable = null; }
    if (!st) render();
  });
  tx.on('state', s => {
    if (s && (!st || st.id !== s.id)) { selSuit = null; chosen = null; }
    try { soundFor(st, s); } catch (e) { /* son indisponible */ }
    if (!s && V.on) voiceLeave(true);
    if (s && V.on && st && st.id !== s.id) { voiceLeave(true); toast('Tu as changé de table : vocal quitté, rejoins-le ici si tu veux.'); }
    if (s && (!st || st.id !== s.id)) lastNote = s.note ? s.note.id : 0;
    if (s && s.note && s.note.id !== lastNote) { toast(s.note.text); lastNote = s.note.id; }
    st = s; window.__pqSt = s;
    if (s && s.id !== chatTable) { resetChat(s.id); (s.chat || []).forEach(m => addChat(m, true)); }
    if (!s && chatTable != null) { resetChat(null); closeChat(); }
    if (s && s.verse && s.verse.id !== lastVerseId) {
      const v = s.verse, n = j => s.seats[j] ? s.seats[j].name : '?';
      if (st && st.id === s.id && !v.found) toast(n(v.by) + ' a versé contre ' + n(v.target) + ' à tort : -10 pour ' + n(v.by) + ', le jeu continue.');
      lastVerseId = v.id;
    }
    if (s && !s.verse) lastVerseId = 0;
    if (s) {
      tEnd = performance.now() + s.remaining; tTotal = Math.max(1, s.remaining);
      if (s.bole && !s.bole.result) bEnd = performance.now() + s.bole.remaining;
      if (!preloaded) { preloaded = true; C.preload(); }
    }
    render();
  });
  tx.on('toast', m => toast(m));
  tx.on('chat', m => addChat(m));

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


  const IC = {
    chat: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4V16h0A1.5 1.5 0 0 1 4 14.5z"/>',
    flag: '<path d="M6 21V4M6 4h11l-2.5 4L17 12H6"/>',
    mic: '<path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
    micoff: '<path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7M4 4l16 16"/>',
    music: '<path d="M9 18V5.5l11-2.5v12.5"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="15.5" r="2.5"/>',
    next: '<path d="M6 6l8 6-8 6z"/><path d="M17 6v12"/>',
    phone: '<path d="M4 15.5c4.4-3.3 11.6-3.3 16 0l-1.6 2.6-3.3-1v-2.4a12 12 0 0 0-6.2 0v2.4l-3.3 1z"/>',
    sound: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    mute: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'
  };
  const ic = (k, sz) => `<svg viewBox="0 0 24 24" width="${sz || 19}" height="${sz || 19}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k]}</svg>`;

  const initial = n => esc(String(n || '?').trim().charAt(0).toUpperCase());
  const link = id => location.origin + location.pathname + '#table-' + (id + 1);

  function render() {
    if (ONLINE && !auth) return kicked ? renderKicked() : renderLogin();
    if (!name) return renderWelcome();
    if (!ONLINE && !hello) { hello = true; tx.emit('hello', { clientId, name }); }
    if (st) return renderTable();
    if (tour && !tourHidden) return renderTour();
    if (section === 'tables') return renderLobby();
    if (section === 'tours') return renderTours();
    if (section === 'board') return renderBoard();
    renderHome();
  }

  /* ---------- accueil ---------- */
  const RULES = `<section class="sect fade d3"><div class="eyebrow">Avant de t'asseoir</div><h2>Les règles de la maison</h2><div class="rgrid">
      <div class="box"><div class="lab">Format</div><h3>Chacun pour soi</h3><p>Quatre joueurs, pas d'équipe. Le pique est l'atout et peut sortir dès le premier pli.</p></div>
      <div class="box"><div class="lab">Pique</div><h3>Piquer et surmonter</h3><p>Sans la couleur demandée, tu dois piquer si tu as du pique. Dès qu'un pique est dans le pli (entame ou coupe), tu dois mettre plus fort que le plus fort posé si tu le peux.</p></div>
      <div class="box"><div class="lab">Annonces</div><h3>Annonce et surmontage</h3><p>On annonce au moins 2 plis. S'il reste 4 plis ou plus en l'air sur 13, tout le monde monte d'un pli, jusqu'à ce qu'il en reste moins de 4.</p></div>
      <div class="box"><div class="lab">Jeu bolé</div><h3>7 cartes ou aucun pique</h3><p>Tu peux déclarer bolé. Tes cartes s'affichent, et si personne ne verse contre toi, on redistribue.</p></div>
      <div class="box"><div class="lab">Triche</div><h3>Verser contre un tricheur</h3><p>Faux bolé dénoncé : le tricheur prend -20 et la main reprend. Renonce (ne pas fournir alors qu'on a la couleur), refus de piquer et refus de surmonter à pique : si un joueur verse pendant la main, le tricheur perd 10 fois son annonce, les autres gagnent 10 fois la leur, et on redistribue. Personne ne verse : la triche passe. Verser à tort coûte -10 à celui qui verse.</p></div>
      <div class="box"><div class="lab">Barème · annonce de 2</div><div class="scale">
        ${[[1, -20], [2, 22], [3, 23], [4, 24], [5, -20]].map(([t, p]) => `<div><span>${t} pli${t > 1 ? 's' : ''}</span><i class="${p < 0 ? 'n' : ''}" style="width:${Math.abs(p) / 24 * 100}%"></i><b>${p > 0 ? '+' : ''}${p}</b></div>`).join('')}
      </div></div>
      <div class="box"><div class="lab">Fin de partie</div><h3>La limite de la table</h3><p>La partie s'arrête dès qu'un joueur atteint la limite. En cas d'égalité en tête, on joue une main de plus.</p></div>
    </div></section><footer class="foot">Pique en ligne · treize tables · chacun pour soi</footer>`;
  const brand = right => `<header class="topbar"><div class="brand"><span class="mark">${C.icon('S', 20)}</span><div><b>PIQUE · EN LIGNE</b><small>Le jeu entre amis</small></div></div><div class="btns">${right || ''}</div></header>`;

  function renderWelcome() {
    app.innerHTML = `<div class="page">${brand(installBtn())}<div class="wrap">
      <section class="hero fade"><div><div class="eyebrow">Le Pique entre amis</div><h1>Pique</h1>
        <p>Treize tables, chacun pour soi. Annonce tes plis, surveille les bolés, et que le meilleur gagne la soirée.${pendingTable != null ? ' Un ami t\'invite à la Table ' + (pendingTable + 1) + '.' : pendingTour ? ' Un ami t\'invite à un tournoi.' : ''}</p></div></section>
      <section class="blk joinbox fade d1"><div class="lab">Ton pseudo</div>
        <form class="join" id="hello"><input type="text" id="pseudo" maxlength="18" autocomplete="nickname" placeholder="Comment on t'appelle ?" value="${esc(name)}" aria-label="Ton pseudo"><button class="main">${pendingTable != null ? 'Rejoindre la table' : pendingTour ? 'Rejoindre le tournoi' : 'Entrer au salon'}</button></form></section>
      ${RULES}</div></div>${iosModal()}`;
  }

  /* ---------- salon ---------- */
  function renderLobby() {
    if (!ONLINE && !hello) { hello = true; tx.emit('hello', { clientId, name }); }
    const playingT = t => !['waiting', 'gameOver'].includes(t.phase);
    const status = t => t.phase === 'waiting' ? (t.humans ? 'En attente' : 'Libre') : t.phase === 'gameOver' ? 'Terminée' : t.paused ? 'En pause' : 'En jeu';
    const seated = lobby.reduce((a, t) => a + t.humans, 0);
    const free = lobby.reduce((a, t) => a + t.seats.filter(x => !x).length, 0);
    const live = lobby.filter(playingT).length;
    app.innerHTML = `<div class="page">${brand('<button class="ghost" id="home">Accueil</button>')}<div class="wrap">
      <section class="hero sm fade"><div><div class="eyebrow">Le salon</div><h1>Bonsoir, ${esc(name)}</h1><p>Choisis une table, invite tes amis, et lancez la partie.</p>
        ${live ? `<div class="chip"><span class="pulse"></span>${live} partie${live > 1 ? 's' : ''} en cours</div>` : ''}</div></section>
      <div class="stats fade d1">
        <div class="blk stat"><div class="lab">Tables</div><b>${lobby.length}</b><small>Ouvertes ce soir</small></div>
        <div class="blk stat"><div class="lab">Joueurs</div><b>${seated}</b><small>Assis en ce moment</small></div>
        <div class="blk stat"><div class="lab">Places</div><b>${free}</b><small>Encore libres</small></div>
      </div>
      <div class="tables fade d2">${lobby.map(t => {
        const full = t.seats.every(s => s && !s.bot);
        const playing = playingT(t);
        return `<article class="blk tbl"><div class="hd"><div><div class="lab">Table ${t.id + 1}</div><h2>${esc(t.name)}</h2></div><span class="chip">${playing ? '<span class="pulse"></span>' : ''}${status(t)}</span></div>
          <div class="places">${t.seats.map((s, j) => `<div class="box"><div class="lab">Place ${j + 1}</div>${s ? `<strong>${esc(s.name)}${s.away ? ' · absent' : s.bot ? ' · bot' : ''}</strong>` : '<strong class="off">Libre</strong>'}</div>`).join('')}</div>
          <p class="meta">Objectif ${t.limit} points · ${t.bots ? 'bots activés' : 'sans bots'}</p>
          <div class="act"><button class="main" data-join="${t.id}" ${full ? 'disabled' : ''}>${playing ? 'Prendre la place d\'un bot' : 'Rejoindre'}</button><button data-invite="${t.id}">Inviter</button></div>
        </article>`;
      }).join('')}</div>${RULES}</div></div>${iosModal()}`;
  }


  /* ---------- connexion ---------- */
  function renderLogin() {
    const invite = pendingTable != null ? ' Un ami t\'invite à la Table ' + (pendingTable + 1) + '.' : pendingTour ? ' Un ami t\'invite à un tournoi.' : '';
    const create = authStep === 'create';
    app.innerHTML = `<div class="page">${brand(installBtn())}<div class="wrap">
      <section class="hero fade"><div><div class="eyebrow">Le Pique entre amis</div><h1>Pique</h1>
        <p>Treize tables, chacun pour soi. Annonce tes plis, surveille les bolés, et que le meilleur gagne la soirée.${invite}</p></div></section>
      <section class="blk joinbox fade d1">
        ${authBusy && !create ? '<div class="lab">Connexion</div><p class="meta">Reconnexion à ton compte…</p>' : `
        <div class="lab">${create ? 'Nouveau compte' : 'Ton compte'}</div>
        ${create ? `<h3 class="authttl">Bienvenue, ${esc(authName)} !</h3><p class="meta">Ce pseudo est libre. Retape ton code à 4 chiffres pour créer ton compte. Garde-le bien : il te servira à te reconnecter sur n'importe quel appareil.</p>` : '<p class="meta">Ton pseudo et ton code à 4 chiffres. Pseudo nouveau ? On te crée ton compte.</p>'}
        <form class="authf" id="login">
          <label class="fld"><span class="lab">Pseudo</span><input type="text" id="apseudo" maxlength="18" autocomplete="username" placeholder="Comment on t'appelle ?" value="${esc(create ? authName : (authName || store.get('pq_name') || ''))}" ${create ? 'readonly' : ''}></label>
          <label class="fld"><span class="lab">Code à 4 chiffres</span><input type="password" id="apin" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="${create ? 'new-password' : 'current-password'}" placeholder="••••"></label>
          ${create ? '<label class="fld"><span class="lab">Confirme le code</span><input type="password" id="pin2" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="new-password" placeholder="••••"></label>' : ''}
          ${authErr ? `<p class="warn">${esc(authErr)}</p>` : ''}
          <div class="row2"><button class="main" ${authBusy ? 'disabled' : ''}>${create ? 'Créer mon compte' : 'Entrer'}</button>${create ? '<button type="button" class="ghost" id="authback">Changer de pseudo</button>' : ''}</div>
        </form>`}
      </section>
      ${RULES}</div></div>${iosModal()}`;
    if (!authBusy) setTimeout(() => { const f = document.getElementById(create ? 'apin' : (document.getElementById('apseudo').value ? 'apin' : 'apseudo')); if (f && matchMedia('(pointer:fine)').matches) f.focus(); }, 0);
  }
  function renderKicked() {
    app.innerHTML = `<div class="page">${brand('')}<div class="wrap">
      <section class="blk wbox fade"><div class="eyebrow">Compte ouvert ailleurs</div><h2>Tu joues sur un autre appareil</h2>
        <p>${esc(kicked)} Une seule connexion à la fois par compte : c'est ce qui empêche quelqu'un d'autre de jouer sous ton pseudo.</p>
        <div class="row2"><button class="main" id="retake">Reprendre ici</button><button class="ghost" id="logout2">Changer de compte</button></div></section></div></div>`;
  }

  /* ---------- classement ---------- */
  function renderBoard() {
    if (!board) tx.emit('leaderboard');
    const b = board || { top: [], me: null };
    const row = (p, r, mine) => `<tr class="${mine ? 'lbme' : ''}"><td>${r}</td><td>${esc(p.name)}</td><td>${p.wins}</td><td>${p.games}</td><td>${p.points}</td><td>${p.best == null ? '–' : p.best}</td><td>${p.tournaments_won}</td></tr>`;
    const inTop = b.me && b.top.some(p => p.id === b.me.id);
    app.innerHTML = `<div class="page">${brand('<button class="ghost" id="home">Accueil</button>')}<div class="wrap">
      <section class="hero sm fade"><div><div class="eyebrow">Salon 3</div><h1>Le classement</h1><p>Toutes les soirées confondues : d'abord les victoires, puis les points.</p></div></section>
      ${b.me ? `<div class="stats fade d1">
        <div class="blk stat"><div class="lab">Ton rang</div><b>${b.me.games || b.me.tournaments_won ? b.me.rank : '–'}</b><small>${b.me.games} partie${b.me.games > 1 ? 's' : ''}</small></div>
        <div class="blk stat"><div class="lab">Victoires</div><b>${b.me.wins}</b><small>${b.me.points} points au total</small></div>
        <div class="blk stat"><div class="lab">Tournois</div><b>${b.me.tournaments_won}</b><small>${b.me.versements_justes} triche${b.me.versements_justes > 1 ? 's' : ''} démasquée${b.me.versements_justes > 1 ? 's' : ''}</small></div>
      </div>` : ''}
      <section class="sect fade d2"><div class="eyebrow">Top 20</div><h2>Les meilleurs joueurs</h2>
        ${!board ? '<p class="meta">Chargement…</p>' : b.top.length ? `<div class="scroll"><table class="lb"><thead><tr><th>#</th><th>Joueur</th><th>Vict.</th><th>Parties</th><th>Points</th><th>Record</th><th>Tournois</th></tr></thead><tbody>
          ${b.top.map((p, i) => row(p, i + 1, b.me && p.id === b.me.id)).join('')}
          ${b.me && !inTop && (b.me.games || b.me.tournaments_won) ? row(b.me, b.me.rank, true) : ''}
        </tbody></table></div>` : '<p class="meta">Personne n\'a encore fini de partie. Le premier vainqueur ouvrira le classement.</p>'}
      </section></div></div>`;
  }

  /* ---------- accueil : deux salons ---------- */
  function renderHome() {
    const seated = lobby.reduce((a, t) => a + t.humans, 0);
    const live = lobby.filter(t => !['waiting', 'gameOver'].includes(t.phase)).length;
    const openT = tours.filter(t => t.state !== 'done').length;
    app.innerHTML = `<div class="page">${brand(installBtn() + (ONLINE ? '<button class="ghost" id="logout">Se déconnecter</button>' : '<button class="ghost" id="rename">Pseudo</button>'))}<div class="wrap">
      <section class="hero sm fade"><div><div class="eyebrow">Bienvenue</div><h1>Bonsoir, ${esc(name)}</h1><p>Choisis ton salon : une partie entre amis, ou un tournoi pour la soirée.</p></div></section>
      <div class="sections fade d1">
        <button class="blk sectbtn" data-section="tables"><div class="lab">Salon 1</div><h2>Tables libres</h2><p>${lobby.length || 13} tables. On s'assoit où on veut, entre amis ou avec des bots.</p>
          <span class="chip">${live ? '<span class="pulse"></span>' : ''}${seated} joueur${seated > 1 ? 's' : ''} · ${live} partie${live > 1 ? 's' : ''} en cours</span></button>
        <button class="blk sectbtn" data-section="tours"><div class="lab">Salon 2</div><h2>Tournois</h2><p>Une soirée en pyramide sur plusieurs tables, jusqu'au vainqueur de la soirée.</p>
          <span class="chip">${openT ? '<span class="pulse"></span>' : ''}${openT} tournoi${openT > 1 ? 's' : ''} ouvert${openT > 1 ? 's' : ''}</span></button>
        ${ONLINE ? `<button class="blk sectbtn" data-section="board"><div class="lab">Salon 3</div><h2>Classement</h2><p>Les meilleurs joueurs de toutes les soirées : victoires, points, tournois gagnés.</p>
          <span class="chip">Ton compte : ${esc(name)}</span></button>` : ''}
      </div>${RULES}</div></div>${iosModal()}`;
  }

  /* ---------- tournois ---------- */
  const FORMULA = { four: '4 joueurs par table', three: '3 joueurs + 1 bot par table' };
  const tourLink = code => location.origin + location.pathname + '#tournoi-' + code;
  const tourState = t => t.state === 'waiting' ? 'Inscriptions' : t.state === 'running' ? 'En cours' : 'Terminé';
  function renderTours() {
    app.innerHTML = `<div class="page">${brand('<button class="ghost" id="home">Accueil</button>')}<div class="wrap">
      <section class="hero sm fade"><div><div class="eyebrow">Salon 2</div><h1>Les tournois</h1><p>Crée un tournoi, envoie le lien, et l'arbitre installe tout le monde sur les tables au fil des tours.</p></div></section>
      <section class="blk tcreate fade d1"><div class="eyebrow">Nouveau tournoi</div>
        <form id="tcreate">
          <div><div class="lab">Nom</div><input type="text" id="tname" maxlength="30" placeholder="Tournoi de ${esc(name)}" value="${esc(tf.name)}" aria-label="Nom du tournoi"></div>
          <div><div class="lab">Limite de points · la même à tous les tours</div><div class="limits">${[100, 150, 300].map(v => `<button type="button" class="${tf.limit === v ? 'on' : ''}" data-tlimit="${v}">${v}</button>`).join('')}
            <input type="number" id="tlim" inputmode="numeric" min="20" max="2000" placeholder="Autre" aria-label="Autre limite" value="${[100, 150, 300].includes(tf.limit) ? '' : tf.limit}"></div></div>
          <div><div class="lab">Formule</div><div class="formula">${Object.keys(FORMULA).map(k => `<button type="button" class="box ${tf.formula === k ? 'on' : ''}" data-formula="${k}"><strong>${FORMULA[k]}</strong><small>${k === 'four' ? 'Les bots complètent seulement s\'il manque du monde.' : 'Un bot à chaque table, pour plus de challenge.'}</small></button>`).join('')}</div></div>
          <button class="main">Créer le tournoi</button>
        </form></section>
      <section class="sect fade d2"><div class="eyebrow">En ce moment</div><h2>Tournois ouverts</h2>
        ${tours.length ? `<div class="tlist">${tours.map(t => `<article class="blk trow"><div><div class="lab">${tourState(t)} · code ${esc(t.code)}</div><h3>${esc(t.name)}</h3><p class="meta">Organisé par ${esc(t.orgName)} · ${t.players} inscrit${t.players > 1 ? 's' : ''} · ${FORMULA[t.formula] || ''} · ${t.limit} pts</p></div>
          <button class="${t.state === 'waiting' ? 'main' : ''}" data-tjoin="${esc(t.code)}">${t.state === 'waiting' ? 'S\'inscrire' : 'Voir le tableau'}</button></article>`).join('')}</div>`
          : '<div class="blk empty"><p>Aucun tournoi pour l\'instant. Crée le premier et envoie le lien à tes amis.</p></div>'}
      </section></div></div>`;
  }

  function bracketHTML(T) {
    if (!T.rounds.length) return '';
    return `<div class="bracket">${T.rounds.map(r => `<div class="round"><div class="eyebrow">Tour ${r.n}</div>${r.groups.map(g => `<div class="grp ${g.final ? 'fin' : ''}"><div class="lab">${esc(g.label)}</div>${g.tables.map(t => `<div class="btab ${t.done ? 'done' : 'live'}">
        ${t.players.map(p => `<div class="bpl ${p.up ? 'up' : ''} ${p.me ? 'me' : ''} ${p.bot ? 'bot' : ''}"><span>${p.rank ? p.rank + '. ' : ''}${esc(p.name)}${p.bot ? ' · bot' : ''}</span><b>${p.score}</b></div>`).join('')}
        <small>${t.done ? 'Terminée' : '<span class="pulse"></span>En jeu'}</small></div>`).join('')}</div>`).join('')}</div>`).join('')}</div>`;
  }
  function podiumHTML(T) {
    if (!T.podium.length) return '';
    const place = i => i === 0 ? '1er' : (i + 1) + 'e';
    return `<section class="blk wbox fade"><div class="eyebrow">Classement final</div><h2>${esc(T.podium[0])} remporte la soirée</h2>
      <div class="podium">${T.podium.map((n, i) => `<div><b>${place(i)}</b><span>${esc(n)}</span><span></span></div>`).join('')}</div></section>`;
  }
  function renderTour() {
    const T = tour;
    const n = T.players.length, size = T.formula === 'three' ? 3 : 4;
    const k = Math.max(1, Math.ceil(n / size));
    app.innerHTML = `<div class="page">${brand(`<button class="ghost" id="tback">${T.state === 'waiting' ? 'Quitter' : 'Tournois'}</button>`)}<div class="wrap">
      <section class="hero sm fade"><div><div class="eyebrow">Tournoi · code ${esc(T.code)}</div><h1>${esc(T.name)}</h1><p>${FORMULA[T.formula]} · objectif ${T.limit} points à chaque tour · organisé par ${esc(T.orgName)}</p>
        ${T.state === 'running' ? '<div class="chip"><span class="pulse"></span>Tournoi en cours</div>' : ''}</div></section>
      ${T.state === 'waiting' ? `<section class="blk wbox fade d1"><div><div class="eyebrow">Salle d'attente</div><h2>${n} inscrit${n > 1 ? 's' : ''}</h2><p>${n >= 2 ? 'Au départ : ' + k + ' table' + (k > 1 ? 's' : '') + (T.formula === 'three' ? ', un bot à chaque table.' : '.') : 'Il faut au moins 2 joueurs.'}</p></div>
        <div class="tplayers">${T.players.map(p => `<span class="chip">${esc(p)}</span>`).join('')}</div>
        <div class="invite"><button class="main" id="tinvite">Inviter des amis</button><code>${esc(tourLink(T.code))}</code></div>
        ${T.isOrg ? `<button class="main" id="tstart" ${n < 2 ? 'disabled' : ''}>Lancer le tournoi (${n} joueur${n > 1 ? 's' : ''})</button>` : `<p>${esc(T.orgName)} lance le tournoi quand tout le monde est là.</p>`}
        ${T.registered ? '' : '<p class="warn">Tu n\'es pas inscrit à ce tournoi.</p>'}</section>` : ''}
      ${T.myTable != null ? `<div class="fade"><button class="main wide" data-join="${T.myTable}">Rejoindre ma table</button></div>` : ''}
      ${T.state === 'done' ? podiumHTML(T) : ''}
      ${T.rounds.length ? `<section class="sect fade d2"><div class="eyebrow">Le tableau</div><h2>La pyramide</h2><p class="meta">Surlignés : les joueurs qui montent chez les gagnants. Les bots ne montent jamais.</p><div class="scroll">${bracketHTML(T)}</div></section>` : ''}
    </div></div>`;
  }
  async function shareUrl(url, text) {
    try { if (navigator.share && !window.PIQUE_LOCAL) { await navigator.share({ title: 'Pique', text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); toast('Lien copié. Envoie-le à tes amis.'); } catch (e) { toast('Copie le lien affiché sous le bouton.'); }
  }

  function iosModal() {
    if (!iosHelp) return '';
    return `<div class="veil" data-close="ios"><div class="modal"><div class="eyebrow">Appli</div><h2>Installer sur iPhone</h2>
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

  let lastFk = null, lastVerseId = 0;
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
    const vmic = j => s.voice && s.voice[j] ? `<span class="vmic" data-vseat="${j}">${ic('mic', 12)}</span>${j !== me && s.seats[j] ? `<button class="vdeaf ${isDeaf(j) ? 'off' : ''}" data-deaf="${j}" aria-label="${isDeaf(j) ? 'Réentendre' : 'Ne plus entendre'} ${nm(j)}" title="${isDeaf(j) ? 'Réentendre ce joueur' : 'Ne plus entendre ce joueur'}">${ic(isDeaf(j) ? 'mute' : 'sound', 12)}</button>` : ''}` : '';
    const bidOf = j => s.finalBids ? s.finalBids[j] : s.bids[j];
    const line = j => {
      const b = bidOf(j);
      if (b != null) return `Annonce ${b}${s.finalBids && s.surmK ? ' (+' + s.surmK + ')' : ''} · Plis ${s.won[j]}`;
      return s.phase === 'bidding' ? 'Réfléchit…' : (s.seats[j] && s.seats[j].bot ? 'Bot' : '');
    };

    const f = forcedSuit();
    const fk = f ? s.tricksPlayed + ':' + s.trick.length : null;
    if (f && fk !== lastFk) { selSuit = f; chosen = null; }
    lastFk = fk;
    if (selSuit && !s.hand.some(c => c[0] === selSuit)) selSuit = null;
    if (chosen && !s.hand.includes(chosen)) chosen = null;
    qsel = qsel.filter(c => s.hand.includes(c));
    if (qmode && !['playing', 'trickEnd'].includes(s.phase)) { qmode = false; qsel = []; }

    const seatLab = j => j === s.host && !s.tour ? 'Hôte' : (s.seats[j] && s.seats[j].bot ? 'Bot' : 'Joueur');
    const opp = j => {
      const p = s.seats[j], pos = 'o-' + P[rel(j)];
      if (!p) return `<div class="opp empty ${pos}"><div class="lab">Place ${j + 1}</div><div><b>Libre</b></div><small>${s.bots ? 'un bot la prendra' : 'en attente'}</small></div>`;
      const turn = inPlay && s.turn === j;
      return `<div class="opp ${pos} ${turn ? 'turn' : ''} ${s.trickWinner === j ? 'win' : ''}">
        <div class="lab">${seatLab(j)}${j === s.dealer && s.phase !== 'waiting' ? ' · donne' : ''}</div>
        <div class="nmrow"><b>${nm(j)}</b>${vmic(j)}</div><span class="sc">${s.scores[j]}</span>
        <small>${line(j) || '&nbsp;'}</small>
        ${s.canVerse ? `<button class="verse" data-verse="${j}" aria-label="Verser contre ${nm(j)}" title="Verser contre ${nm(j)}">Verser</button>` : ''}
        ${turn && !p.bot ? '<div class="tbar"><i></i></div>' : ''}</div>`;
    };

    let mid = '';
    if (s.phase === 'waiting') mid = waitingHTML();
    else if (s.phase === 'bidding') {
      const sum = s.bids.reduce((a, b) => a + (b || 0), 0);
      mid = `<div class="center"><div class="msg"><div class="eyebrow">Tour d'annonces</div><h3>Annonces</h3><p>${s.turn === me ? 'À toi d\'annoncer' : nm(s.turn) + ' annonce…'}</p><p>Total annoncé : ${sum} sur 13</p></div></div>`;
    } else if (s.phase === 'confirm') {
      const sum = s.bids.reduce((a, b) => a + b, 0);
      mid = `<div class="center"><div class="msg"><div class="eyebrow">Annonces faites · ${sum} sur 13</div><h3>La partie va bientôt démarrer</h3><p class="cd"><b id="cd">5</b> s</p><p>Annonces modifiables jusqu'à la première carte.</p></div></div>`;
    } else if (s.phase === 'surmontage') {
      const sum = s.bids.reduce((a, b) => a + b, 0);
      mid = `<div class="center"><div class="surm"><div class="eyebrow">L'arbitre ajuste</div><b>Surmontage</b><span>${13 - sum} plis en l'air : tout le monde +${s.surmK}</span></div></div>`;
    } else if (['playing', 'trickEnd'].includes(s.phase)) {
      if (!s.trick.length) prevTrick = 0;
      mid = `<div class="trick">${s.trick.map((t, i) => `<div class="tc at-${P[rel(t.seat)]} ${i >= prevTrick ? 'in' : ''} ${s.trickWinner === t.seat ? 'best' : ''}"><div class="card">${C.face(t.card)}</div></div>`).join('')}</div>`;
      prevTrick = s.trick.length;
    } else if (s.phase === 'gameOver') mid = `<div class="center"><div class="msg"><div class="eyebrow">Fin</div><h3>Partie terminée</h3></div></div>`;

    const logTxt = (['playing', 'trickEnd'].includes(s.phase) ? 'Pli ' + Math.min(13, s.tricksPlayed + 1) + ' sur 13 · ' : '') + (s.log[s.log.length - 1] || '');

    const acts = [];
    if (s.phase === 'bidding' && s.turn === me) {
      acts.push(`<div class="bidgrid"><span class="lab">Ton annonce · combien de plis ?</span>${[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(v => `<button data-bid="${v}">${v}</button>`).join('')}</div>`);
    } else if (s.canRebid) {
      const cur = s.surmLocked && s.finalBids ? s.finalBids[me] : s.bids[me];
      acts.push(`<div class="bidgrid rebid"><span class="lab">${s.surmLocked ? 'Surmontage acquis · tu peux seulement augmenter' : 'Modifier mon annonce'} · actuelle ${cur}</span>${[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(v => `<button data-rebid="${v}" class="${v === cur ? 'on' : ''}" ${v < (s.rebidMin || 2) ? 'disabled' : ''}>${v}</button>`).join('')}</div>`);
    }
    const playing = ['playing', 'trickEnd'].includes(s.phase) && me >= 0;
    const myLead = me >= 0 && ((s.phase === 'playing' && s.turn === me && !s.trick.length) || (s.phase === 'trickEnd' && s.trickWinner === me));
    if (qmode && playing) {
      acts.push(`<span class="say"><i>Abattre :</i> choisis tes cartes dans l'ordre${qsel.length ? ' (' + qsel.length + ')' : ''} : elles partiront une par une à chaque pli que tu entames.</span><button class="main" id="q-ok" ${qsel.length ? '' : 'disabled'}>Abattre</button><button id="q-cancel">Annuler</button>`);
    } else {
      if (myPlay()) acts.push(chosen && s.legal.includes(chosen) ? `<button class="main" id="play">Jouer ${E.cardName(chosen)}</button>` : `<span class="say"><i>À toi de jouer.</i> Touche une carte deux fois.</span>`);
      if (playing && s.hand.length > 1 && s.myQueue && s.myQueue.length) acts.push(`<span class="chip">Série : ${s.myQueue.length}</span><button id="q-clear">Arrêter</button>`);
      else if (playing && s.hand.length > 1 && myLead) acts.push(`<button id="q-start" title="Choisis tes cartes dans l'ordre : elles partiront une par une à chaque pli que tu entames">Abattre</button>`);
    }

    const counts = { S: 0, H: 0, C: 0, D: 0 };
    s.hand.forEach(c => counts[c[0]]++);
    const tabs = s.hand.length ? `<div class="tabs">${['S', 'H', 'C', 'D'].map(x => `<button class="${x === 'H' || x === 'D' ? 'r' : ''} ${selSuit === x ? 'on' : ''}" data-suit="${x}" aria-label="${E.SUIT_NAMES[x]}" ${!counts[x] ? 'disabled' : ''}>${C.icon(x)}<span>${counts[x]}</span></button>`).join('')}</div>` : '';

    const mine = me >= 0 && s.seats[me] ? `<div class="mine ${inPlay && s.turn === me ? 'turn' : ''}"><div><div class="lab">Toi${me === s.host && !s.tour ? ' · hôte' : ''}${me === s.dealer ? ' · donne' : ''}</div><b>${nm(me)}</b>${vmic(me)}<small>${line(me) || '&nbsp;'}</small></div><span class="sc">${s.scores[me]}</span></div>` : '';

    app.innerHTML = `<div class="game ${myPlay() || qmode ? 'myturn' : ''} ${['playing', 'trickEnd'].includes(s.phase) ? 'inplay' : ''}">
      <header class="topbar bar">${s.tour ? '<button class="ghost" id="tview">Tournoi</button>' : `<button class="ghost" id="back">${backArmed ? 'Quitter ? Un bot jouera' : 'Salon'}</button>`}
        <div class="t"><b>${esc(s.name)}</b><span>${s.tour ? esc(s.tour.tournament || 'Tournoi') + ' · ' + s.limit + ' pts' : 'Objectif ' + s.limit + ' pts'}${s.tiebreak ? ' · départage' : ''}</span></div>
        <button class="ghost" id="sheet">Scores</button></header>
      <section class="board ph-${s.phase}">${[1, 2, 3].map(r => opp(at(r))).join('')}${mid}${s.phase !== 'waiting' ? `<div class="log">${esc(logTxt)}</div>` : ''}</section>
      <section class="dock">
        <div class="me">${s.phase !== 'waiting' ? mine : ''}${s.canBole && s.phase !== 'bole' ? '<button class="bole" id="bole">Déclarer bolé</button>' : ''}${toolsHTML()}</div>
        ${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}
        ${tabs}<div id="handslot"></div>
      </section>
      ${modal()}
    </div>`;
    const slot = document.getElementById('handslot');
    slot.replaceWith(handEl);
    const veil = app.querySelector('.veil');
    const vk = veil ? (veil.querySelector('.eyebrow') || {}).textContent + '|' + (veil.querySelector('h2') || {}).textContent : '';
    if (veil && vk === lastVeil) veil.classList.add('still');
    lastVeil = vk;
    syncHist();
    const board = app.querySelector('.board');
    if (board) { board.appendChild(chatEl); board.appendChild(tlogEl); }
    const tr = ['playing', 'trickEnd'].includes(s.phase) ? s.trick : [];
    const SY = { S: '♠', H: '♥', C: '♣', D: '♦' };
    tlogEl.innerHTML = tr.map((t, i) => { const su = t.card[0], r = +t.card.slice(1); return `<span><b>${i + 1}</b><i class="${su === 'H' || su === 'D' ? 'red' : ''}">${SY[su]}</i>${({ 11: "J", 12: "Q", 13: "K", 14: "A" })[r] || r}</span>`; }).join('');
    tlogEl.style.display = tr.length ? '' : 'none';
    placeTlog();
    markSpeaking();
    handEl.style.display = s.hand.length ? '' : 'none';
    syncHand();
  }

  function waitingHTML() {
    const s = st, me = s.mySeat;
    const humans = s.seats.filter(x => x && !x.bot).length;
    const host = s.host === me;
    const missing = 4 - humans;
    const blocked = missing > 0 && !s.bots;
    return `<div class="wait"><div class="blk wbox fade">
      <div><div class="eyebrow">Salle d'attente</div><h2>${esc(s.name)}</h2><p>${humans} joueur${humans > 1 ? 's' : ''} sur 4 autour de la table.</p></div>
      <div class="places">${s.seats.map((p, j) => `<div class="box"><div class="lab">Place ${j + 1}${p && j === s.host ? ' · hôte' : ''}</div>${p ? `<strong>${esc(p.name)}${j === me ? ' (toi)' : ''}</strong>` : '<strong class="off">Libre</strong>'}</div>`).join('')}</div>
      <div class="invite"><button class="main" id="invite">Inviter des amis</button><code>${esc(link(s.id))}</code></div>
      ${host ? `<div><div class="lab">Limite de points</div><div class="limits">${[100, 150, 300].map(v => `<button class="${s.limit === v ? 'on' : ''}" data-limit="${v}">${v}</button>`).join('')}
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
      if (c === chosen) e.style.zIndex = 200;
      e.classList.toggle('dim', !!selSuit && c[0] !== selSuit && c !== chosen);
      e.classList.toggle('no', play && !legal.has(c) && !(selSuit && c[0] !== selSuit));
      e.classList.toggle('chosen', c === chosen);
      const ql = qmode ? qsel : (st.myQueue || []);
      const qi = ql.indexOf(c);
      if (qi >= 0) e.dataset.q = qi + 1; else delete e.dataset.q;
      e.classList.toggle('queued', qi >= 0);
    });
  }
  const handObs = new ResizeObserver(layoutHand);
  handObs.observe(handEl);

  /* 1er toucher : la carte est choisie. 2e toucher sur la même : elle est jouée. */
  let sentCard = null, sentAt = 0;
  function tapCard(c) {
    if (!st || !st.hand.includes(c)) return;
    if (qmode) { const k = qsel.indexOf(c); k >= 0 ? qsel.splice(k, 1) : qsel.push(c); return renderTable(); }
    if (chosen !== c) { chosen = c; return renderTable(); }
    if (!myPlay()) return toast('Attends ton tour.');
    if (!st.legal.includes(c)) {
      const f = forcedSuit();
      return toast(f ? 'Tu dois fournir à ' + E.SUIT_NAMES[f] + '.' : 'Tu dois fournir la couleur demandée.');
    }
    playCard(c);
  }
  function playCard(c) {
    const now = Date.now();
    if (sentCard === c && now - sentAt < 2500) return;
    sentCard = c; sentAt = now; chosen = null;
    act({ type: 'play', card: c });
  }
  let press = null;
  handEl.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-card]');
    press = b ? { c: b.dataset.card, x: e.clientX, y: e.clientY, id: e.pointerId, long: false } : null;
    if (press && st && st.hand.length > 1 && !qmode && ((st.phase === 'playing' && st.turn === st.mySeat && !st.trick.length) || (st.phase === 'trickEnd' && st.trickWinner === st.mySeat))) {
      const pr = press;
      pr.t = setTimeout(() => { if (press !== pr) return; pr.long = true; qmode = true; qsel = [pr.c]; chosen = null; if (navigator.vibrate) navigator.vibrate(15); renderTable(); }, 550);
    }
  }, { passive: true });
  handEl.addEventListener('pointerup', e => {
    const p = press; press = null;
    if (p) clearTimeout(p.t);
    if (!p || p.id !== e.pointerId || p.long) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 12) return;
    tapCard(p.c);
  });
  handEl.addEventListener('pointercancel', () => { if (press) clearTimeout(press.t); press = null; });
  handEl.addEventListener('pointermove', e => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 12) clearTimeout(press.t); }, { passive: true });
  handEl.addEventListener('contextmenu', e => e.preventDefault());

  /* ---------- fenêtres ---------- */
  function modal() {
    const s = st, me = s.mySeat;
    const nm = j => s.seats[j] ? esc(s.seats[j].name) : '?';
    if (bracket && tour) return `<div class="veil" data-close="bracket"><div class="modal wide"><div class="eyebrow">Tournoi · ${esc(tour.name)}</div><h2>Le tableau</h2>
        <div class="scroll">${bracketHTML(tour) || '<p>Le tableau apparaît au lancement.</p>'}</div>
        <div class="btns"><button id="closebracket">Fermer</button><button id="leaveT">Quitter la table</button></div><p class="nexth">Si tu quittes la table, un bot joue à ta place ; « Rejoindre ma table » te la rend.</p></div></div>`;
    if (iosHelp) return iosModal();
    if (sheet) return `<div class="veil" data-close="sheet"><div class="modal"><div class="eyebrow">Partie</div><h2>Feuille de scores</h2>${sheetTable()}<div class="btns"><button id="closesheet">Fermer</button></div></div></div>`;
    if ((s.phase === 'bole' || s.phase === 'boleResult') && s.bole) {
      const b = s.bole, dn = nm(b.seat);
      let body = '';
      if (b.result === 'accepte') body = `<p class="verdict">Personne n'a versé contre ${dn}. La main est annulée, on redistribue.</p>`;
      else if (b.result === 'valable') body = `<p class="verdict">L'arbitre a vérifié : le jeu est bien bolé (${esc(b.reason)}). ${b.penalty ? '-10 pour ' + b.penalty.map((p, j) => p < 0 ? nm(j) : null).filter(Boolean).join(' et ') + ', qui a versé à tort. ' : ''}On redistribue.</p>`;
      else if (b.result === 'triche') body = `<p class="verdict bad">Triche ! ${dn} n'avait pas de jeu bolé : ${dn} prend -20. La main reprend là où elle en était.</p>`;
      else if (b.seat === me) body = `<p>Les autres examinent tes cartes. Si personne ne verse contre toi, on redistribue.</p><div class="tbar" style="margin-top:10px"><i class="bb"></i></div>`;
      else if (!b.votes[me]) body = `<p>Regarde bien ses cartes. Le jeu est-il vraiment bolé : 7 cartes d'une même famille, ou aucun pique ?</p>
        <div class="tbar" style="margin-top:10px"><i class="bb"></i></div>
        <div class="btns"><button id="vok">Valider</button><button class="main" id="vno">Verser contre ${dn}</button></div>`;
      else body = `<p>Tu as répondu. En attente des autres…</p><div class="tbar" style="margin-top:10px"><i class="bb"></i></div>`;
      const votes = b.result ? '' : `<div class="votes">${[0, 1, 2, 3].filter(j => j !== b.seat).map(j => `<span class="${b.votes[j] === 'denonce' ? 'd' : ''}">${nm(j)} : ${b.votes[j] === 'denonce' ? 'verse' : b.votes[j] ? 'valide' : '…'}</span>`).join('')}</div>`;
      return `<div class="veil"><div class="modal"><div class="eyebrow">Arbitre · contrôle</div><h2>${dn} déclare le jeu bolé</h2>
        <div class="reveal">${sortAsc(b.hand).map(c => `<div class="card">${C.face(c)}</div>`).join('')}</div>${body}${votes}</div></div>`;
    }
    if (s.phase === 'verseResult' && s.verse && s.verse.found) {
      const v = s.verse, tn = nm(v.target);
      const how = v.card[0] === 'S' ? 'a coupé à pique (' + E.cardName(v.card) + ')' : 'a joué ' + E.cardName(v.card);
      const surm = v.kind === 'surm' || v.kind === 'coupe', coupe = v.kind === 'coupe';
      return `<div class="veil"><div class="modal"><div class="eyebrow">Arbitre · ${coupe ? 'coupe' : surm ? 'surmontage' : 'renonce'}</div><h2>${nm(v.by)} verse contre ${tn}</h2>
        <p class="verdict bad">${coupe ? `Faute ! ${tn} n'a pas piqué au pli ${v.trick} : il a mis ${E.cardName(v.card)} alors qu'il n'avait plus de ${E.SUIT_NAMES[v.lead]} et avait ${v.higher ? E.cardName(v.higher) : 'du pique'}.` : surm ? `Faute ! ${tn} n'a pas surmonté à pique au pli ${v.trick} : il a mis ${E.cardName(v.card)} alors qu'il avait ${v.higher ? E.cardName(v.higher) : 'un pique plus fort'}.` : `Renonce ! ${tn} ${how} au pli ${v.trick} alors qu'il avait du ${E.SUIT_NAMES[v.lead]}.`}</p>
        <p>${tn} perd 10 fois son annonce, chacun des autres gagne 10 fois la sienne. On redistribue.</p>
        <div class="votes">${v.pts.map((p, j) => `<span class="${p < 0 ? 'd' : ''}">${nm(j)} ${p > 0 ? '+' : ''}${p}</span>`).join('')}</div>
        <div class="tbar" style="margin-top:12px"><i></i></div></div></div>`;
    }
    if (s.phase === 'handEnd' && s.handResult) {
      const h = s.handResult;
      return `<div class="veil"><div class="modal"><div class="eyebrow">Résultat</div><h2>Fin de la main</h2>${h.surm ? `<p>Surmontage de +${h.surm} sur cette main.</p>` : ''}
        <div class="scroll"><table><thead><tr><th>Joueur</th><th>Annonce</th><th>Plis</th><th>Points</th><th>Total</th></tr></thead><tbody>
        ${[0, 1, 2, 3].map(j => `<tr><td>${nm(j)}</td><td>${h.bids[j]}</td><td>${h.won[j]}</td><td class="${h.pts[j] > 0 ? 'p' : 'n'}">${h.pts[j] > 0 ? '+' : ''}${h.pts[j]}</td><td>${s.scores[j]}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="tbar" style="margin-top:12px"><i></i></div>
        <p class="nexth">Main suivante dans un instant…</p></div></div>`;
    }
    if (s.phase === 'gameOver' && s.ranking && s.tour) {
      const place = ['1er', '2e', '3e', '4e'];
      return `<div class="veil"><div class="modal"><div class="eyebrow">Tournoi · ${esc(s.name)}</div><h2>${nm(s.ranking[0])} gagne la table</h2>
        <div class="podium">${s.ranking.map((j, i) => `<div><b>${place[i]}</b><span>${nm(j)}${s.seats[j] && s.seats[j].human === false ? ' · bot' : ''}</span><span class="pts">${s.scores[j]}</span></div>`).join('')}</div>
        ${tour && tour.state === 'done' ? `<p>Le tournoi est terminé : ${esc(tour.podium[0] || '')} remporte la soirée.</p><div class="btns"><button class="main" id="leaveT">Voir le classement final</button><button id="tview">Voir le tableau</button></div>`
          : `<p>Attends la fin des autres tables : le tour suivant démarre tout seul et tu seras envoyé sur ta nouvelle table.</p>
        <div class="btns"><button class="main" id="tview">Voir le tableau</button><button id="sheetbtn">Feuille de scores</button></div>`}</div></div>`;
    }
    if (s.phase === 'gameOver' && s.ranking) {
      const place = ['1er', '2e', '3e', '4e'];
      return `<div class="veil"><div class="modal"><div class="eyebrow">Fin de partie</div><h2>${nm(s.ranking[0])} gagne la partie</h2><p>Objectif : ${s.limit} points.</p>
        <div class="podium">${s.ranking.map((j, i) => `<div><b>${place[i]}</b><span>${nm(j)}${s.seats[j] && s.seats[j].bot ? ' · bot' : ''}</span><span class="pts">${s.scores[j]}</span></div>`).join('')}</div>
        ${s.host === me ? '<div class="btns"><button class="main" id="again">Rejouer</button><button id="reset">Changer les réglages</button><button id="sheetbtn">Feuille de scores</button><button id="quit">Retour au salon</button></div>' : `<p>${nm(s.host)} peut relancer une partie.</p><div class="btns"><button class="main" id="quit">Retour au salon</button><button id="sheetbtn">Feuille de scores</button></div>`}</div></div>`;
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
      ${s.history.map(h => `<tr><td>${h.type === 'triche' ? 'Faux bolé' : h.type === 'renonce' ? 'Renonce' : h.type === 'verseTort' ? 'Versé à tort' : ++n}</td>${h.pts.map((p, j) => cell(p, h.type === 'main' ? `<small>${h.bids[j]}/${h.won[j]}</small> ` : '')).join('')}</tr>`).join('')}
      </tbody><tfoot><tr><td>Total</td>${s.scores.map(x => `<td>${x}</td>`).join('')}</tr></tfoot></table></div>
      <p style="font-size:13px;margin-top:8px">Chaque case : annonce / plis faits, puis les points.</p>`;
  }

  setInterval(() => {
    const now = performance.now();
    document.querySelectorAll('.tbar i:not(.bb)').forEach(i => { i.style.width = Math.max(0, (tEnd - now) / tTotal * 100) + '%'; });
    const cd = document.getElementById('cd');
    if (cd) cd.textContent = Math.max(0, Math.ceil((tEnd - now) / 1000));
    document.querySelectorAll('.tbar i.bb').forEach(i => { i.style.width = Math.max(0, (bEnd - now) / 20000 * 100) + '%'; });
  }, 200);


  /* ---------- outils : chat, vocal, musique, sons ---------- */
  function toolsHTML() {
    return `<div class="tools">
      <button class="ic" id="t-chat" aria-label="Écrire un message" title="Écrire">${ic('chat')}</button>
      <button class="ic ${V.on ? 'on' : ''}" id="t-voice" aria-label="${V.on ? 'Quitter le vocal' : 'Rejoindre le vocal'}" title="${V.on ? 'Quitter le vocal' : 'Rejoindre le vocal'}">${ic(V.on ? 'phone' : 'mic')}</button>
      ${V.on ? `<button class="ic ${M.el ? 'on' : ''}" id="t-music" aria-label="${M.el ? 'Arrêter la musique' : 'Lancer une musique pour la table'}" title="${M.el ? 'Arrêter la musique' : 'Musique pour la table'}">${ic('music')}</button>` : ''}
      ${V.on && M.el && M.list.length > 1 ? `<button class="ic" id="t-next" aria-label="Morceau suivant" title="Morceau suivant">${ic('next')}</button>` : ''}
      ${V.on ? `<button class="ic ${V.muted ? 'off' : ''}" id="t-mute" aria-label="${V.muted ? 'Réactiver mon micro' : 'Couper mon micro'}" title="${V.muted ? 'Réactiver mon micro' : 'Couper mon micro'}"><span class="vme" data-vseat="me">${ic(V.muted ? 'micoff' : 'mic')}</span></button>` : ''}
      <button class="ic ${A.sfx ? '' : 'off'}" id="t-sound" aria-label="${A.sfx ? 'Couper les bruitages' : 'Remettre les bruitages'}" title="Bruitages">${ic(A.sfx ? 'sound' : 'mute')}</button>
    </div>`;
  }

  /* chat écrit, façon live */
  const tlogEl = document.createElement('div');
  tlogEl.className = 'tlog';
  function placeTlog() { tlogEl.style.bottom = (parseFloat(getComputedStyle(chatEl).bottom) || 30) + chatEl.offsetHeight + (chatEl.offsetHeight ? 6 : 0) + 'px'; }
  const chatEl = document.createElement('div');
  chatEl.className = 'feed'; chatEl.setAttribute('aria-live', 'polite');
  if (window.ResizeObserver) new ResizeObserver(placeTlog).observe(chatEl);
  /* saisie : une simple barre, comme avant */
  const chatForm = document.createElement('form');
  chatForm.className = 'chatbar';
  chatForm.innerHTML = '<input id="chatin" type="text" maxlength="140" autocomplete="off" enterkeyhint="send" placeholder="Écris un message à la table…" aria-label="Message"><button class="main" type="submit">Envoyer</button><button type="button" class="ghost" id="chatbarx" aria-label="Fermer la saisie">✕</button>';
  document.body.appendChild(chatForm);
  /* historique : seulement en tirant le fil vers le haut, ou en le touchant */
  const chatPanel = document.createElement('div');
  chatPanel.className = 'chatpanel';
  chatPanel.innerHTML = '<div class="cpbox"><div class="cphd"><div><div class="eyebrow">Discussion de la table</div><small>Les 30 derniers messages</small></div><button type="button" class="ghost" id="chatx" aria-label="Fermer">✕</button></div><div class="cplist"></div></div>';
  const chatList = chatPanel.querySelector('.cplist');
  document.body.appendChild(chatPanel);
  const seenChat = new Set();
  let chatTable = null;
  const chatRow = m => {
    const row = document.createElement('div');
    row.className = 'msgl';
    const b = document.createElement('b'); b.textContent = m.name;
    const t = document.createElement('span'); t.textContent = ' ' + m.text;
    row.append(b, t);
    return row;
  };
  function resetChat(tableId) {
    chatTable = tableId; seenChat.clear();
    chatEl.textContent = ''; chatList.textContent = '';
  }
  /* les 3 derniers restent ; au-delà, le plus ancien s'efface en douceur après ~4 s */
  function trimFeed() {
    const live = [...chatEl.children].filter(r => !r.dataset.going);
    live.slice(0, Math.max(0, live.length - 3)).forEach(r => {
      r.dataset.going = '1';
      setTimeout(() => { r.classList.add('old'); setTimeout(() => r.remove(), 900); }, 4000);
    });
    const all = [...chatEl.children];
    if (all.length > 6) all.slice(0, all.length - 6).forEach(r => r.remove());
  }
  function addChat(m, quiet) {
    if (!m || seenChat.has(m.id)) return;
    seenChat.add(m.id);
    const row = chatRow(m);
    if (!quiet) row.classList.add('new');
    chatEl.appendChild(row);
    if (quiet) { while (chatEl.children.length > 3) chatEl.firstElementChild.remove(); }
    else trimFeed();
    if (!quiet) requestAnimationFrame(() => requestAnimationFrame(() => row.classList.remove('new')));
    chatList.appendChild(chatRow(m));
    while (chatList.children.length > 30) chatList.firstElementChild.remove();
    if (chatPanel.classList.contains('on')) chatList.scrollTop = chatList.scrollHeight;
    if (!quiet && st && m.seat !== st.mySeat) sfx('pop');
  }
  function openChat() {
    chatForm.classList.add('on');
    const i = chatForm.querySelector('input');
    setTimeout(() => i.focus(), 30);
  }
  function openHistory() {
    chatPanel.classList.add('on');
    chatList.scrollTop = chatList.scrollHeight;
  }
  const closeChat = () => { chatPanel.classList.remove('on'); chatForm.classList.remove('on'); };
  chatEl.addEventListener('click', openHistory);
  let feedY = null;
  chatEl.addEventListener('touchstart', e => { feedY = e.touches[0].clientY; }, { passive: true });
  chatEl.addEventListener('touchmove', e => { if (feedY != null && feedY - e.touches[0].clientY > 30) { feedY = null; openHistory(); } }, { passive: true });
  chatPanel.addEventListener('click', e => { if (e.target === chatPanel || e.target.id === 'chatx') chatPanel.classList.remove('on'); });
  chatForm.addEventListener('click', e => { if (e.target.id === 'chatbarx') chatForm.classList.remove('on'); });
  chatForm.addEventListener('submit', e => {
    e.preventDefault();
    const i = chatForm.querySelector('input');
    const v = i.value.trim();
    if (!v) return;
    tx.emit('chat', { text: v.slice(0, 140) });
    i.value = '';
  });
  chatPanel.addEventListener('keydown', e => { if (e.key === 'Escape') closeChat(); });
  chatForm.addEventListener('keydown', e => { if (e.key === 'Escape') closeChat(); });

  /* chat vocal pair à pair */
  const V = { on: false, muted: false, stream: null, peers: new Map(), live: new Set(), meters: new Map() };
  window.__pqV = V;
  async function voiceJoin() {
    if (window.PIQUE_LOCAL) return toast('Le vocal marche seulement dans le jeu en ligne, pas dans la démo.');
    if (!st || st.mySeat < 0) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.RTCPeerConnection) return toast('Ce navigateur ne permet pas le vocal.');
    try {
      V.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      return toast('Micro refusé. Autorise le micro pour ce site dans les réglages du navigateur, puis réessaie.');
    }
    if (!V.ice) { try { const r = await fetch('ice.json'); V.ice = await r.json(); V.relay = V.ice.some(x => [].concat(x.urls).some(u => /^turns?:/.test(u))); } catch (e) { /* STUN seul */ } }
    V.on = true; V.muted = false;
    meter('me', V.stream);
    tx.emit('voice-join');
    toast('Tu es dans le vocal.');
    render();
  }
  function closePeers() {
    V.peers.forEach((p, seat) => dropPeer(seat));
  }
  /* musique de la table : des fichiers du téléphone (plusieurs = liste), mélangés au micro et envoyés dans le vocal */
  const M = { el: null, url: null, track: null, nodes: [], list: [], i: 0, pre: null, retry: null };
  const musicIn = document.createElement('input');
  musicIn.type = 'file'; musicIn.accept = 'audio/*,.mp3,.m4a,.aac,.ogg,.opus,.wav,.flac'; musicIn.multiple = true; musicIn.style.display = 'none';
  document.body.appendChild(musicIn);
  /* 0,1 s de silence : sert à débloquer la lecture pendant le toucher, avant l'ouverture du sélecteur */
  const SILENCE = (() => { const n = 800, b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, t) => [...t].forEach((c, k) => v.setUint8(o + k, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    return URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); })();
  const sendTrack = tr => V.peers.forEach(p => { const sd = p.pc.getSenders().find(x => x.track && x.track.kind === 'audio'); if (sd) sd.replaceTrack(tr).catch(() => {}); });
  const songName = f => f.name.replace(/\.[^.]+$/, '').slice(0, 60);
  function musicStop(quiet) {
    if (M.retry) { removeEventListener('pointerdown', M.retry); M.retry = null; }
    if (!M.el) return;
    M.el.pause(); M.el.onended = null; M.nodes.forEach(n => { try { n.disconnect(); } catch (e) { /* rien */ } });
    if (M.url) URL.revokeObjectURL(M.url);
    if (V.stream) sendTrack(V.stream.getAudioTracks()[0]);
    M.el = null; M.url = null; M.track = null; M.nodes = []; M.list = [];
    if (!quiet) { tx.emit('chat', { text: '🎵 Musique arrêtée' }); render(); }
  }
  function playSong() {
    const f = M.list[M.i];
    if (!f || !M.el) return;
    if (M.url) URL.revokeObjectURL(M.url);
    M.url = URL.createObjectURL(f); M.el.src = M.url; M.el.loop = M.list.length === 1;
    const ctx = audioCtx();
    const ask = () => {
      if (M.retry) return;
      toast('Touche l\'écran pour lancer la musique.');
      M.retry = () => { M.retry = null; try { ctx.resume(); } catch (e) { /* rien */ } go().catch(() => {}); };
      addEventListener('pointerdown', M.retry, { once: true });
    };
    /* après le sélecteur de fichiers, Android laisse souvent le son en pause : on vérifie que ça sort vraiment */
    const check = () => setTimeout(() => {
      if (!M.el || M.url !== url) return;
      const buf = new Uint8Array(M.an.fftSize); M.an.getByteTimeDomainData(buf);
      const loud = buf.some(v => Math.abs(v - 128) > 2);
      if (ctx.state !== 'running' || (!loud && !M.el.paused && M.el.currentTime > 0.5)) ask();
    }, 1500);
    const url = M.url;
    let told = false;
    const go = () => M.el.play().then(() => {
      if (M.retry) { removeEventListener('pointerdown', M.retry); M.retry = null; }
      sendTrack(M.track);
      check();
      if (told) return; told = true;
      tx.emit('chat', { text: '🎵 ' + songName(f) + (M.list.length > 1 ? ' (' + (M.i + 1) + '/' + M.list.length + ')' : '') });
      render();
    });
    go().catch(err => {
      if (err && err.name === 'NotAllowedError') ask();
      else if (M.list.length > 1) { toast('« ' + songName(f) + ' » illisible, morceau suivant.'); musicNext(); }
      else { musicStop(true); toast('Impossible de lire ce fichier.'); render(); }
    });
  }
  function musicNext() { if (!M.el || !M.list.length) return; M.i = (M.i + 1) % M.list.length; playSong(); }
  musicIn.addEventListener('change', async () => {
    const files = [...(musicIn.files || [])]; musicIn.value = '';
    if (!files.length || !V.on || !V.stream) return;
    const ctx = audioCtx(); if (!ctx) return toast('Ce navigateur ne permet pas la musique.');
    const el = M.pre || new Audio(); M.pre = null;
    musicStop(true);
    try { await ctx.resume(); } catch (e) { /* rien */ }
    const dest = ctx.createMediaStreamDestination();
    const mus = ctx.createMediaElementSource(el), gOut = ctx.createGain(), gMe = ctx.createGain(), mic = ctx.createMediaStreamSource(V.stream);
    gOut.gain.value = 0.6; gMe.gain.value = 0.5;
    M.an = ctx.createAnalyser(); gOut.connect(M.an);
    mus.connect(gOut); gOut.connect(dest); mus.connect(gMe); gMe.connect(ctx.destination); mic.connect(dest);
    M.el = el; M.nodes = [mus, gOut, gMe, mic, M.an]; M.track = dest.stream.getAudioTracks()[0];
    M.list = files; M.i = 0;
    el.onended = () => musicNext();
    playSong();
  });
  function musicToggle() {
    if (!V.on) return toast('Rejoins d\'abord le vocal : la musique passe par l\'appel.');
    if (M.el) return musicStop();
    /* pendant le toucher : réveille le son et débloque un lecteur, puis ouvre le choix des fichiers */
    try { const ctx = audioCtx(); if (ctx) ctx.resume(); } catch (e) { /* rien */ }
    if (!M.pre) { M.pre = new Audio(); M.pre.setAttribute('playsinline', ''); }
    M.pre.src = SILENCE; M.pre.play().catch(() => {});
    musicIn.click();
  }
  function voiceLeave(silent) {
    musicStop(true);
    tx.emit('voice-leave');
    closePeers();
    if (V.stream) V.stream.getTracks().forEach(t => t.stop());
    V.stream = null; V.on = false; V.muted = false;
    V.meters.clear(); V.live.clear();
    if (!silent) { toast('Tu as quitté le vocal.'); render(); }
  }
  function voiceMute() {
    if (!V.stream) return;
    V.muted = !V.muted;
    V.stream.getAudioTracks().forEach(t => { t.enabled = !V.muted; });
    render();
  }
  let deaf = new Set();
  try { deaf = new Set(JSON.parse(store.get('pq_deaf') || '[]')); } catch (e) { /* rien */ }
  const seatName = seat => st && st.seats[seat] ? st.seats[seat].name : '';
  function isDeaf(seat) { return deaf.has(seatName(seat)); }
  function applyDeaf() { V.peers.forEach((p, seat) => { if (p.audio) p.audio.muted = isDeaf(seat); }); }
  function toggleDeaf(seat) {
    const n = seatName(seat);
    if (!n) return;
    deaf.has(n) ? deaf.delete(n) : deaf.add(n);
    store.set('pq_deaf', JSON.stringify([...deaf]));
    applyDeaf();
    toast(deaf.has(n) ? 'Tu n\'entends plus ' + n + '. Ses messages écrits restent visibles.' : 'Tu entends de nouveau ' + n + '.');
    render();
  }
  function dropPeer(seat) {
    const p = V.peers.get(seat);
    if (!p) return;
    try { p.pc.close(); } catch (e) { /* déjà fermé */ }
    if (p.audio) { p.audio.srcObject = null; p.audio.remove(); }
    V.peers.delete(seat); V.meters.delete(seat); V.live.delete(seat);
  }
  function mkPeer(seat, initiator) {
    dropPeer(seat);
    const pc = new RTCPeerConnection({ iceServers: V.ice || [{ urls: 'stun:stun.l.google.com:19302' }] });
    const p = { pc, audio: null, q: [] };
    V.peers.set(seat, p);
    if (V.stream) V.stream.getTracks().forEach(t => pc.addTrack(M.track && t.kind === 'audio' ? M.track : t, V.stream));
    pc.onicecandidate = e => { if (e.candidate) tx.emit('voice-signal', { to: seat, data: { ice: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate } }); };
    pc.ontrack = e => {
      if (!p.audio) {
        p.audio = document.createElement('audio');
        p.audio.autoplay = true; p.audio.setAttribute('playsinline', '');
        document.body.appendChild(p.audio);
      }
      p.audio.srcObject = e.streams[0];
      p.audio.muted = isDeaf(seat);
      p.audio.play().catch(() => { toast('Touche l\'écran pour entendre le vocal.'); addEventListener('pointerdown', () => { if (p.audio) p.audio.play().catch(() => {}); }, { once: true }); });
      meter(seat, e.streams[0]);
    };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') { dropPeer(seat); toast('Vocal impossible avec ' + (seatName(seat) || 'un joueur') + ' : son réseau bloque l\'appel direct.' + (V.relay ? '' : ' Il faut un relais.')); } };
    if (initiator) {
      pc.onnegotiationneeded = async () => {
        try { await pc.setLocalDescription(await pc.createOffer()); tx.emit('voice-signal', { to: seat, data: { sdp: pc.localDescription.toJSON ? pc.localDescription.toJSON() : pc.localDescription } }); }
        catch (e) { /* négociation ratée */ }
      };
    }
    return p;
  }
  tx.on('voice-peers', d => { if (V.on && d && d.seats) d.seats.forEach(seat => mkPeer(seat, true)); });
  tx.on('voice-left', d => { if (d) dropPeer(d.seat); });
  tx.on('voice-signal', async d => {
    if (!V.on || !d) return;
    let p = V.peers.get(d.from);
    try {
      if (d.data.sdp) {
        if (d.data.sdp.type === 'offer') p = mkPeer(d.from, false);
        if (!p) return;
        await p.pc.setRemoteDescription(d.data.sdp);
        for (const c of p.q.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
        if (d.data.sdp.type === 'offer') {
          await p.pc.setLocalDescription(await p.pc.createAnswer());
          tx.emit('voice-signal', { to: d.from, data: { sdp: p.pc.localDescription.toJSON ? p.pc.localDescription.toJSON() : p.pc.localDescription } });
        }
      } else if (d.data.ice && p) {
        if (!p.pc.remoteDescription) p.q.push(d.data.ice);
        else await p.pc.addIceCandidate(d.data.ice).catch(() => {});
      }
    } catch (e) { /* signal invalide */ }
  });
  function meter(key, stream) {
    try {
      const ctx = audioCtx();
      if (!ctx) return;
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser(); an.fftSize = 512;
      src.connect(an);
      V.meters.set(key, { an, buf: new Uint8Array(an.fftSize) });
    } catch (e) { /* indicateur indisponible */ }
  }
  function markSpeaking() {
    document.querySelectorAll('[data-vseat]').forEach(el => {
      const k = el.dataset.vseat === 'me' ? 'me' : +el.dataset.vseat;
      const key = st && k === st.mySeat ? 'me' : k;
      el.classList.toggle('live', V.live.has(key));
    });
  }
  setInterval(() => {
    if (!V.meters.size) return;
    let changed = false;
    V.meters.forEach((m, k) => {
      m.an.getByteTimeDomainData(m.buf);
      let sum = 0;
      for (let i = 0; i < m.buf.length; i++) { const x = (m.buf[i] - 128) / 128; sum += x * x; }
      const on = Math.sqrt(sum / m.buf.length) > 0.04 && !(k === 'me' && V.muted);
      if (on !== V.live.has(k)) { changed = true; on ? V.live.add(k) : V.live.delete(k); }
    });
    if (changed) markSpeaking();
  }, 150);

  /* bruitages, générés par WebAudio */
  const A = { ctx: null, sfx: store.get('pq_sfx') !== '0', sg: null, noise: null };
  function audioCtx() {
    if (A.ctx) return A.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    A.ctx = new AC();
    A.sg = A.ctx.createGain(); A.sg.gain.value = 0.5; A.sg.connect(A.ctx.destination);
    const len = A.ctx.sampleRate * 2, nb = A.ctx.createBuffer(1, len, A.ctx.sampleRate), ch = nb.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    A.noise = nb;
    return A.ctx;
  }
  function toggleSound() {
    A.sfx = !A.sfx; store.set('pq_sfx', A.sfx ? '1' : '0');
    if (A.sfx) sfx('ding');
    render();
  }
  addEventListener('pointerdown', () => {
    const ctx = audioCtx();
    if (ctx && ctx.state === 'suspended') ctx.resume();
  }, { passive: true });
  function tone(f, at, d, vol, type) {
    const ctx = A.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, at + d);
    o.connect(g); g.connect(A.sg); o.start(at); o.stop(at + d + 0.05);
  }
  function whoosh(at, d, from, to, vol) {
    const ctx = A.ctx, n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    n.buffer = A.noise; f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + d);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + d * 0.2); g.gain.exponentialRampToValueAtTime(0.0008, at + d);
    n.connect(f); f.connect(g); g.connect(A.sg); n.start(at, Math.random()); n.stop(at + d + 0.05);
  }
  function sfx(kind) {
    if (!A.sfx) return;
    const ctx = audioCtx();
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.01;
    switch (kind) {
      case 'deal': for (let i = 0; i < 4; i++) whoosh(t + i * 0.09, 0.12, 2500, 900, 0.18); break;
      case 'card': whoosh(t, 0.07, 1800, 600, 0.3); tone(140, t, 0.09, 0.18); break;
      case 'win': tone(660, t, 0.35, 0.12); tone(990, t + 0.09, 0.45, 0.1); break;
      case 'ding': tone(1320, t, 0.5, 0.09); tone(1980, t, 0.25, 0.03); break;
      case 'surm': [523, 659, 784].forEach((f, i) => tone(f, t + i * 0.09, 0.4, 0.09)); break;
      case 'bole': tone(196, t, 0.6, 0.16, 'triangle'); tone(185, t + 0.05, 0.6, 0.1, 'triangle'); whoosh(t, 0.3, 600, 200, 0.12); break;
      case 'end': [392, 494, 587, 784].forEach((f, i) => tone(f, t + i * 0.07, 0.8, 0.07)); break;
      case 'pop': tone(880, t, 0.12, 0.05); break;
    }
  }
  function soundFor(a, b) {
    if (!b) return;
    if (!a || a.id !== b.id) return;
    const me = b.mySeat;
    if (b.phase !== a.phase) {
      if (b.phase === 'bidding') sfx('deal');
      else if (b.phase === 'trickEnd') sfx('win');
      else if (b.phase === 'surmontage') sfx('surm');
      else if (b.phase === 'bole') sfx('bole');
      else if (b.phase === 'handEnd' || b.phase === 'gameOver') sfx('end');
    }
    if (b.trick.length > a.trick.length && b.phase !== 'trickEnd') sfx('card');
    else if (b.phase === 'trickEnd' && a.phase !== 'trickEnd' && b.trick.length > a.trick.length) sfx('card');
    const myTurn = x => ['bidding', 'playing'].includes(x.phase) && x.turn === me;
    if (myTurn(b) && !myTurn(a)) setTimeout(() => sfx('ding'), 180);
  }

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
    if (e.target.id === 'tcreate') {
      const nm = (document.getElementById('tname').value || '').replace(/[<>]/g, '').trim().slice(0, 30);
      tf.name = nm;
      tourHidden = false;
      return tx.emit('tour-create', { name: nm, limit: tf.limit, formula: tf.formula });
    }
    if (e.target.id === 'login') {
      const nm = (document.getElementById('apseudo').value || '').replace(/[<>]/g, '').trim().slice(0, 18);
      const pin = (document.getElementById('apin').value || '').trim();
      if (!nm) { authErr = 'Choisis un pseudo.'; return render(); }
      if (!/^\d{4}$/.test(pin)) { authErr = 'Le code doit faire exactement 4 chiffres.'; authName = nm; return render(); }
      authName = nm; authErr = ''; authBusy = true;
      if (authStep === 'create') tx.emit('auth-register', { name: nm, pin, pin2: (document.getElementById('pin2').value || '').trim() });
      else tx.emit('auth-login', { name: nm, pin });
      return render();
    }
    const v = (document.getElementById('pseudo').value || '').replace(/[<>]/g, '').trim().slice(0, 18);
    if (!v) return toast('Choisis un pseudo.');
    name = v; store.set('pq_name', v);
    if (hello) tx.emit('rename', { name: v });
    hello = true; tx.emit('hello', { clientId, name });
    render();
  });
  app.addEventListener('change', e => {
    if (e.target.id === 'lim') act({ type: 'limit', value: e.target.value });
    if (e.target.id === 'tlim') { const v = Math.round(+e.target.value); if (v >= 20 && v <= 2000) tf.limit = v; }
    if (e.target.id === 'tname') tf.name = e.target.value;
    if (e.target.id === 'bots') act({ type: 'bots', value: e.target.checked });
  });
  app.addEventListener('click', e => {
    const t = e.target.closest('button,[data-close]');
    if (!t) return;
    const d = t.dataset;
    if (d.close) {
      if (e.target !== t) return;
      if (d.close === 'ios') iosHelp = false; else if (d.close === 'bracket') bracket = false; else sheet = false;
      return render();
    }
    if (d.join != null) return tx.emit('join', { tableId: +d.join });
    if (d.section) { section = d.section; if (section === 'tours') { tourHidden = true; tx.emit('tours'); } if (section === 'board') { board = null; } return render(); }
    if (d.tjoin) { tourHidden = false; section = 'tours'; return tx.emit('tour-join', { code: d.tjoin }); }
    if (d.tlimit) { tf.limit = +d.tlimit; const n = document.getElementById('tname'); if (n) tf.name = n.value; return render(); }
    if (d.formula) { tf.formula = d.formula; const n = document.getElementById('tname'); if (n) tf.name = n.value; return render(); }
    if (d.invite != null) return invite(+d.invite);
    if (d.bid) return act({ type: 'bid', value: +d.bid });
    if (d.rebid) return act({ type: 'rebid', value: +d.rebid });
    if (d.card) return;
    if (d.verse != null) return act({ type: 'verse', target: +d.verse });
    if (d.deaf != null) return toggleDeaf(+d.deaf);
    if (d.suit) {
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
      case 'home': section = 'home'; return render();
      case 'tback':
        if (tour && tour.state === 'waiting') { tx.emit('tour-leave'); tour = null; }
        else tourHidden = true;
        section = 'tours'; if (location.hash) history.replaceState(null, '', location.pathname);
        return render();
      case 'tinvite': return tour && shareUrl(tourLink(tour.code), 'Viens jouer au tournoi de Pique « ' + tour.name + ' » :');
      case 'tstart': return tx.emit('tour-start');
      case 'tview': bracket = true; return render();
      case 'closebracket': bracket = false; return render();
      case 'leaveT':
        bracket = false; prevTrick = 0; selSuit = null; chosen = null;
        if (V.on) voiceLeave(true);
        closeChat(); tourHidden = false;
        return tx.emit('leave');
      case 'rename': name = ''; return render();
      case 'logout': case 'logout2': kicked = null; if (V.on) voiceLeave(true); if (auth) return tx.emit('auth-logout'); store.del('pq_tok'); token = null; return render();
      case 'retake': if (token) { authBusy = true; kicked = null; render(); return tx.emit('auth-token', { token }); } kicked = null; return render();
      case 'authback': authStep = 'login'; authErr = ''; authName = ''; return render();
      case 'invite': return invite(st.id);
      case 'start': case 'again': return act({ type: 'start' });
      case 'reset': return act({ type: 'reset' });
      case 'next': return act({ type: 'next' });
      case 'bole': return act({ type: 'bole' });
      case 't-chat': return openChat();
      case 't-voice': return V.on ? voiceLeave() : voiceJoin();
      case 't-mute': return voiceMute();
      case 't-music': return musicToggle();
      case 't-next': return musicNext();
      case 'q-start': qmode = true; qsel = []; chosen = null; return renderTable();
      case 'q-cancel': qmode = false; qsel = []; return renderTable();
      case 'q-ok': act({ type: 'queue', cards: qsel }); toast(qsel.length ? qsel.length + ' carte' + (qsel.length > 1 ? 's' : '') + ' abattue' + (qsel.length > 1 ? 's' : '') + ' : elles partent une par une.' : 'Série arrêtée.'); qmode = false; qsel = []; return renderTable();
      case 'q-clear': act({ type: 'queue', cards: [] }); return toast('Série arrêtée.');
      case 't-sound': return toggleSound();
      case 'play': if (chosen) playCard(chosen); return;
      case 'vok': return act({ type: 'vote', value: 'ok' });
      case 'vno': return act({ type: 'vote', value: 'denonce' });
      case 'sheet': case 'sheetbtn': sheet = true; return render();
      case 'closesheet': sheet = false; return render();
      case 'quit': backArmed = true; /* fallthrough */
      case 'back': {
        const playing = st && !['waiting', 'gameOver'].includes(st.phase);
        if (playing && !backArmed) { backArmed = true; render(); setTimeout(() => { backArmed = false; if (st) render(); }, 4000); return; }
        backArmed = false; prevTrick = 0; selSuit = null; chosen = null;
        if (V.on) voiceLeave(true);
        closeChat();
        if (location.hash) history.replaceState(null, '', location.pathname);
        return tx.emit('leave');
      }
    }
  });

  render();
}
