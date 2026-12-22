/* Comptes joueurs : Postgres (Neon) si DATABASE_URL existe, sinon mémoire. */
const crypto = require('crypto');

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS players (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL UNIQUE,
    pin_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    last_seen TIMESTAMPTZ DEFAULT NOW(),
    games INTEGER DEFAULT 0,
    wins INTEGER DEFAULT 0,
    points INTEGER DEFAULT 0,
    best INTEGER,
    tournaments_won INTEGER DEFAULT 0,
    renonces_prises INTEGER DEFAULT 0,
    versements_justes INTEGER DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    player_id INTEGER NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )`
];

const PUBLIC = 'id, name, games, wins, points, best, tournaments_won, renonces_prises, versements_justes';
const key = name => String(name).trim().toLowerCase();
const sha = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');
function checkPin(pin, salt, hash) {
  const a = Buffer.from(hashPin(pin, salt), 'hex'), b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------- Postgres ---------- */
function pgStore(pool) {
  const q = (sql, args) => pool.query(sql, args).then(r => r.rows);
  return {
    kind: 'postgres',
    async init() { for (const s of SCHEMA) await q(s); },
    async findByName(name) { return (await q('SELECT * FROM players WHERE name_key = $1', [key(name)]))[0] || null; },
    async create(name, pin) {
      const salt = crypto.randomBytes(16).toString('hex');
      return (await q('INSERT INTO players (name, name_key, pin_hash, salt) VALUES ($1, $2, $3, $4) RETURNING ' + PUBLIC, [name, key(name), hashPin(pin, salt), salt]))[0];
    },
    async get(id) { return (await q('SELECT ' + PUBLIC + ' FROM players WHERE id = $1', [id]))[0] || null; },
    async touch(id) { await q('UPDATE players SET last_seen = NOW() WHERE id = $1', [id]); },
    async addSession(token, id) { await q('INSERT INTO sessions (token_hash, player_id) VALUES ($1, $2)', [sha(token), id]); },
    async sessionUser(token) {
      const r = (await q('SELECT player_id FROM sessions WHERE token_hash = $1', [sha(token)]))[0];
      return r ? this.get(r.player_id) : null;
    },
    async delSession(token) { await q('DELETE FROM sessions WHERE token_hash = $1', [sha(token)]); },
    async game(id, score, win) {
      await q('UPDATE players SET games = games + 1, wins = wins + $2, points = points + $3, best = CASE WHEN best IS NULL OR best < $3 THEN $3 ELSE best END WHERE id = $1', [id, win ? 1 : 0, score]);
    },
    async bump(id, field) {
      if (!['renonces_prises', 'versements_justes', 'tournaments_won'].includes(field)) return;
      await q('UPDATE players SET ' + field + ' = ' + field + ' + 1 WHERE id = $1', [id]);
    },
    async top(n) { return q('SELECT ' + PUBLIC + ' FROM players WHERE games > 0 OR tournaments_won > 0 ORDER BY wins DESC, points DESC, id ASC LIMIT $1', [n]); },
    async rank(id) {
      const me = await this.get(id);
      if (!me) return null;
      const r = (await q('SELECT COUNT(*) AS n FROM players WHERE (games > 0 OR tournaments_won > 0) AND (wins > $1 OR (wins = $1 AND points > $2) OR (wins = $1 AND points = $2 AND id < $3))', [me.wins, me.points, me.id]))[0];
      return { ...me, rank: Number(r.n) + 1 };
    }
  };
}

/* ---------- mémoire (tests, démo, pas de base configurée) ---------- */
function memStore() {
  const players = [], sessions = new Map();
  const pub = p => p && (({ pin_hash, salt, name_key, ...rest }) => rest)(p);
  const order = (a, b) => b.wins - a.wins || b.points - a.points || a.id - b.id;
  const active = p => p.games > 0 || p.tournaments_won > 0;
  return {
    kind: 'memoire',
    async init() {},
    async findByName(name) { return players.find(p => p.name_key === key(name)) || null; },
    async create(name, pin) {
      if (players.some(p => p.name_key === key(name))) throw new Error('duplicate');
      const salt = crypto.randomBytes(16).toString('hex');
      const p = { id: players.length + 1, name, name_key: key(name), pin_hash: hashPin(pin, salt), salt, games: 0, wins: 0, points: 0, best: null, tournaments_won: 0, renonces_prises: 0, versements_justes: 0 };
      players.push(p);
      return pub(p);
    },
    async get(id) { return pub(players.find(p => p.id === id)) || null; },
    async touch() {},
    async addSession(token, id) { sessions.set(sha(token), id); },
    async sessionUser(token) { const id = sessions.get(sha(token)); return id ? this.get(id) : null; },
    async delSession(token) { sessions.delete(sha(token)); },
    async game(id, score, win) {
      const p = players.find(x => x.id === id); if (!p) return;
      p.games++; p.wins += win ? 1 : 0; p.points += score; if (p.best == null || p.best < score) p.best = score;
    },
    async bump(id, field) { const p = players.find(x => x.id === id); if (p && field in p) p[field]++; },
    async top(n) { return players.filter(active).sort(order).slice(0, n).map(pub); },
    async rank(id) {
      const p = players.find(x => x.id === id); if (!p) return null;
      return { ...pub(p), rank: players.filter(active).filter(x => order(x, p) < 0).length + 1 };
    }
  };
}

function open(opts = {}) {
  if (opts.pool) return pgStore(opts.pool);
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    return pgStore(new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 5 }));
  }
  return memStore();
}

module.exports = { open, checkPin };
