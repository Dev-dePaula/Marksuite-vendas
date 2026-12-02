import { createHmac, timingSafeEqual } from 'node:crypto';
import { getSession, allSessions, saveSession, PREFIX } from './store.js';
import { handleMessage } from './agent.js';
import { waEnabled, sendText, sendOptions } from './wa-api.js';

export { waEnabled };

// Converte itens da outbox (formato do simulador) em mensagens reais de WhatsApp
async function deliver(to, items) {
  for (const it of items) {
    if (it.type === 'text') await sendText(to, it.text);
    else if (it.type === 'options') await sendOptions(to, it.options);
    else if (it.type === 'system') {
      const s = it.system;
      await sendText(to, `*${s.nome}: ERP de gestão completo*\n${s.resumo}\n\n*O que inclui:*\n${s.modulos.map((m) => `• *${m.nome}*: ${m.linha}`).join('\n')}\n\n*Destaques:*\n${s.destaques.map((d) => `✔ ${d}`).join('\n')}`);
    }
  }
}

function validSignature(req, raw) {
  const secret = process.env.WA_APP_SECRET;
  if (!secret) return false; // sem segredo configurado, recusa (nunca aceita sem validar)
  const sig = String(req.headers['x-hub-signature-256'] || '');
  const expected = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// GET /webhook/whatsapp: verificação inicial feita pela Meta
export function verifyWebhook(url, res) {
  const ok = url.searchParams.get('hub.mode') === 'subscribe' && !!process.env.WA_VERIFY_TOKEN && url.searchParams.get('hub.verify_token') === process.env.WA_VERIFY_TOKEN;
  console.log(`[WA] verificação do webhook: ${ok ? 'OK' : 'RECUSADA (token diferente)'}`);
  res.writeHead(ok ? 200 : 403);
  res.end(ok ? url.searchParams.get('hub.challenge') : 'forbidden');
}

const retryAt = new Map();
const seen = new Set(); // evita processar a mesma mensagem duas vezes (a Meta reenvia)
const busyN = new Map();
const busy = (k) => (busyN.get(k) || 0) > 0;

// POST /webhook/whatsapp: mensagens e status de entrega
export function receiveWebhook(req, res, raw) {
  if (!validSignature(req, raw)) { console.log('[WA] POST recusado: assinatura inválida'); res.writeHead(401); return res.end('bad signature'); }
  res.writeHead(200); res.end('ok'); // responde rápido; processa depois
  let body; try { body = JSON.parse(raw); } catch { return; }
  for (const entry of body.entry ?? []) for (const ch of entry.changes ?? []) {
    const v = ch.value ?? {};
    for (const st of v.statuses ?? []) console.log(`[WA] status ${st.status} para ${st.recipient_id}`, st.errors ? JSON.stringify(st.errors) : '');
    for (const m of v.messages ?? []) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      if (seen.size > 5000) seen.clear();
      processMessage(m).catch((e) => console.error('[WA] falha', e));
    }
  }
}

async function processMessage(m) {
  const from = m.from;
  if (m.type === 'interactive') m = { ...m, type: 'text', text: { body: m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '' } };
  if (m.type !== 'text' || !m.text?.body) return void (await sendText(from, 'Por enquanto só entendo mensagens de texto 🙂 Escreva o que precisa.'));
  busyN.set(from, (busyN.get(from) || 0) + 1);
  try {
    const s = getSession(PREFIX + from);
    const reply = await handleMessage(s, m.text.body);
    const items = s.outbox.splice(0);
    await deliver(from, [...(reply ? [{ type: 'text', text: reply }] : []), ...items]); // texto primeiro, cartões depois
  } finally { busyN.set(from, busyN.get(from) - 1); }
}

// Mensagens assíncronas (avisos de fecho à equipe, respostas /r da equipe ao cliente) saem para o WhatsApp a cada 3s
export function startWhatsAppFlusher() {
  setInterval(async () => {
    if (!waEnabled()) return;
    for (const s of allSessions()) {
      if (!s.id.startsWith(PREFIX) || !s.outbox.length || s.pending > 0 || busy(s.id.slice(PREFIX.length))) continue;
      const to = s.id.slice(PREFIX.length);
      if (/^999\d{9}$/.test(to)) continue; // números do simulador: quem entrega é o /api/poll da página
      if ((retryAt.get(to) || 0) > Date.now()) continue;
      const items = s.outbox.splice(0);
      try { await deliver(to, items); retryAt.delete(to); }
      catch (e) { console.error('[WA] flush', e.message); s.outbox.unshift(...items); retryAt.set(to, Date.now() + 60_000); } // não perde a mensagem: tenta de novo em 1 min
    }
  }, 3000);
}
