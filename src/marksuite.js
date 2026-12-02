// Cliente do MarkSuite (Laravel): cria a empresa de teste de 7 dias a partir dos dados dados pelo cliente no chat.
// Sem LARAVEL_URL + AGENT_API_SECRET (>= 32 caracteres) fica em modo simulado (ver createTrialAccess em leads.js).
import { signedHeaders } from './signing.js';

export const marksuiteEnabled = () => !!process.env.LARAVEL_URL && String(process.env.AGENT_API_SECRET || '').length >= 32;

/** @returns {Promise<{ok:true, email, password, loginUrl, trialDays, trialEndsAt} | {ok:false, erros?:object, code?:string, erro?:string}>} */
export async function createRemoteTrial({ email, company, phone, chatPhone }) {
  const path = '/api/agent/trial';
  const body = JSON.stringify({ companyName: company, email, phone, chatPhone });
  let res;
  try {
    res = await fetch(process.env.LARAVEL_URL.replace(/\/+$/, '') + path, {
      method: 'POST', signal: AbortSignal.timeout(20_000), redirect: 'error',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...signedHeaders(process.env.AGENT_API_SECRET, 'POST', path, body) }, body,
    });
  } catch (e) { console.error('[marksuite] sem ligação:', e.name); return { ok: false, erro: 'Sistema indisponível no momento. Tente novamente em instantes.' }; }
  const data = await res.json().catch(() => ({}));
  if (res.status === 201) return { ok: true, ...data };
  console.error('[marksuite] pedido recusado', res.status, data?.code || ''); // nunca regista o corpo nem a senha
  if (res.status === 409 && data.code === 'EMAIL_EXISTS') return { ok: false, erros: { email: 'Já existe uma conta com este e-mail (peça outro e-mail ou fale com a equipe)' } };
  if (res.status === 409 && data.code === 'PHONE_EXISTS') return { ok: false, erros: { phone: 'Este telefone já fez um teste' }, code: 'PHONE_EXISTS' };
  if (res.status === 400) return { ok: false, erros: { dados: String(data.error || 'dados inválidos').slice(0, 200) } };
  if (res.status === 429) return { ok: false, erro: 'Muitos testes criados hoje. Fale com a equipe.' };
  return { ok: false, erro: 'Não foi possível criar o acesso agora. Tente novamente ou fale com a equipe.' };
}
