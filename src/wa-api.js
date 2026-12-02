// Cliente da WhatsApp Cloud API (Meta).
const GRAPH = 'https://graph.facebook.com/v21.0';

export const waEnabled = () => !!(process.env.WA_TOKEN && process.env.WA_PHONE_NUMBER_ID);

export async function waSend(to, message) {
  const res = await fetch(`${GRAPH}/${process.env.WA_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${process.env.WA_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, ...message }),
  });
  const data = await res.json();
  if (!res.ok) {
    console.error('[WA] erro ao enviar', res.status, JSON.stringify(data));
    throw new Error(data?.error?.message || 'WhatsApp HTTP ' + res.status);
  }
  return data;
}

export const sendText = (to, body) => waSend(to, { type: 'text', text: { body, preview_url: true } });

// Botões (até 3) ou lista (4+) de resposta rápida; o cliente toca em vez de digitar
export function sendOptions(to, options) {
  const body = { text: 'Escolha uma opção:' };
  const rows = options.map((o, i) => ({ id: 'o' + i, title: o.slice(0, 20) }));
  const interactive = options.length <= 3
    ? { type: 'button', body, action: { buttons: rows.map((r) => ({ type: 'reply', reply: r })) } }
    : { type: 'list', body, action: { button: 'Ver opções', sections: [{ title: 'Opções', rows }] } };
  return waSend(to, { type: 'interactive', interactive });
}
