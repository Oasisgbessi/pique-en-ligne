/* Serveur du Pique en ligne : node server.js puis ouvrir http://localhost:3000 */
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const { Hub, BOT_NAMES, setStatHook } = require('./shared/table.js');
const DB = require('./db.js');

function start(opts = {}) {
  const db = opts.db || DB.open();
  const app = express();
  app.use(express.static(path.join(__dirname, 'public')));
  app.use('/shared', express.static(path.join(__dirname, 'shared')));
  app.get('/sante', (req, res) => res.send('ok'));
  /* serveurs ICE du vocal : STUN par défaut ; relais TURN si METERED_TURN_URL (lien d'identifiants Open Relay) ou ICE_SERVERS (JSON) est réglé sur Render */
  let iceCache = null, iceAt = 0;
  app.get('/ice.json', async (req, res) => {
    if (!process.env.METERED_TURN_URL && !process.env.ICE_SERVERS) console.log('ICE : aucune variable de relais réglée');
    const base = [{ urls: 'stun:stun.l.google.com:19302' }];
    try {
      if (process.env.ICE_SERVERS) return res.json(base.concat(JSON.parse(process.env.ICE_SERVERS)));
      if (process.env.METERED_TURN_URL && typeof fetch === 'function') {
        if (!iceCache || Date.now() - iceAt > 30 * 60 * 1000) {
          const r = await fetch(process.env.METERED_TURN_URL);
          const j = await r.json();
          if (Array.isArray(j)) { iceCache = j; iceAt = Date.now(); console.log('ICE : relais TURN prêt (' + j.length + ' serveurs)'); }
          else console.log('ICE : réponse du relais refusée, statut ' + r.status + ' : ' + JSON.stringify(j).slice(0, 160));
        }
        if (iceCache) return res.json(base.concat(iceCache));
      }
    } catch (e) { console.log('ICE : relais indisponible', e.message); }
    res.json(base);
  });

  const server = http.createServer(app);
  const io = new Server(server, { pingInterval: 10000, pingTimeout: 20000 });
  const hub = new Hub({
    send: (sid, ev, data) => io.to(sid).emit(ev, data),
    broadcast: (ev, data) => {
      for (const [sid] of sessions) io.to(sid).emit(ev, data);
    }
  });

  /* ---------- comptes ---------- */
  const sessions = new Map(); // socket.id -> { uid, name, token }
  const active = new Map();   // uid -> socket.id
  const fails = new Map();    // nom (minuscules) -> [horodatages des échecs]
  const RESERVED = new Set([...BOT_NAMES, 'bot', 'bots', 'arbitre', 'admin'].map(n => n.toLowerCase()));
  const uidOf = cid => (/^u(\d+)$/.exec(cid || '') || [])[1];
  const log = e => console.error('[comptes]', e && e.message ? e.message : e);

  setStatHook(e => {
    if (e.type === 'game') e.players.forEach(p => { const id = uidOf(p.id); if (id) db.game(+id, p.score, p.win).catch(log); });
    if (e.type === 'renonce') {
      const c = uidOf(e.cheater), b = uidOf(e.by);
      if (c) db.bump(+c, 'renonces_prises').catch(log);
      if (b) db.bump(+b, 'versements_justes').catch(log);
    }
    if (e.type === 'tournoi') { const w = uidOf(e.winner); if (w) db.bump(+w, 'tournaments_won').catch(log); }
  });

  function validName(n) {
    const v = String(n || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
    if (v.length < 2 || v.length > 18) return { error: 'Ton pseudo doit faire entre 2 et 18 caractères.' };
    if (!/^[\p{L}\p{N} ._'-]+$/u.test(v)) return { error: 'Lettres, chiffres, espaces, points et tirets seulement.' };
    if (RESERVED.has(v.toLowerCase())) return { error: 'Ce pseudo est réservé aux bots. Choisis-en un autre.' };
    return { name: v };
  }
  const validPin = p => /^\d{4}$/.test(String(p || ''));
  function tooMany(k) {
    const now = Date.now(), list = (fails.get(k) || []).filter(t => now - t < 10 * 60e3);
    fails.set(k, list);
    if (list.length < 5) return null;
    return Math.max(1, Math.ceil((list[0] + 10 * 60e3 - now) / 60e3));
  }

  async function signIn(socket, player, token) {
    const sid = socket.id;
    const old = active.get(player.id);
    sessions.set(sid, { uid: player.id, name: player.name, token });
    active.set(player.id, sid);
    socket.emit('auth-ok', { id: player.id, name: player.name, token });
    hub.handle(sid, 'hello', { clientId: 'u' + player.id, name: player.name });
    if (old && old !== sid) {
      sessions.delete(old);
      io.to(old).emit('kicked', { msg: 'Ton compte vient de se connecter sur un autre appareil.' });
      hub.drop(old);
    }
    db.touch(player.id).catch(log);
  }
  async function newToken(id) {
    const token = crypto.randomBytes(32).toString('hex');
    await db.addSession(token, id);
    return token;
  }

  async function onAuth(socket, ev, d) {
    d = d || {};
    if (ev === 'auth-token') {
      const p = d.token ? await db.sessionUser(String(d.token).slice(0, 80)) : null;
      if (!p) return socket.emit('auth-fail', { reason: 'token', error: 'Ta session a expiré, reconnecte-toi.' });
      return signIn(socket, p, d.token);
    }
    if (ev === 'auth-logout') {
      const s = sessions.get(socket.id);
      if (s) {
        if (s.token) await db.delSession(s.token);
        sessions.delete(socket.id);
        if (active.get(s.uid) === socket.id) active.delete(s.uid);
        hub.drop(socket.id);
      }
      return socket.emit('auth-out');
    }
    const v = validName(d.name);
    if (v.error) return socket.emit('auth-fail', { error: v.error });
    const k = v.name.toLowerCase();
    const wait = tooMany(k);
    if (wait) return socket.emit('auth-fail', { error: 'Trop d\'essais ratés pour ce pseudo. Réessaie dans ' + wait + ' minute' + (wait > 1 ? 's' : '') + '.' });
    if (!validPin(d.pin)) return socket.emit('auth-fail', { error: 'Le code doit faire exactement 4 chiffres.' });
    const existing = await db.findByName(v.name);
    if (ev === 'auth-login') {
      if (!existing) return socket.emit('auth-new', { name: v.name });
      if (!DB.checkPin(d.pin, existing.salt, existing.pin_hash)) {
        fails.get(k).push(Date.now());
        const left = 5 - fails.get(k).length;
        return socket.emit('auth-fail', { error: 'Code incorrect pour ' + existing.name + '.' + (left > 0 ? ' Encore ' + left + ' essai' + (left > 1 ? 's' : '') + '.' : ' Réessaie dans 10 minutes.') });
      }
      fails.delete(k);
      const p = await db.get(existing.id);
      return signIn(socket, p, await newToken(p.id));
    }
    if (ev === 'auth-register') {
      if (existing) return socket.emit('auth-fail', { error: 'Ce pseudo est déjà pris. Choisis-en un autre, ou entre son code.' });
      if (String(d.pin) !== String(d.pin2)) return socket.emit('auth-fail', { error: 'Les deux codes ne sont pas identiques.' });
      let p;
      try { p = await db.create(v.name, d.pin); } catch (e) { return socket.emit('auth-fail', { error: 'Ce pseudo est déjà pris. Choisis-en un autre.' }); }
      return signIn(socket, p, await newToken(p.id));
    }
  }

  async function leaderboard(socket) {
    const s = sessions.get(socket.id);
    const top = await db.top(20);
    const me = s ? await db.rank(s.uid) : null;
    socket.emit('leaderboard', { top, me });
  }

  const GAME_EVENTS = ['join', 'leave', 'act', 'chat', 'voice-join', 'voice-leave', 'voice-signal', 'tour-create', 'tour-join', 'tour-leave', 'tour-start', 'tours'];
  io.on('connection', socket => {
    for (const ev of ['auth-token', 'auth-login', 'auth-register', 'auth-logout']) {
      socket.on(ev, d => onAuth(socket, ev, d).catch(e => { log(e); socket.emit('auth-fail', { error: 'Le serveur des comptes ne répond pas. Réessaie dans un instant.' }); }));
    }
    socket.on('leaderboard', () => leaderboard(socket).catch(e => { log(e); socket.emit('toast', 'Classement indisponible pour le moment.'); }));
    for (const ev of GAME_EVENTS) {
      socket.on(ev, data => {
        if (!sessions.has(socket.id)) return socket.emit('auth-fail', { reason: 'token', error: 'Connecte-toi pour jouer.' });
        try { hub.handle(socket.id, ev, data); } catch (e) { console.error(e); }
      });
    }
    socket.on('disconnect', () => {
      const s = sessions.get(socket.id);
      sessions.delete(socket.id);
      if (s && active.get(s.uid) === socket.id) active.delete(s.uid);
      hub.drop(socket.id);
    });
  });

  const ready = db.init().then(() => console.log('Comptes : stockage ' + db.kind + ' prêt.')).catch(e => console.error('Comptes : base indisponible —', e.message));
  const PORT = opts.port != null ? opts.port : (process.env.PORT || 3000);
  server.listen(PORT, () => console.log('Pique en ligne sur le port ' + server.address().port));
  return { server, io, hub, db, ready };
}

if (require.main === module) start();
module.exports = { start };
