import http from 'node:http';
import { readFileSync } from 'node:fs';
import { getSession, PREFIX } from './store.js';
import { handleMessage, agentName } from './agent.js';
import { verifyWebhook, receiveWebhook, startWhatsAppFlusher, waEnabled } from './whatsapp.js';
import { owners } from './leads.js';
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
// O simulador (/ e /api/*) pode agir como cliente OU como equipa, por isso só é aceite da própria máquina (ALLOW_REMOTE_SIM=1 desativa)
const isLoopback = (a = '') => a === '::1' || a === '127.0.0.1' || a === '::ffff:127.0.0.1';
const simAllowed = (req) => {
  if (process.env.ALLOW_REMOTE_SIM === '1') return true;
  if (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']) return false;
  if (!isLoopback(req.socket.remoteAddress)) return false;
  const o = req.headers.origin; // bloqueia páginas de outros sites a chamar o simulador pelo browser
  return !o || new URL(o).host === req.headers.host;
};
const drain = (s) => s.outbox.splice(0);
// Ordem de entrega: texto do agente primeiro e, depois, os cartões a que o texto se refere (reply nulo = já está com uma pessoa)
export const orderItems = (items, reply) => [...(reply ? [{ type: 'text', text: reply }] : []), ...items];

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  // Requisição vinda do túnel público (Cloudflare): expõe só o webhook, nunca o simulador
  if (req.headers['cf-connecting-ip'] && !/^\/webhook\//.test(url.pathname)) { res.writeHead(404); return res.end('not found'); }
  try {
    if (!/^\/webhook\//.test(url.pathname) && !simAllowed(req)) { res.writeHead(403); return res.end('forbidden'); }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(readFileSync(pub('index.html')));
    }
    if (url.pathname === '/api/sim') return json(res, { agent: agentName(), owner: owners()[0] }); // só simulador
    if (req.method === 'POST' && url.pathname === '/api/message') {
      const { phone, text, ad } = await readBody(req);
      if (!phone || !text) return json(res, { error: 'phone e text são obrigatórios' }, 400);
      const s = getSession(PREFIX + phone);
      if (ad?.headline && !s.ad) s.ad = { headline: String(ad.headline).slice(0, 150), body: String(ad.body || '').slice(0, 300) }; // simula Click-to-WhatsApp
      const reply = await handleMessage(s, String(text).slice(0, 2000));
      return json(res, { items: orderItems(drain(s), reply) });
    }
    if (url.pathname === '/api/poll') { // mensagens assíncronas (avisos à equipa, respostas /r)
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
  console.log(`WhatsApp: ${waEnabled() ? 'ativo' : 'desativado (faltam WA_TOKEN/WA_PHONE_NUMBER_ID)'} · equipa: ${owners().join(', ')}`);
});
