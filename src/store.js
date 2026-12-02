import { db } from './db.js';

// SQLite é a fonte da verdade; o Map é cache em memória (carregado na partida, gravado a cada mudança).
const sessions = new Map();
export const PREFIX = 'wa:';
export const phoneOfId = (id) => id.slice(PREFIX.length);

const putSession = db.prepare(`INSERT INTO sessions (id, handoff, ad, updated_at, history) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET handoff=excluded.handoff, ad=excluded.ad, updated_at=excluded.updated_at, history=excluded.history`);
export const saveSession = (s) => putSession.run(s.id, s.handoff ? 1 : 0, s.ad ? JSON.stringify(s.ad) : null, Date.now(), JSON.stringify(s.history));

const mk = (id, r) => ({ id, history: r ? JSON.parse(r.history) : [], outbox: [], handoff: !!r?.handoff, handoffAcked: !!r?.handoff, ad: r?.ad ? JSON.parse(r.ad) : undefined, turn: 0 });
for (const r of db.prepare('SELECT * FROM sessions').all()) sessions.set(r.id, mk(r.id, r));

export function getSession(id) {
  if (!sessions.has(id)) sessions.set(id, mk(id));
  return sessions.get(id);
}
export const allSessions = () => [...sessions.values()];
