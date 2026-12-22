/* Tables, arbitre et salon — partagés entre le serveur et la démo hors ligne. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.PiqueTable = factory(root.PiqueEngine);
})(typeof self !== 'undefined' ? self : this, function (E) {
  const DELAY = { turn: 40000, botMin: 800, botMax: 1600, trick: 1400, bole: 20000, boleVote: 1400, boleResult: 5000, surm: 2600, handEnd: 3000, boleBot: 1800, verse: 5000, botVerse: 1400, confirm: 5000, abattre: 25000, abattreBot: 900, abattreResult: 2500 };
  const BOT_NAMES = ['Kodjo', 'Afi', 'Sènan', 'Yao', 'Ablavi', 'Dossou', 'Koffi', 'Mawuena', 'Rachida', 'Fifamè'];
  const TABLE_NAMES = ['Cotonou', 'Calavi', 'Lokossa', 'Ouidah', 'Porto-Novo', 'Parakou', 'Abomey', 'Bohicon', 'Natitingou', 'Djougou', 'Kandi', 'Grand-Popo', 'Ganvié'].map(n => 'Table ' + n);
  const TABLE_COUNT = TABLE_NAMES.length;

  let statHook = null;
  const stat = e => { try { if (statHook) statHook(e); } catch (err) { /* statistiques indisponibles */ } };
  const setStatHook = f => { statHook = f; };
  const clean = s => String(s || '').replace(/[<>]/g, '').trim().slice(0, 18);

  class Table {
    constructor(id, notify, opts) {
      opts = opts || {};
      this.id = id;
      this.name = opts.name || TABLE_NAMES[id] || 'Table ' + (id + 1);
      this.tour = opts.tour || null; // { code, round, label } pour une table de tournoi
      this.onFinish = null;
      this.notify = notify;
      this.limit = 100;
      this.bots = false;
      this.seats = [null, null, null, null]; // {name, clientId, bot, connected}
      this.timer = null;
      this.chat = [];
      this.chatSeq = 0;
      this.voice = new Set();
      this.toWaiting();
    }

    /* ---------- utilitaires ---------- */
    seatOf(clientId) { return this.seats.findIndex(s => s && s.clientId === clientId && !s.bot); }
    reservedSeat(clientId) { return this.seats.findIndex(s => s && s.clientId === clientId); }
    hostSeat() { return this.seats.findIndex(s => s && !s.bot); }
    humans() { return this.seats.filter(s => s && !s.bot).length; }
    say(msg) { this.log.push(msg); if (this.log.length > 8) this.log.shift(); }
    nameOf(i) { return this.seats[i] ? this.seats[i].name : '?'; }
    inGame() { return !['waiting', 'gameOver'].includes(this.phase); }
    botName() {
      const used = this.seats.filter(Boolean).map(s => s.name);
      return BOT_NAMES.find(n => !used.includes(n)) || 'Bot';
    }
    schedule(fn, ms) { this.deadline = Date.now() + ms; this.timer = setTimeout(() => { this.timer = null; fn(); this.changed(); }, ms); }
    changed() { clearTimeout(this.timer); this.timer = null; this.deadline = 0; this.advance(); this.notify(this); }

    toWaiting() {
      clearTimeout(this.timer);
      this.phase = 'waiting';
      this.seats = this.seats.map(s => (s && !s.bot && s.connected) ? s : null);
      this.scores = [0, 0, 0, 0];
      this.history = [];
      this.dealer = 0;
      this.log = [];
      this.tiebreak = false;
      this.ranking = null;
      this.clearHand();
    }
    clearHand() {
      this.renonces = [];
      this.played = [];
      this.ab = null;
      if (!this.notes) { this.notes = [null, null, null, null]; this.noteSeq = 0; }
      this.verse = null;
      this.botVerse = null;
      this.hands = [[], [], [], []];
      this.bids = [null, null, null, null];
      this.finalBids = null;
      this.surmK = 0;
      this.surmLocked = false;
      this.won = [0, 0, 0, 0];
      this.trick = [];
      this.lastTrick = null;
      this.tricksPlayed = 0;
      this.turn = -1;
      this.bole = null;
      this.handResult = null;
      this.botBole = null;
      this.deadline = 0;
    }

    /* ---------- places ---------- */
    sit(clientId, name, seat) {
      name = clean(name) || 'Joueur';
      if (this.tour && this.reservedSeat(clientId) < 0) return { ok: false, error: 'Cette table est réservée aux joueurs du tournoi.' };
      if (this.seatOf(clientId) >= 0) { this.seats[this.seatOf(clientId)].connected = true; this.changed(); return { ok: true }; }
      const mine = this.reservedSeat(clientId);
      let i = mine >= 0 ? mine : (seat != null && seat >= 0 && seat < 4 ? seat : -1);
      const free = j => !this.seats[j] || this.seats[j].bot;
      if (i < 0 || !free(i)) i = [0, 1, 2, 3].find(free);
      if (i == null) return { ok: false, error: 'Cette table est complète.' };
      const wasBot = this.seats[i] && this.seats[i].bot;
      this.seats[i] = { name, clientId, bot: false, connected: true };
      this.say(wasBot ? name + ' prend la place du bot.' : name + ' s\'assoit.');
      this.changed();
      return { ok: true };
    }
    leave(clientId, lost) {
      const i = this.seatOf(clientId);
      if (i < 0) return;
      const s = this.seats[i];
      if (this.inGame() || this.tour) {
        s.bot = true; s.connected = false;
        if (!this.tour && this.humans() === 0) { this.say(s.name + (lost ? ' a perdu la connexion' : ' a quitté') + ' : plus aucun joueur à table, la partie est fermée.'); this.toWaiting(); this.changed(); return; }
        if (this.inGame()) this.say(s.name + (lost ? ' a perdu la connexion.' : ' est parti, un bot joue sa main.'));
      }
      else this.seats[i] = null;
      this.changed();
    }
    disconnect(clientId) { this.leave(clientId, true); }

    /* ---------- actions ---------- */
    act(clientId, a) {
      const i = this.seatOf(clientId);
      if (i < 0) return { error: 'Tu n\'es pas assis à cette table.' };
      const host = i === this.hostSeat();
      if (this.tour && ['limit', 'bots', 'start', 'reset', 'next'].includes(a && a.type)) return { error: 'Table de tournoi : tout se lance automatiquement.' };
      switch (a && a.type) {
        case 'limit': {
          if (!host || this.inGame()) return { error: 'Seul l\'hôte règle la limite, avant la partie.' };
          const v = Math.round(+a.value);
          if (!(v >= 20 && v <= 2000)) return { error: 'Limite entre 20 et 2000.' };
          this.limit = v; this.say('Limite fixée à ' + v + ' points.'); break;
        }
        case 'bots': {
          if (!host || this.inGame()) return { error: 'Seul l\'hôte choisit, avant la partie.' };
          this.bots = !!a.value;
          this.say(this.bots ? 'Les places vides seront prises par des bots.' : 'Partie sans bots : il faut 4 joueurs.');
          break;
        }
        case 'start': {
          if (!host) return { error: 'Seul l\'hôte lance la partie.' };
          if (this.phase === 'gameOver') this.toWaiting();
          if (this.phase !== 'waiting') return { error: 'La partie est déjà lancée.' };
          const missing = this.seats.filter(x => !x).length;
          if (missing && !this.bots) return { error: 'Il manque ' + missing + ' joueur' + (missing > 1 ? 's' : '') + '. Attends tes amis ou active les bots.' };
          for (let j = 0; j < 4; j++) if (!this.seats[j]) this.seats[j] = { name: this.botName(), clientId: null, bot: true, connected: true };
          this.say('La partie commence. Objectif : ' + this.limit + ' points.');
          this.startHand(); break;
        }
        case 'reset': {
          if (!host || this.phase !== 'gameOver') return { error: 'Impossible maintenant.' };
          this.toWaiting(); break;
        }
        case 'bid': return this.doBid(i, a.value);
        case 'rebid': return this.doRebid(i, a.value);
        case 'play': return this.doPlay(i, a.card);
        case 'abattre': return this.doAbattre(i, a.cards);
        case 'abReply': return this.doAbReply(i, a.cards);
        case 'bole': return this.doBole(i);
        case 'vote': return this.doVote(i, a.value);
        case 'verse': return this.doVerse(i, a.target);
        case 'next': {
          if (!host || this.phase !== 'handEnd') return { error: 'Impossible maintenant.' };
          clearTimeout(this.timer); this.checkEnd(); break;
        }
        default: return { error: 'Action inconnue.' };
      }
      this.changed();
      return { ok: true };
    }

    startHand() {
      this.clearHand();
      this.hands = E.deal();
      this.phase = 'bidding';
      this.turn = (this.dealer + 1) % 4;
      this.say(this.nameOf(this.dealer) + ' distribue.' + (this.tiebreak ? ' Main de départage.' : ''));
      const b = [0, 1, 2, 3].find(j => this.seats[j].bot && E.boleReason(this.hands[j]) && Math.random() < 0.9);
      this.botBole = b == null ? null : b;
    }

    canBole() { return this.phase === 'bidding' || this.phase === 'confirm' || this.phase === 'surmontage' || (this.phase === 'playing' && this.tricksPlayed === 0 && this.trick.length === 0); }

    doBid(i, v) {
      v = Math.round(+v);
      if (this.phase !== 'bidding' || this.turn !== i) return { error: 'Ce n\'est pas à toi d\'annoncer.' };
      if (!(v >= E.MIN_BID && v <= E.MAX_BID)) return { error: 'Annonce entre 2 et 13.' };
      this.bids[i] = v;
      this.say(this.nameOf(i) + ' annonce ' + v + '.');
      if (this.bids.every(b => b != null)) {
        this.applyBids();
        this.turn = (this.dealer + 1) % 4;
        this.phase = 'confirm';
        this.say('Toutes les annonces sont faites : la partie va bientôt démarrer.');
        if (this.surmK > 0) { this.surmLocked = true; this.say(this.surmMsg() + ' Tu peux encore augmenter.'); }
      } else this.turn = (i + 1) % 4;
      if (this.botBole === i) this.botBole = null;
      this.changed();
      return { ok: true };
    }

    applyBids() {
      const s = E.surmontage(this.bids);
      this.finalBids = s.bids;
      this.surmK = s.k;
    }
    canRebid() {
      return this.phase === 'confirm' || this.phase === 'surmontage' ||
        (this.phase === 'playing' && this.tricksPlayed === 0 && this.trick.length === 0);
    }
    surmMsg() { return 'Surmontage : tout le monde +' + this.surmK + ' (' + (13 - this.bids.reduce((a, b) => a + b, 0)) + ' plis en l\'air).'; }
    doRebid(i, v) {
      v = Math.round(+v);
      if (!this.canRebid()) return { error: 'On ne peut plus changer d\'annonce : la première carte est jouée.' };
      if (this.seats[i].bot || this.bids[i] == null) return { error: 'Impossible de modifier cette annonce.' };
      if (!(v >= E.MIN_BID && v <= E.MAX_BID)) return { error: 'Annonce entre 2 et 13.' };
      if (this.surmLocked) {
        const cur = this.finalBids[i];
        if (v === cur) return { ok: true };
        if (v < cur) return { error: 'Après le surmontage, tu peux seulement augmenter ton annonce.' };
        this.finalBids[i] = v;
        this.say(this.nameOf(i) + ' monte son annonce à ' + v + '.');
        this.changed();
        return { ok: true };
      }
      if (v === this.bids[i]) return { ok: true };
      this.bids[i] = v;
      const before = this.surmK;
      this.applyBids();
      this.say(this.nameOf(i) + ' change son annonce : ' + v + '.');
      if (this.surmK > 0) { this.surmLocked = true; if (this.surmK !== before) this.say(this.surmMsg() + ' Tu peux encore augmenter.'); }
      this.changed();
      return { ok: true };
    }

    note(i, text) { this.notes[i] = { id: ++this.noteSeq, text }; }
    doPlay(i, card, auto) {
      if (this.phase !== 'playing' || this.turn !== i) return { error: 'Ce n\'est pas ton tour.' };
      const h = this.hands[i];
      if (!h.includes(card)) return { error: 'Carte introuvable.' };
      this.noteFault(i, h, this.trick, card, this.tricksPlayed + 1);
      this.hands[i] = h.filter(c => c !== card);
      this.trick.push({ seat: i, card });
      this.played.push({ seat: i, card });
      this.botBole = null;
      if (this.trick.length < 4) this.turn = (i + 1) % 4;
      else {
        const w = E.trickWinner(this.trick);
        this.won[w]++;
        this.lastTrick = { cards: this.trick.slice(), winner: w };
        this.turn = w;
        this.phase = 'trickEnd';
      }
      this.changed();
      return { ok: true };
    }

    /* faute (renonce, pique non surmonté) notée en secret, et preuve visible pour les bots */
    noteFault(i, hand, trick, card, trickNo) {
      const fault = E.faultOf(hand, trick, card);
      if (fault) this.renonces.push(Object.assign({ seat: i, trick: trickNo, card }, fault));
      if (this.renonces.some(r => r.seat === i && r.card !== card && (r.kind === 'surm' ? E.suitOf(card) === 'S' && E.rankOf(card) > r.top : r.lead === E.suitOf(card)))) {
        const bots = [0, 1, 2, 3].filter(j => j !== i && this.seats[j].bot && Math.random() < 0.6);
        if (bots.length && !this.botVerse) this.botVerse = { by: bots[0], target: i };
      }
    }

    /* ---------- abattre : plusieurs entames posées d'un coup ---------- */
    doAbattre(i, cards) {
      if (this.phase !== 'playing' || this.turn !== i || this.trick.length) return { error: 'Tu ne peux abattre que lorsque c\'est à toi d\'entamer.' };
      const h = this.hands[i];
      const list = [...new Set(Array.isArray(cards) ? cards.map(String) : [])].filter(c => h.includes(c));
      if (list.length < 2) return { error: 'Choisis au moins 2 cartes à abattre.' };
      this.hands[i] = h.filter(c => !list.includes(c));
      this.ab = { seat: i, cards: list, replies: {}, until: Date.now() + DELAY.abattre, result: null };
      this.phase = 'abattre';
      this.botBole = null;
      this.say(this.nameOf(i) + ' abat ' + list.length + ' cartes : chacun répond avec ' + list.length + ' cartes.');
      this.changed();
      return { ok: true };
    }
    abOrder() { const L = this.ab.seat; return [1, 2, 3].map(k => (L + k) % 4); }
    /* réponse auto : la plus petite carte conforme pour chaque carte abattue (ou le choix du bot) */
    abAuto(j, smart) {
      const hand = this.hands[j].slice(), out = [];
      this.ab.cards.forEach(lead => {
        const trick = [{ seat: this.ab.seat, card: lead }];
        let c;
        if (smart) c = E.botPlay(hand, trick, this.finalBids[j], this.won[j], this.botCtx(j));
        if (!c || !hand.includes(c)) {
          const legal = E.legalPlays(hand, trick).sort((a, b) => (E.suitOf(a) === 'S') - (E.suitOf(b) === 'S') || E.rankOf(a) - E.rankOf(b));
          c = legal[0] || hand[0];
        }
        out.push(c); hand.splice(hand.indexOf(c), 1);
      });
      return out;
    }
    doAbReply(i, cards) {
      const ab = this.ab;
      if (this.phase !== 'abattre' || !ab || i === ab.seat) return { error: 'Rien à répondre pour l\'instant.' };
      if (ab.replies[i]) return { error: 'Tu as déjà répondu.' };
      const list = Array.isArray(cards) ? cards.map(String) : [];
      const h = this.hands[i];
      if (list.length !== ab.cards.length || new Set(list).size !== list.length || !list.every(c => h.includes(c))) return { error: 'Choisis une carte pour chaque carte abattue.' };
      ab.replies[i] = list;
      this.changed();
      return { ok: true };
    }
    resolveAbattre() {
      const ab = this.ab, L = ab.seat, order = this.abOrder();
      order.forEach(j => { if (!ab.replies[j]) ab.replies[j] = this.abAuto(j, this.seats[j].bot); });
      const sim = [0, 1, 2, 3].map(j => this.hands[j].slice());
      const res = [];
      ab.cards.forEach((lead, k) => {
        const trick = [{ seat: L, card: lead }];
        this.played.push({ seat: L, card: lead });
        order.forEach(j => {
          const c = ab.replies[j][k];
          this.noteFault(j, sim[j], trick, c, this.tricksPlayed + 1 + k);
          sim[j].splice(sim[j].indexOf(c), 1);
          trick.push({ seat: j, card: c });
          this.played.push({ seat: j, card: c });
        });
        const w = E.trickWinner(trick);
        this.won[w]++;
        const best = trick.find(t => t.seat === w).card;
        res.push({ cards: trick, winner: w, best });
        this.lastTrick = { cards: trick, winner: w };
      });
      order.forEach(j => { this.hands[j] = sim[j]; });
      this.tricksPlayed += ab.cards.length;
      this.turn = res[res.length - 1].winner;
      const lost = res.map((r, k) => ({ r, k })).filter(x => x.r.winner !== L);
      ab.result = res;
      this.say(!lost.length ? this.nameOf(L) + ' ramasse ' + res.length + ' plis.'
        : lost.map(x => this.nameOf(x.r.winner) + ' prend le ' + (x.k + 1) + (x.k ? 'e' : 'er') + ' pli avec ' + E.cardName(x.r.best)).join(', ') + '.');
      this.phase = 'abattreResult';
    }

    doVerse(i, target) {
      target = +target;
      if (!['playing', 'trickEnd', 'abattreResult'].includes(this.phase)) return { error: 'On ne peut verser que pendant le jeu.' };
      if (!(target >= 0 && target < 4) || target === i || !this.seats[target]) return { error: 'Choisis un autre joueur.' };
      const r = this.renonces.find(x => x.seat === target);
      const id = (this.verse ? this.verse.id : 0) + 1;
      if (!r) {
        this.verse = { id, by: i, target, found: false, penalty: -10 };
        this.scores[i] -= 10;
        this.history.push({ type: 'verseTort', by: i, pts: [0, 1, 2, 3].map(j => (j === i ? -10 : 0)) });
        this.say(this.nameOf(i) + ' verse contre ' + this.nameOf(target) + ' à tort : -10 pour ' + this.nameOf(i) + ', le jeu continue.');
        this.changed();
        return { ok: true };
      }
      const pts = [0, 1, 2, 3].map(j => (j === target ? -10 : 10) * this.finalBids[j]);
      pts.forEach((p, j) => { this.scores[j] += p; });
      this.history.push({ type: 'renonce', cheater: target, pts });
      this.verse = { id, by: i, target, found: true, trick: r.trick, lead: r.lead, card: r.card, kind: r.kind || 'renonce', higher: r.higher || null, pts };
      stat({ type: 'renonce', cheater: this.seats[target] && this.seats[target].clientId, by: this.seats[i] && this.seats[i].clientId });
      this.say(r.kind === 'surm'
        ? 'Faute ! ' + this.nameOf(target) + ' n\'a pas surmonté à pique au pli ' + r.trick + ' alors qu\'il avait ' + E.cardName(r.higher) + '.'
        : 'Renonce ! ' + this.nameOf(target) + ' a joué ' + E.cardName(r.card) + ' au pli ' + r.trick + ' alors qu\'il avait du ' + E.SUIT_NAMES[r.lead] + '.');
      this.botVerse = null;
      this.phase = 'verseResult';
      this.changed();
      return { ok: true };
    }

    doBole(i) {
      if (!this.canBole()) return { error: 'On ne peut déclarer bolé qu\'avant la première carte.' };
      if (this.bole) return { error: 'Une déclaration est déjà en cours.' };
      this.bole = { seat: i, hand: this.hands[i].slice(), votes: {}, back: this.phase, result: null, reason: null };
      this.phase = 'bole';
      this.botBole = null;
      this.say(this.nameOf(i) + ' déclare le jeu bolé ! Ses cartes sont sur la table.');
      this.changed();
      return { ok: true };
    }

    doVote(i, v) {
      const b = this.bole;
      if (this.phase !== 'bole' || !b || b.result) return { error: 'Aucune déclaration à juger.' };
      if (i === b.seat) return { error: 'Tu ne peux pas juger ta propre déclaration.' };
      if (b.votes[i]) return { error: 'Tu as déjà répondu.' };
      b.votes[i] = v === 'denonce' ? 'denonce' : 'ok';
      if (b.votes[i] === 'denonce') this.say(this.nameOf(i) + ' verse contre ' + this.nameOf(b.seat) + ' !');
      this.changed();
      return { ok: true };
    }

    resolveBole() {
      const b = this.bole;
      const reason = E.boleReason(b.hand);
      const denounced = Object.values(b.votes).includes('denonce');
      b.reason = reason;
      b.penalty = null;
      if (!denounced) {
        b.result = 'accepte';
        this.say('Personne ne conteste : on redistribue.');
      } else if (reason) {
        b.result = 'valable';
        const wrong = Object.keys(b.votes).filter(j => b.votes[j] === 'denonce').map(Number);
        const pts = [0, 1, 2, 3].map(j => (wrong.includes(j) ? -10 : 0));
        wrong.forEach(j => { this.scores[j] -= 10; });
        b.penalty = pts;
        this.history.push({ type: 'verseTort', by: wrong[0], pts });
        this.say('L\'arbitre vérifie : bolé valable (' + reason + '). -10 pour ' + wrong.map(j => this.nameOf(j)).join(' et ') + ', qui a versé à tort. On redistribue.');
      } else {
        b.result = 'triche';
        const pts = [0, 1, 2, 3].map(j => (j === b.seat ? -20 : 0));
        this.scores[b.seat] -= 20;
        b.penalty = pts;
        this.history.push({ type: 'triche', cheater: b.seat, pts });
        this.say('Triche ! ' + this.nameOf(b.seat) + ' n\'avait pas de jeu bolé : -20. La main reprend.');
      }
      this.phase = 'boleResult';
    }

    endHand() {
      const pts = this.finalBids.map((b, j) => E.scoreHand(b, this.won[j]));
      pts.forEach((p, j) => { this.scores[j] += p; });
      this.handResult = { bids: this.finalBids.slice(), asked: this.bids.slice(), surm: this.surmK, won: this.won.slice(), pts };
      this.history.push({ type: 'main', bids: this.finalBids.slice(), surm: this.surmK, won: this.won.slice(), pts });
      this.say('Fin de la main. ' + pts.map((p, j) => this.nameOf(j) + ' ' + (p > 0 ? '+' : '') + p).join(', ') + '.');
      this.dealer = (this.dealer + 1) % 4;
      this.phase = 'handEnd';
    }

    checkEnd() {
      const max = Math.max(...this.scores);
      if (max >= this.limit) {
        const top = [0, 1, 2, 3].filter(j => this.scores[j] === max);
        if (top.length === 1) {
          this.ranking = [0, 1, 2, 3].sort((a, b) => this.scores[b] - this.scores[a]);
          this.phase = 'gameOver';
          this.tiebreak = false;
          this.say(this.nameOf(top[0]) + ' gagne la partie avec ' + max + ' points !');
          stat({ type: 'game', players: this.seats.map((x, j) => x && x.clientId ? { id: x.clientId, score: this.scores[j], win: j === top[0] } : null).filter(Boolean) });
          if (this.onFinish) { const f = this.onFinish; this.onFinish = null; setTimeout(() => f(this), 0); }
          return;
        }
        this.tiebreak = true;
        this.say('Égalité à ' + max + ' entre ' + top.map(j => this.nameOf(j)).join(' et ') + ' : partie supplémentaire.');
      }
      this.startHand();
    }

    /* ---------- moteur du temps : bots, minuteries, transitions ---------- */
    advance() {
      if (!this.tour && this.inGame() && this.humans() === 0) return this.schedule(() => this.toWaiting(), 60000);
      const rnd = () => DELAY.botMin + Math.random() * (DELAY.botMax - DELAY.botMin);
      const isBot = j => this.seats[j] && this.seats[j].bot;
      if (this.botVerse && ['playing', 'trickEnd', 'abattreResult'].includes(this.phase)) {
        const v = this.botVerse;
        return this.schedule(() => { this.botVerse = null; this.doVerse(v.by, v.target); }, DELAY.botVerse);
      }
      switch (this.phase) {
        case 'bidding': {
          if (this.botBole != null) { const j = this.botBole; return this.schedule(() => { if (this.canBole() && !this.bole) this.doBole(j); this.botBole = null; }, DELAY.boleBot); }
          const j = this.turn;
          const bid = () => this.doBid(j, E.botBid(this.hands[j], this.botCtx(j)));
          return this.schedule(bid, isBot(j) ? rnd() : DELAY.turn);
        }
        case 'confirm': return this.schedule(() => {
          if (this.surmK > 0) { this.phase = 'surmontage'; this.surmLocked = true; }
          else this.phase = 'playing';
        }, DELAY.confirm);
        case 'surmontage': return this.schedule(() => { this.phase = 'playing'; }, DELAY.surm);
        case 'playing': {
          const j = this.turn;
          const move = () => this.doPlay(j, E.botPlay(this.hands[j], this.trick, this.finalBids[j], this.won[j], this.botCtx(j)));
          return this.schedule(move, isBot(j) ? rnd() : DELAY.turn);
        }
        case 'abattre': {
          const ab = this.ab;
          const pending = this.abOrder().filter(j => !ab.replies[j]);
          const bot = pending.find(isBot);
          if (bot != null) return this.schedule(() => { ab.replies[bot] = this.abAuto(bot, true); }, DELAY.abattreBot);
          if (!pending.length) return this.schedule(() => this.resolveAbattre(), 300);
          return this.schedule(() => this.resolveAbattre(), Math.max(0, ab.until - Date.now()));
        }
        case 'abattreResult': return this.schedule(() => {
          this.ab = null;
          this.trick = [];
          if (this.tricksPlayed >= 13) this.endHand();
          else this.phase = 'playing';
        }, DELAY.abattreResult);
        case 'trickEnd': return this.schedule(() => {
          this.trick = [];
          this.tricksPlayed++;
          if (this.tricksPlayed >= 13) this.endHand();
          else this.phase = 'playing';
        }, DELAY.trick);
        case 'bole': {
          const b = this.bole;
          const pending = [0, 1, 2, 3].filter(j => j !== b.seat && !b.votes[j]);
          const bot = pending.find(isBot);
          if (bot != null) return this.schedule(() => this.doVote(bot, E.botVote(b.hand)), DELAY.boleVote);
          if (!pending.length) return this.schedule(() => this.resolveBole(), 400);
          if (!b.until) b.until = Date.now() + DELAY.bole;
          return this.schedule(() => this.resolveBole(), Math.max(0, b.until - Date.now()));
        }
        case 'boleResult': return this.schedule(() => {
          if (this.bole.result === 'triche') { this.phase = this.bole.back; this.bole = null; }
          else this.startHand();
        }, DELAY.boleResult);
        case 'verseResult': return this.schedule(() => this.checkEnd(), DELAY.verse);
        case 'handEnd': return this.schedule(() => this.checkEnd(), DELAY.handEnd);
      }
    }

    /* contexte donné aux bots pour jouer plus finement */
    botCtx(j) {
      return {
        seat: j, played: this.played.slice(),
        bids: this.finalBids ? this.finalBids.slice() : [null, null, null, null],
        won: this.won.slice(), tricksLeft: 13 - this.tricksPlayed, prevBids: this.bids.slice()
      };
    }

    /* lance une table de tournoi : players = [{ name, clientId, online }], complétée par des bots */
    beginTournament(players, limit) {
      clearTimeout(this.timer);
      this.limit = limit;
      this.bots = true;
      const list = players.map(p => ({ name: clean(p.name) || 'Joueur', clientId: p.clientId, bot: !p.online, connected: !!p.online }));
      while (list.length < 4) list.push(null);
      E.shuffle(list);
      this.seats = list;
      for (let j = 0; j < 4; j++) if (!this.seats[j]) this.seats[j] = { name: this.botName(), clientId: null, bot: true, connected: true };
      this.scores = [0, 0, 0, 0];
      this.history = [];
      this.dealer = Math.floor(Math.random() * 4);
      this.log = [];
      this.tiebreak = false;
      this.ranking = null;
      this.say('Tournoi : la partie commence. Objectif : ' + limit + ' points.');
      this.startHand();
      this.changed();
    }

    /* ---------- ce que voit chaque joueur ---------- */
    view(clientId) {
      const me = this.seatOf(clientId);
      const b = this.bole;
      return {
        id: this.id, name: this.name, limit: this.limit, phase: this.phase, bots: this.bots,
        tour: this.tour, mySeat: me, host: this.hostSeat(),
        seats: this.seats.map((s, j) => s && { name: s.name, bot: s.bot, human: !!s.clientId, connected: s.connected, cards: this.hands[j].length }),
        hand: me >= 0 ? this.hands[me] : [],
        legal: me >= 0 && this.phase === 'playing' && this.turn === me ? this.hands[me].slice() : [],
        bids: this.bids, finalBids: this.finalBids, surmK: this.surmK, won: this.won,
        trick: this.phase === 'trickEnd' ? this.lastTrick.cards : this.trick,
        trickWinner: this.phase === 'trickEnd' ? this.lastTrick.winner : null,
        tricksPlayed: this.tricksPlayed,
        turn: this.turn, dealer: this.dealer, canBole: this.canBole() && me >= 0,
        canRebid: me >= 0 && this.canRebid() && this.bids[me] != null,
        surmLocked: !!this.surmLocked, rebidMin: me >= 0 && this.surmLocked && this.finalBids ? this.finalBids[me] : 2,
        chat: this.chat.slice(-30),
        note: me >= 0 && this.notes ? this.notes[me] : null,
        voice: this.seats.map(s => !!(s && !s.bot && this.voice.has(s.clientId))),
        remaining: Math.max(0, this.deadline - Date.now()),
        scores: this.scores, history: this.history, log: this.log.slice(-4),
        tiebreak: this.tiebreak, ranking: this.ranking, handResult: this.handResult,
        verse: this.verse, canVerse: me >= 0 && ['playing', 'trickEnd', 'abattreResult'].includes(this.phase),
        canAbattre: me >= 0 && this.phase === 'playing' && this.turn === me && !this.trick.length && this.hands[me].length >= 2,
        ab: this.ab && {
          seat: this.ab.seat, cards: this.ab.cards, done: Object.keys(this.ab.replies).map(Number),
          mine: me >= 0 && this.ab.replies[me] ? this.ab.replies[me] : null,
          remaining: Math.max(0, this.ab.until - Date.now()),
          result: this.ab.result, replies: this.ab.result ? this.ab.replies : null
        },
        bole: b && {
          seat: b.seat, hand: b.hand, votes: b.votes, result: b.result,
          reason: b.result ? b.reason : null, penalty: b.penalty || null,
          remaining: b.until ? Math.max(0, b.until - Date.now()) : DELAY.bole
        }
      };
    }
    summary() {
      return {
        id: this.id, name: this.name, limit: this.limit, phase: this.phase, bots: this.bots,
        seats: this.seats.map(s => s && { name: s.name, bot: s.bot, away: !!(s.bot && s.clientId && !s.connected) }),
        humans: this.humans(), paused: this.inGame() && this.humans() === 0
      };
    }
  }

  class Lobby {
    constructor(onChange) { this.tables = Array.from({ length: TABLE_COUNT }, (_, i) => new Table(i, onChange)); }
    get(id) { return this.tables[id]; }
    summary() { return this.tables.map(t => t.summary()); }
    findClient(clientId) { return this.tables.find(t => t.reservedSeat(clientId) >= 0); }
  }


  /* ---------- Tournoi en pyramide ----------
     Chaque « groupe » de joueurs vise un rang (lo = meilleur rang possible).
     Un groupe assez petit joue une seule table : son classement donne les places finales.
     Sinon il est réparti sur plusieurs tables ; à la fin du tour, la moitié haute des humains de chaque
     table monte dans le groupe des gagnants, l'autre descend dans le groupe des perdants.
     Les bots ne montent jamais : ils complètent seulement les tables. */
  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  class Tournament {
    constructor(hub, code, opts, org) {
      this.hub = hub;
      this.code = code;
      this.name = clean(opts.name) || 'Tournoi de ' + org.name;
      this.limit = Math.max(20, Math.min(2000, Math.round(+opts.limit) || 100));
      this.formula = opts.formula === 'three' ? 'three' : 'four';
      this.org = org.clientId;
      this.orgName = org.name;
      this.players = [];
      this.state = 'waiting';
      this.rounds = [];
      this.places = [];
      this.created = Date.now();
      this.tt = null;
    }
    size() { return this.formula === 'three' ? 3 : 4; }
    nameOf(id) { const p = this.players.find(x => x.clientId === id); return p ? p.name : '?'; }
    add(clientId, name) {
      if (!this.players.some(p => p.clientId === clientId)) this.players.push({ clientId, name: clean(name) || 'Joueur' });
    }
    remove(clientId) {
      if (this.state !== 'waiting') return;
      this.players = this.players.filter(p => p.clientId !== clientId);
    }
    start() {
      this.state = 'running';
      const ids = E.shuffle(this.players.map(p => p.clientId));
      this.playRound([{ players: ids, lo: 1, label: 'Départ' }]);
    }
    split(n) {
      const k = Math.ceil(n / this.size());
      const out = [];
      for (let i = 0; i < k; i++) out.push(Math.floor(n / k) + (i < n % k ? 1 : 0));
      return out;
    }
    playRound(groups) {
      const n = this.rounds.length + 1;
      const round = { n, groups: [] };
      this.rounds.push(round);
      groups.forEach(g => {
        const final = g.players.length <= this.size();
        const sizes = final ? [g.players.length] : this.split(g.players.length);
        const label = final ? (g.lo === 1 ? (n === 1 ? 'Table unique' : 'Finale') : 'Places ' + g.lo + ' à ' + (g.lo + g.players.length - 1)) : g.label;
        const grp = { lo: g.lo, label, final, tables: [] };
        round.groups.push(grp);
        let at = 0;
        sizes.forEach((sz, i) => {
          const ids = g.players.slice(at, at += sz);
          grp.tables.push(this.makeTable(round, grp, ids, i + 1, sizes.length));
        });
      });
      this.hub.sendTour(this);
    }
    makeTable(round, grp, ids, i, count) {
      const hub = this.hub;
      const id = hub.nextTableId++;
      const title = 'Tour ' + round.n + ' · ' + grp.label + (count > 1 ? ' ' + i : '');
      const t = new Table(id, tt => hub.push(tt), { name: title, tour: { code: this.code, round: round.n, label: grp.label, tournament: this.name } });
      hub.tables.set(id, t);
      const entry = { id, players: ids, done: false, ranking: null };
      t.onFinish = () => this.tableDone(round, grp, entry, t);
      const online = new Set([...hub.conns.values()].map(c => c.clientId));
      const where = grp.label === 'Finale' ? 'table finale' : grp.label === 'Gagnants' ? 'table des gagnants' : grp.label === 'Perdants' ? 'table des perdants' : grp.label.toLowerCase();
      const msg = round.n === 1 ? 'Le tournoi commence : tu joues au ' + title + '.' : 'Tu passes au tour ' + round.n + ', ' + where + '.';
      for (const [conn, c] of hub.conns) {
        if (!ids.includes(c.clientId)) continue;
        const old = hub.getT(c.tableId);
        if (old && old !== t) { hub.voiceOff(c, old); if (!old.tour) old.leave(c.clientId); }
        c.tableId = id;
        hub.io.send(conn, 'toast', msg);
      }
      t.beginTournament(ids.map(cid => ({ clientId: cid, name: this.nameOf(cid), online: online.has(cid) })), this.limit);
      return entry;
    }
    tableDone(round, grp, entry, t) {
      entry.done = true;
      entry.scores = t.seats.map((s, j) => ({ name: s.name, clientId: s.clientId, score: t.scores[j] }));
      entry.ranking = t.ranking.map(j => t.seats[j].clientId).filter(cid => cid && entry.players.includes(cid));
      if (grp.final) entry.ranking.forEach((cid, k) => { this.places[grp.lo - 1 + k] = cid; });
      else {
        const up = Math.ceil(entry.ranking.length / 2);
        entry.up = entry.ranking.slice(0, up);
        entry.down = entry.ranking.slice(up);
      }
      if (round.groups.every(g => g.tables.every(x => x.done))) {
        const next = [];
        round.groups.filter(g => !g.final).forEach(g => {
          const upper = [].concat(...g.tables.map(x => x.up));
          const lower = [].concat(...g.tables.map(x => x.down));
          next.push({ players: upper, lo: g.lo, label: 'Gagnants' });
          if (lower.length) next.push({ players: lower, lo: g.lo + upper.length, label: 'Perdants' });
        });
        if (next.length) {
          for (const [conn, c] of this.hub.conns) if (c.tour === this.code) this.hub.io.send(conn, 'toast', 'Tour ' + round.n + ' terminé : le tour suivant commence dans quelques secondes.');
          setTimeout(() => this.playRound(next), Tournament.PAUSE);
        } else { this.state = 'done'; stat({ type: 'tournoi', winner: this.places[0] }); this.hub.io.broadcast('tournaments', this.hub.tourList()); }
      }
      this.hub.sendTour(this);
    }
    touch() {
      if (this.tt) return;
      this.tt = setTimeout(() => { this.tt = null; this.hub.sendTour(this); }, 1000);
    }
    myTable(clientId) {
      for (let r = this.rounds.length - 1; r >= 0; r--)
        for (const g of this.rounds[r].groups) for (const e of g.tables) if (e.players.includes(clientId)) return e.done ? null : e.id;
      return null;
    }
    view(clientId) {
      const hub = this.hub;
      return {
        code: this.code, name: this.name, limit: this.limit, formula: this.formula,
        orgName: this.orgName, isOrg: clientId === this.org, state: this.state,
        players: this.players.map(p => p.name), registered: this.players.some(p => p.clientId === clientId),
        rounds: this.rounds.map(r => ({
          n: r.n, groups: r.groups.map(g => ({
            label: g.label, final: g.final, lo: g.lo, tables: g.tables.map(e => {
              const t = hub.getT(e.id);
              const seats = e.scores || (t ? t.seats.map((s, j) => ({ name: s.name, clientId: s.clientId, score: t.scores[j] })) : []);
              return {
                id: e.id, done: e.done,
                players: seats.map(s => ({ name: s.name, bot: !s.clientId, score: s.score, me: s.clientId === clientId,
                  up: !!(e.up && e.up.includes(s.clientId)), rank: e.ranking && s.clientId ? e.ranking.indexOf(s.clientId) + 1 : 0 }))
              };
            })
          }))
        })),
        podium: this.places.map(cid => this.nameOf(cid)),
        myTable: this.myTable(clientId)
      };
    }
    summary() { return { code: this.code, name: this.name, orgName: this.orgName, players: this.players.length, state: this.state, formula: this.formula, limit: this.limit }; }
  }
  Tournament.PAUSE = 5000;

  /* Hub : relie des connexions (sockets ou démo locale) au salon. */
  class Hub {
    constructor(io) {
      this.io = io; // { send(conn, event, data), broadcast(event, data) }
      this.conns = new Map(); // conn -> {clientId, name, tableId}
      this.lobby = new Lobby(t => this.push(t));
      this.tables = new Map(this.lobby.tables.map(t => [t.id, t]));
      this.nextTableId = 1000;
      this.tours = new Map();
    }
    getT(id) { return id == null ? null : this.tables.get(+id) || null; }
    findClient(clientId) {
      const all = [...this.tables.values()].filter(t => t.reservedSeat(clientId) >= 0);
      return all.find(t => t.tour && t.inGame()) || all.find(t => t.inGame()) || all[0];
    }
    tourOf(clientId) { return [...this.tours.values()].reverse().find(T => T.state !== 'done' && T.players.some(p => p.clientId === clientId)); }
    tourList() { return [...this.tours.values()].filter(T => T.state !== 'done' || Date.now() - T.created < 6 * 3600e3).map(T => T.summary()).reverse(); }
    sendTour(T) { for (const [conn, c] of this.conns) if (c.tour === T.code) this.io.send(conn, 'tour', T.view(c.clientId)); }
    members(t) { return [...this.conns].filter(([, c]) => c.tableId === t.id && t.seatOf(c.clientId) >= 0); }
    voiceOff(c, t) {
      if (c) c.inVoice = false;
      if (!t || !c.clientId || !t.voice.has(c.clientId)) return;
      t.voice.delete(c.clientId);
      const seat = t.reservedSeat(c.clientId);
      for (const [conn] of this.members(t)) this.io.send(conn, 'voice-left', { seat });
    }
    push(t) {
      for (const [conn, c] of this.conns) if (c.tableId === t.id) this.io.send(conn, 'state', t.view(c.clientId));
      if (t.tour) { const T = this.tours.get(t.tour.code); if (T) T.touch(); }
      else this.io.broadcast('lobby', this.lobby.summary());
    }
    handle(conn, ev, d) {
      d = d || {};
      let c = this.conns.get(conn);
      if (!c) { c = { clientId: null, name: '', tableId: null }; this.conns.set(conn, c); }
      const t = this.getT(c.tableId);
      switch (ev) {
        case 'hello': {
          c.clientId = String(d.clientId || '').slice(0, 40);
          c.name = clean(d.name) || 'Joueur';
          this.io.send(conn, 'lobby', this.lobby.summary());
          this.io.send(conn, 'tournaments', this.tourList());
          const T = this.tourOf(c.clientId);
          if (T) { c.tour = T.code; this.io.send(conn, 'tour', T.view(c.clientId)); }
          const back = this.findClient(c.clientId);
          if (back && back.inGame()) { c.tableId = back.id; back.sit(c.clientId, c.name); }
          else if (back && back.seatOf(c.clientId) >= 0) { c.tableId = back.id; this.push(back); }
          break;
        }
        case 'rename': c.name = clean(d.name) || c.name; break;
        case 'join': {
          const nt = this.getT(d.tableId);
          if (!nt || !c.clientId) return;
          if (t && t !== nt) { this.voiceOff(c, t); t.leave(c.clientId); }
          const r = nt.sit(c.clientId, c.name, d.seat);
          if (r.ok) { c.tableId = nt.id; this.push(nt); } else this.io.send(conn, 'toast', r.error);
          break;
        }
        case 'chat': {
          if (!t) return;
          const seat = t.seatOf(c.clientId);
          if (seat < 0) return;
          const text = String(d.text || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
          if (!text) return;
          const now = Date.now();
          if (now - (c.lastChat || 0) < 800) { this.io.send(conn, 'toast', 'Doucement, un message à la fois.'); return; }
          c.lastChat = now;
          const msg = { id: ++t.chatSeq, seat, name: t.nameOf(seat), text, t: now };
          t.chat.push(msg);
          if (t.chat.length > 30) t.chat.shift();
          for (const [m] of this.members(t)) this.io.send(m, 'chat', msg);
          break;
        }
        case 'voice-join': {
          if (!t) return;
          const seat = t.seatOf(c.clientId);
          if (seat < 0) return;
          const others = [];
          for (const [m, mc] of this.members(t)) {
            if (mc.clientId === c.clientId || !t.voice.has(mc.clientId)) continue;
            others.push(t.seatOf(mc.clientId));
            this.io.send(m, 'voice-joined', { seat });
          }
          t.voice.add(c.clientId);
          c.inVoice = true;
          this.io.send(conn, 'voice-peers', { seats: [...new Set(others)] });
          this.push(t);
          break;
        }
        case 'voice-leave': { this.voiceOff(c, t); if (t) this.push(t); break; }
        case 'voice-signal': {
          if (!t || !t.voice.has(c.clientId)) return;
          const from = t.seatOf(c.clientId), to = +d.to;
          const target = t.seats[to];
          if (from < 0 || !target || target.bot) return;
          let size = 0;
          try { size = JSON.stringify(d.data).length; } catch (e) { return; }
          if (size > 20000) return;
          for (const [m, mc] of this.members(t)) if (mc.clientId === target.clientId) this.io.send(m, 'voice-signal', { from, data: d.data });
          break;
        }
        case 'leave': {
          this.voiceOff(c, t);
          if (t) t.leave(c.clientId);
          c.tableId = null;
          this.io.send(conn, 'state', null);
          break;
        }
        case 'tour-create': {
          if (!c.clientId) return;
          let code;
          do { code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join(''); } while (this.tours.has(code));
          const T = new Tournament(this, code, d, { clientId: c.clientId, name: c.name });
          T.add(c.clientId, c.name);
          this.tours.set(code, T);
          c.tour = code;
          this.sendTour(T);
          this.io.broadcast('tournaments', this.tourList());
          break;
        }
        case 'tour-join': {
          const T = this.tours.get(String(d.code || '').toUpperCase());
          if (!T) { this.io.send(conn, 'toast', 'Ce tournoi n\'existe plus.'); this.io.send(conn, 'tour', null); return; }
          if (T.state === 'waiting') T.add(c.clientId, c.name);
          c.tour = T.code;
          this.sendTour(T);
          this.io.broadcast('tournaments', this.tourList());
          break;
        }
        case 'tour-leave': {
          const T = this.tours.get(c.tour);
          if (T) { T.remove(c.clientId); this.sendTour(T); this.io.broadcast('tournaments', this.tourList()); }
          c.tour = null;
          this.io.send(conn, 'tour', null);
          break;
        }
        case 'tour-start': {
          const T = this.tours.get(c.tour);
          if (!T || T.org !== c.clientId) return this.io.send(conn, 'toast', 'Seul l\'organisateur lance le tournoi.');
          if (T.state !== 'waiting') return;
          if (T.players.length < 2) return this.io.send(conn, 'toast', 'Il faut au moins 2 joueurs inscrits.');
          T.start();
          this.io.broadcast('tournaments', this.tourList());
          break;
        }
        case 'tours': this.io.send(conn, 'tournaments', this.tourList()); break;
        case 'act': {
          if (!t) return;
          const r = t.act(c.clientId, d);
          if (r && r.error) this.io.send(conn, 'toast', r.error);
          break;
        }
      }
    }
    drop(conn) {
      const c = this.conns.get(conn);
      this.conns.delete(conn);
      if (!c || c.tableId == null) return;
      const still = [...this.conns.values()].some(x => x.clientId === c.clientId);
      if (c.inVoice) { const tv = this.getT(c.tableId); if (tv) { this.voiceOff(c, tv); this.push(tv); } }
      if (!still) {
        const t = this.getT(c.tableId);
        if (!t) return;
        this.voiceOff(c, t);
        t.disconnect(c.clientId);
      }
    }
  }

  return { Table, Lobby, Hub, Tournament, DELAY, BOT_NAMES, setStatHook };
});
