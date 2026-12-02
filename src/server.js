import http from 'node:http';
import { readFileSync } from 'node:fs';
import { getSession, PREFIX } from './store.js';
import { handleMessage, agentName, applyTrialNotice } from './agent.js';
import { verify } from './signing.js';
import { verifyWebhook, receiveWebhook, startWhatsAppFlusher, waEnabled } from './whatsapp.js';
import { owners, isOwner } from './leads.js';
import { stats } from './knowledge.js';

const PORT = Number(process.env.PORT || 3200);
const pub = (f) => new URL('../public/' + f, import.meta.url);
const json = (res, data, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
const MAX_BODY = 256 * 1024; // teto do corpo do pedido (o webhook da Meta é bem menor)
const readRaw = (req) => new Promise((resolve, reject) => {
  let b = '', n = 0;
  req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { reject(Object.assign(new Error('corpo demasiado grande'), { status: 413 })); req.destroy(); } else b += c; });
  req.on('end', () => resolve(b));
  req.on('error', reject);
});
const readBody = async (req) => { const raw = await readRaw(req); try { return JSON.parse(raw || '{}'); } catch { return {}; } };
// O simulador (/ e /api/*) pode agir como cliente OU como equipe, por isso só é aceite da própria máquina (ALLOW_REMOTE_SIM=1 desativa)
const isLoopback = (a = '') => a === '::1' || a === '127.0.0.1' || a === '::ffff:127.0.0.1';
const simAllowed = (req) => {
  if (process.env.ALLOW_REMOTE_SIM === '1') return true;
  if (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']) return false;
  if (!isLoopback(req.socket.remoteAddress)) return false;
  const o = req.headers.origin; // bloqueia páginas de outros sites a chamar o simulador pelo browser
  return !o || new URL(o).host === req.headers.host;
};
const ipHits = new Map();
const ipTooMany = (ip) => { const now = Date.now(), a = (ipHits.get(ip) || []).filter((x) => now - x < 3_600_000); a.push(now); ipHits.set(ip, a); return a.length > 120; };
const drain = (s) => s.outbox.splice(0);
// Ordem de entrega: texto do agente primeiro e, depois, os cartões a que o texto se refere (reply nulo = já está com uma pessoa)
export const orderItems = (items, reply) => [...(reply ? [{ type: 'text', text: reply }] : []), ...items];

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  // Requisição vinda do túnel público (Cloudflare): por defeito só o webhook. Com PUBLIC_CHAT=1 abre também o chat de cliente (nunca comandos da equipe)
  const remote = !!(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']);
  const internal = url.pathname === '/internal/trial-notice'; // avisos do MarkSuite: protegidos por assinatura HMAC
  const chatPath = url.pathname === '/' || ['/api/sim', '/api/message', '/api/poll'].includes(url.pathname);
  const publicChat = remote && process.env.PUBLIC_CHAT === '1' && chatPath;
  if (remote && !/^\/webhook\//.test(url.pathname) && !internal && !publicChat) { res.writeHead(404); return res.end('not found'); }
  try {
    if (publicChat && url.pathname === '/api/poll') { // visitante remoto: só números de teste do simulador, nunca o da equipe
      const ph = url.searchParams.get('phone') || '';
      if (!/^999\d{9}$/.test(ph) || isOwner(ph)) { res.writeHead(403); return res.end('forbidden'); }
    }
    if (internal) {
      if (req.method !== 'POST') { res.writeHead(404); return res.end('not found'); }
      const raw = await readRaw(req);
      if (!verify([process.env.AGENT_NOTIFY_SECRET, process.env.AGENT_NOTIFY_SECRET_PREV], req.headers, 'POST', '/internal/trial-notice', raw)) { console.warn('[internal] aviso recusado (assinatura)'); res.writeHead(404); return res.end('not found'); }
      let p; try { p = JSON.parse(raw); } catch { return json(res, { error: 'json inválido' }, 400); }
      const r = applyTrialNotice(p);
      return json(res, r, r.ok ? 200 : 400);
    }
    if (!/^\/webhook\//.test(url.pathname) && !publicChat && !simAllowed(req)) { res.writeHead(403); return res.end('forbidden'); }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(readFileSync(pub('index.html')));
    }
    if (url.pathname === '/api/sim') return json(res, { agent: agentName() }); // só simulador
    if (req.method === 'POST' && url.pathname === '/api/message') {
      const { phone, text } = await readBody(req);
      if (!phone || !text) return json(res, { error: 'phone e text são obrigatórios' }, 400);
      if (publicChat) { // visitante remoto: só números de teste do simulador (nunca o da equipe) e limite por IP para proteger o custo do modelo
        if (!/^999\d{9}$/.test(String(phone)) || isOwner(String(phone))) return json(res, { error: 'não permitido' }, 403);
        if (ipTooMany(String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']))) return json(res, { items: [{ type: 'text', text: 'Recebemos muitas mensagens deste endereço. Tente novamente mais tarde.' }] });
      }
      const s = getSession(PREFIX + phone);
      const reply = await handleMessage(s, String(text).slice(0, 2000));
      return json(res, { items: orderItems(drain(s), reply) });
    }
    if (url.pathname === '/api/poll') { // mensagens assíncronas (avisos à equipe, respostas /r)
      const ps = getSession(PREFIX + (url.searchParams.get('phone') || ''));
      return json(res, { items: ps.pending > 0 ? [] : drain(ps) });
    }
    if (url.pathname === '/webhook/whatsapp') {
      if (req.method === 'GET') return verifyWebhook(url, res);
      if (req.method === 'POST') return receiveWebhook(req, res, await readRaw(req));
    }
    res.writeHead(404);
    res.end('not found');
  } catch (e) {
    console.error(e);
    json(res, { error: e.message }, e.status || 500);
  }
}).listen(PORT, process.env.HOST || '127.0.0.1', () => {
  const k = stats();
  console.log(`${agentName()} em http://localhost:${PORT}  ·  base: ${k.trechos} trechos / ${k.ficheiros} temas`);
  startWhatsAppFlusher();
  console.log(`WhatsApp: ${waEnabled() ? 'ativo' : 'desativado (faltam WA_TOKEN/WA_PHONE_NUMBER_ID)'} · equipe: ${owners().join(', ')}`);
});
