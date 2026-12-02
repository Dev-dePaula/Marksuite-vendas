// Leads: cadastro, pontuação, passagem a uma pessoa (handoff) e comandos da equipe/dono.
import { randomBytes, createHash } from 'node:crypto';
import { marksuiteEnabled, createRemoteTrial } from './marksuite.js';
import { db, getLead, putLead, recentLeads, addUnanswered, openUnanswered, resolveUnanswered } from './db.js';
import { getSession, saveSession, phoneOfId, PREFIX } from './store.js';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const PLANS = ['teste', 'basico', 'pro', 'empresarial']; // os mesmos do SuperAdmin do MarkSuite
export const URGENCIA = ['agora', 'este_mes', 'a_pesquisar'];

// ---------- telefones ----------
export function normPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 9 && d[0] === '9') d = '244' + d; // telemóvel angolano sem indicativo
  return /^\d{11,15}$/.test(d) ? d : null;
}
// NIF de empresa (10 dígitos) ou BI de pessoa singular (9 dígitos + 2 letras + 3 dígitos): validação de FORMATO
const normNif = (raw) => String(raw || '').toUpperCase().replace(/[\s.-]/g, '');
const nifOk = (raw) => { const d = normNif(raw); return /^\d{10}$/.test(d) || /^\d{9}[A-Z]{2}\d{3}$/.test(d); };

// Números do Brasil: a Meta pode entregar o mesmo telemóvel com ou sem o 9.º dígito
export const variants = (p) => (/^55\d{2}9\d{8}$/.test(p) ? [p, p.slice(0, 4) + p.slice(5)] : /^55\d{2}[6-9]\d{7}$/.test(p) ? [p, p.slice(0, 4) + '9' + p.slice(4)] : [p]);

/** Equipe/dono que recebe os avisos de fecho (OWNER_PHONES). Sem a variável, um número fictício de desenvolvimento. */
export const owners = () => {
  const env = (process.env.OWNER_PHONES || '').split(',').map(normPhone).filter(Boolean);
  return env.length ? env : ['244900000000'];
};
export const isOwner = (phone) => owners().some((o) => variants(o).includes(phone));
export const link = (phone) => `https://wa.me/${phone}`;

export function notifyOwners(text) {
  for (const p of owners()) { const s = getSession(PREFIX + p); s.outbox.push({ type: 'text', text }); saveSession(s); }
}

/** Pontuação do lead (0–100). Quente ≥ 70, morno ≥ 40. */
export function leadScore(l) {
  let s = { agora: 40, este_mes: 25, a_pesquisar: 5 }[l.urgencia] ?? 10;
  if (l.decisor === true) s += 25;
  if ((l.users || 0) >= 5) s += 15; else if ((l.users || 0) >= 2) s += 8;
  if ((l.interests || []).length >= 2) s += 10;
  if (l.nif && l.email) s += 10;
  s = Math.min(100, s);
  return { pontos: s, nivel: s >= 70 ? 'QUENTE' : s >= 40 ? 'MORNO' : 'FRIO' };
}

/** Grava/actualiza o lead. Devolve { ok:false, erros } para o agente corrigir só o dado errado. */
export function saveLead(session, d) {
  const phone = phoneOfId(session.id), errors = {};
  const name = String(d.name ?? '').trim(), company = String(d.company ?? '').trim(), email = String(d.email ?? '').trim().toLowerCase();
  if (name.length < 2) errors.name = 'Informe o nome';
  if (company.length < 2) errors.company = 'Informe o nome da empresa';
  if (!EMAIL.test(email)) errors.email = 'E-mail inválido';
  if (d.nif && !nifOk(d.nif)) errors.nif = 'NIF/BI inválido (NIF: 10 dígitos)';
  const contactPhone = d.phone ? normPhone(d.phone) : phone;
  if (d.phone && !contactPhone) errors.phone = 'Telefone inválido';
  if (d.consent !== true) errors.consent = 'É necessário o consentimento para a equipe o contactar';
  if (Object.keys(errors).length) return { ok: false, erros: errors };
  const prev = getLead(phone), keep = (k, v) => v ?? prev?.[k] ?? null;
  const lead = { ...prev, phone, contactPhone, name, company, email, nif: d.nif ? normNif(d.nif) : keep('nif'), role: keep('role', d.role), users: keep('users', d.users),
    interests: d.interests ?? prev?.interests ?? [], dor: keep('dor', d.dor), sistemaAtual: keep('sistemaAtual', d.sistema_atual), decisor: keep('decisor', d.decisor),
    urgencia: keep('urgencia', d.urgencia), planInterest: keep('planInterest', d.plan_interest), message: keep('message', d.message),
    consent: true, consentAt: prev?.consentAt || new Date().toISOString(), status: prev?.status || 'NOVO', source: 'whatsapp' };
  lead.score = leadScore(lead);
  putLead(lead);
  return { ok: true, lead: lead.name, empresa: lead.company, pontuacao: lead.score };
}

/**
 * Cria o acesso de teste de 7 dias. Com LARAVEL_URL + AGENT_API_SECRET cria a empresa REAL no MarkSuite (pedido assinado com HMAC);
 * sem isso fica em modo simulado (conta fictícia guardada só aqui). As credenciais vão directamente ao cliente por código:
 * o modelo (Gemini) nunca vê a senha e ela não fica no histórico da conversa.
 */
export async function createTrialAccess(session, d) {
  const phone = phoneOfId(session.id), errors = {};
  const email = String(d.email ?? '').trim().toLowerCase(), company = String(d.company ?? d.empresa ?? '').trim();
  const contact = normPhone(d.phone ?? d.telefone);
  if (!EMAIL.test(email)) errors.email = 'E-mail inválido';
  if (company.length < 2) errors.company = 'Informe o nome da empresa';
  if (!contact) errors.phone = 'Telefone inválido (com indicativo, ex.: 244923000000)';
  if (Object.keys(errors).length) return { ok: false, erros: errors };

  let acc;
  if (marksuiteEnabled()) {
    const r = await createRemoteTrial({ email, company, phone: contact, chatPhone: phone });
    if (!r.ok) return r.erros ? { ok: false, erros: r.erros } : { ok: false, erro: r.erro };
    acc = { email: r.email, senha: r.password, url: r.loginUrl, ate: String(r.trialEndsAt || '').slice(0, 10), dias: r.trialDays || 7, real: true };
  } else {
    const prev = db.prepare('SELECT email FROM trial_accounts WHERE email = ? AND expires_at > ?').get(email, Date.now());
    if (prev) return { ok: false, erros: { email: 'Já existe um teste ativo para este e-mail' } };
    const senha = randomBytes(12).toString('base64url');
    const now = Date.now(), expires = now + 7 * 86400_000;
    db.prepare('INSERT INTO trial_accounts (phone, email, company, contact, pass_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(phone, email, company, contact, createHash('sha256').update(senha).digest('hex'), now, expires);
    acc = { email, senha, url: process.env.TRIAL_URL || '', ate: new Date(expires).toISOString().slice(0, 10), dias: 7, real: false };
  }
  const old = getLead(phone);
  const lead = { ...old, phone, contactPhone: contact, name: old?.name || company, company, email, consent: true, consentAt: old?.consentAt || new Date().toISOString(),
    status: old?.status || 'NOVO', source: 'whatsapp', trialAt: new Date().toISOString(), trialEnds: acc.ate };
  lead.score = leadScore(lead); putLead(lead);
  notifyOwners(`🧪 *Novo teste de ${acc.dias} dias*${acc.real ? '' : ' (conta simulada)'}\n${company} · ${email} · ${contact}\n${link(phone)}`);
  // Credenciais: mensagem montada aqui (nunca passa pelo modelo)
  const fim = acc.ate ? acc.ate.split('-').reverse().join('/') : '';
  session.outbox.push({ type: 'text', text: ['✅ *Acesso criado!*', '', acc.url ? `🌐 Entrar: ${acc.url}` : '', `📧 E-mail: ${acc.email}`, `🔑 Senha temporária: ${acc.senha}`,
    `⏳ Teste de ${acc.dias} dias${fim ? ' (até ' + fim + ')' : ''}`, '', 'No primeiro acesso vai definir a sua própria senha.'].filter((x, i, arr) => x !== '' || (arr[i - 1] !== '' && i)).join('\n') });
  return { ok: true, nota: 'As credenciais (e-mail, senha, link e validade) JÁ foram enviadas ao cliente directamente pelo sistema. Você não as conhece: NÃO as invente nem repita, e NÃO diga que foram enviadas por e-mail, SMS ou noutro canal: estão na mensagem logo abaixo nesta conversa. Escreva só uma frase curta a confirmar que o acesso foi criado e que no primeiro acesso ele define a própria senha.' };
}

/** Passa a conversa a uma pessoa: avisa a equipe e silencia o agente para este cliente. */
export function handoff(session, { motivo, resumo }) {
  const phone = phoneOfId(session.id), lead = getLead(phone);
  if (!lead) return { error: 'cadastro pendente: colete os dados e chame save_lead antes' };
  Object.assign(lead, { handoffAt: new Date().toISOString(), handoffReason: motivo, summary: String(resumo || '').slice(0, 1000), score: leadScore(lead) });
  putLead(lead);
  session.handoff = true;
  notifyOwners(`🔔 *Lead pronto para fecho* — ${lead.score.nivel} (${lead.score.pontos}/100) · ${motivo}\n${lead.name} — ${lead.company}${lead.role ? ' (' + lead.role + ')' : ''}${lead.decisor ? ' · decisor' : ''}\n📧 ${lead.email}${lead.nif ? ' · NIF ' + lead.nif : ''}${lead.users ? ' · ~' + lead.users + ' utilizadores' : ''}\nDor: ${lead.dor || '—'}\nUsa hoje: ${lead.sistemaAtual || '—'} · Urgência: ${lead.urgencia || '—'}\nInteresse: ${(lead.interests || []).join(', ') || '—'}${lead.planInterest ? ' · plano ' + lead.planInterest : ''}\n\n${lead.summary}\n\n👉 Responda pelo número da empresa: /r ${phone} sua mensagem\nOu abra a conversa: ${link(phone)}\nQuando acabar: /devolver ${phone} · /convertido ${phone} · /perdido ${phone}`);
  return { ok: true, nota: 'Equipe avisada. Diga ao cliente que um colega continua a conversa por aqui; não responda mais depois disto.' };
}

export const HANDOFF_ACK = 'Perfeito! A nossa equipe já recebeu o seu pedido e continua esta conversa consigo por aqui. 🙏';

/** Cliente já entregue à equipe: o modelo não é chamado; reencaminha ao dono e confirma só na 1.ª vez. */
export function onHandoffMessage(session, text) {
  const phone = phoneOfId(session.id), lead = getLead(phone);
  notifyOwners(`💬 ${lead?.name || phone} (${link(phone)}): ${text.slice(0, 500)}`);
  if (session.handoffAcked) return null;
  session.handoffAcked = true;
  return HANDOFF_ACK;
}

export function logUnanswered(session, question) {
  addUnanswered(phoneOfId(session.id), question);
  return { ok: true, nota: 'Dúvida registada para a equipe. Diga ao cliente que vai confirmar; não invente.' };
}

// ---------- comandos da equipe/dono (mensagens que começam por "/") ----------
const HELP = 'Comandos: /leads · /r <nº> <mensagem> (responder ao cliente pelo número da empresa) · /devolver <nº> · /contactado <nº> · /convertido <nº> · /perdido <nº> · /duvidas · /resolvida <id>';
export function ownerCommand(text) {
  const [cmd, arg, ...rest] = text.trim().split(/\s+/), p = normPhone(arg);
  const find = () => p && (getLead(p) || recentLeads(200).find((x) => variants(x.phone).includes(p)));
  if (cmd === '/leads') {
    const rows = recentLeads(10);
    return rows.length ? rows.map((l) => `• ${l.name} — ${l.company} [${l.status}${l.score ? ' · ' + l.score.nivel : ''}${l.handoffAt && l.status === 'NOVO' ? ' · com a equipe' : ''}] ${l.phone}`).join('\n') : 'Ainda não há leads.';
  }
  if (cmd === '/duvidas') {
    const q = openUnanswered(10);
    return q.length ? 'Dúvidas sem resposta (acrescente à base de conhecimento):\n' + q.map((x) => `#${x.id} ${x.question}`).join('\n') : 'Não há dúvidas por resolver. 👍';
  }
  if (cmd === '/resolvida') return resolveUnanswered(arg) ? 'Marcada como resolvida.' : 'Id não encontrado.';
  if (cmd === '/r') {
    const l = find(), msg = rest.join(' ').trim();
    if (!l) return 'Use: /r 244923000000 sua mensagem (o número do lead).';
    if (!msg) return 'Escreva a mensagem depois do número.';
    const s = getSession(PREFIX + l.phone); s.outbox.push({ type: 'text', text: msg.slice(0, 1500) }); saveSession(s);
    return `✅ Enviado a ${l.name}.`;
  }
  if (['/devolver', '/contactado', '/convertido', '/perdido'].includes(cmd)) {
    if (!p) return `Use: ${cmd} 244923000000`;
    const l = find();
    if (!l) return 'Lead não encontrado.';
    if (cmd === '/devolver') { const s = getSession(PREFIX + l.phone); s.handoff = false; s.handoffAcked = false; saveSession(s); return `Conversa de ${l.name} devolvida ao agente.`; }
    l.status = { '/contactado': 'CONTACTADO', '/convertido': 'CONVERTIDO', '/perdido': 'PERDIDO' }[cmd];
    putLead(l);
    return `${l.name}: estado ${l.status}.`;
  }
  return HELP;
}
