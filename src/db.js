import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
export const db = new DatabaseSync(process.env.DB_PATH || fileURLToPath(new URL('../data/vendas.db', import.meta.url)));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 3000;

  CREATE TABLE IF NOT EXISTS leads (
    phone      TEXT PRIMARY KEY,           -- WhatsApp do prospect (normalizado)
    status     TEXT NOT NULL DEFAULT 'NOVO', -- NOVO | CONTACTADO | CONVERTIDO | PERDIDO (como no SuperAdmin do MarkSuite)
    score      INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    data       TEXT NOT NULL               -- registo completo em JSON
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id         TEXT PRIMARY KEY,           -- wa:<telefone>
    handoff    INTEGER NOT NULL DEFAULT 0, -- 1 = conversa entregue a uma pessoa; o agente não responde
    ad         TEXT,                       -- anúncio de origem (JSON)
    updated_at INTEGER NOT NULL,
    history    TEXT NOT NULL               -- histórico da conversa com o Gemini (JSON)
  );

  -- Contas de teste de 7 dias (SIMULADAS: ainda não ligadas ao banco do MarkSuite; a senha guarda-se só como hash)
  CREATE TABLE IF NOT EXISTS trial_accounts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    phone      TEXT NOT NULL,
    email      TEXT NOT NULL,
    company    TEXT NOT NULL,
    contact    TEXT NOT NULL,
    pass_hash  TEXT NOT NULL,
    simulated  INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  -- Perguntas que o agente não soube responder: alimentam a melhoria da base de conhecimento
  CREATE TABLE IF NOT EXISTS unanswered (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    phone      TEXT,
    question   TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    resolved   INTEGER NOT NULL DEFAULT 0
  );
`);

const qLead = db.prepare('SELECT data FROM leads WHERE phone = ?');
const qLeads = db.prepare('SELECT data FROM leads ORDER BY updated_at DESC LIMIT ?');
const qPutLead = db.prepare(`INSERT INTO leads (phone, status, score, updated_at, data) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(phone) DO UPDATE SET status=excluded.status, score=excluded.score, updated_at=excluded.updated_at, data=excluded.data`);
export const getLead = (phone) => { const r = qLead.get(phone); return r ? JSON.parse(r.data) : undefined; };
export const recentLeads = (n = 10) => qLeads.all(n).map((r) => JSON.parse(r.data));
export const putLead = (l) => qPutLead.run(l.phone, l.status || 'NOVO', l.score?.pontos ?? 0, Date.now(), JSON.stringify(l));

const qAddQ = db.prepare('INSERT INTO unanswered (phone, question, created_at) VALUES (?, ?, ?)');
export const addUnanswered = (phone, question) => qAddQ.run(phone, String(question).slice(0, 500), Date.now());
export const openUnanswered = (n = 10) => db.prepare('SELECT id, phone, question FROM unanswered WHERE resolved = 0 ORDER BY id DESC LIMIT ?').all(n);
export const resolveUnanswered = (id) => db.prepare('UPDATE unanswered SET resolved = 1 WHERE id = ?').run(Number(id)).changes;
