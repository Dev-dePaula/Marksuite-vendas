// Assinatura de pedidos entre o agente e o MarkSuite (HMAC-SHA256). Tem de bater com app/Support/AgentSignature.php do marksuite-laravel.
// Canónico: timestamp \n nonce \n MÉTODO \n caminho \n sha256(corpo). Janela de 60 s + nonce de uso único (anti-replay).
import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const WINDOW = 60;
const canonical = (ts, nonce, method, path, body) => [ts, nonce, method.toUpperCase(), path, createHash('sha256').update(body).digest('hex')].join('\n');
export const sign = (secret, ts, nonce, method, path, body) => createHmac('sha256', secret).update(canonical(ts, nonce, method, path, body)).digest('hex');

export function signedHeaders(secret, method, path, body) {
  const ts = String(Math.floor(Date.now() / 1000)), nonce = randomBytes(16).toString('hex');
  return { 'X-MS-Timestamp': ts, 'X-MS-Nonce': nonce, 'X-MS-Signature': sign(secret, ts, nonce, method, path, body) };
}

const seen = new Map(); // nonce -> expira (memória; chega para uma instância)
export function verify(secrets, headers, method, path, body) {
  const ts = String(headers['x-ms-timestamp'] || ''), nonce = String(headers['x-ms-nonce'] || ''), sig = String(headers['x-ms-signature'] || '');
  if (!/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > WINDOW) return false;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(sig)) return false;
  let ok = false;
  for (const s of secrets) {
    if (String(s || '').length < 32) continue;
    const a = Buffer.from(sign(s, ts, nonce, method, path, body)), b = Buffer.from(sig);
    if (a.length === b.length && timingSafeEqual(a, b)) ok = true; // sem "break": tempo constante
  }
  if (!ok) return false;
  const now = Date.now();
  for (const [n, exp] of seen) if (exp < now) seen.delete(n);
  if (seen.has(nonce)) return false; // replay
  seen.set(nonce, now + WINDOW * 2000 + 5000);
  return true;
}
