// Testes sem rede e sem modelo: recuperação da base de conhecimento, leads, handoff e comandos da equipa.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_PATH = ':memory:';
process.env.OWNER_PHONES = '+55 17 99285-3162, 244923000001';
delete process.env.GEMINI_API_KEY;
const K = await import('../src/knowledge.js');
const L = await import('../src/leads.js');
const { getSession } = await import('../src/store.js');
const { handleMessage, runTool, systemFor, TOOLS, clean } = await import('../src/agent.js');
const TOOLS_NAMES = () => TOOLS.map((t) => t.name);

// pergunta do cliente -> o trecho certo tem de estar nos 2 primeiros resultados
const RECALL = [
  ['A facturação é certificada pela AGT?', 'certificação AGT'],
  ['A faturacao e certificada pela agt', 'certificação AGT'],
  ['Como funciona a cobrança por WhatsApp?', 'Notificações ao cliente'],
  ['calcula retenção na fonte e IVA cativo?', 'Como se calcula um documento'],
  ['posso corrigir uma factura já emitida?', 'Corrigir ou anular'],
  ['quem pode aprovar despesas?', 'Perfis e permissões'],
  ['tem autenticação em dois passos 2FA?', 'Acesso e contas'],
  ['como funciona a prospecção com IA?', 'Prospecção com IA'],
  ['quanto tempo dura o período de teste?', 'Teste de 30 dias'],
  ['o sistema gera ficheiro SAF-T?', 'Funcionalidades que não existem'],
  ['tem folha de salários?', 'Funcionalidades que não existem'],
  ['o que é o índice de saúde da empresa?', 'Empresas do Grupo e índice de saúde'],
  ['quais são os agentes de IA?', 'Agentes de IA'],
  ['já uso Excel, porquê mudar?', 'Objecção: "Já uso Excel"'],
  ['como posso comparar com outros sistemas?', 'Como comparar com outros sistemas'],
  ['multa e juros de mora', 'Encargos por atraso'],
  ['o balancete e o balanço', 'Relatórios contabilísticos'],
  ['cada empresa fica separada das outras?', 'Como cada empresa fica isolada'],
];

test('base de conhecimento carregada', () => {
  const s = K.stats();
  assert.ok(s.trechos >= 40, `trechos=${s.trechos}`);
  assert.equal(s.ficheiros, 11);
});

for (const [q, titulo] of RECALL) {
  test(`recuperação: "${q}"`, () => {
    const top = K.search(q, 2).map((r) => r.titulo);
    assert.ok(top.some((t) => t.includes(titulo)), `esperava "${titulo}" em ${JSON.stringify(top)}`);
  });
}

test('pergunta sem relação não devolve lixo', () => {
  assert.equal(K.search('campeonato de futebol angolano', 3).length, 0);
});

test('a base não afirma certificação AGT nem tem preços', () => {
  const all = K.search('AGT certificação', 10).map((r) => r.texto).join(' ');
  assert.match(all, /NÃO está validada pela AGT/);
  assert.doesNotMatch(all, /\b\d[\d .]*\s?(Kz|AOA)\b.*(mês|ano|plano)/i);
});

test('prompt: ordena consultar a base, proíbe inventar e usa o anúncio', () => {
  const s = getSession('wa:244977000001'); s.ad = { headline: 'Facturação sem dor de cabeça' };
  const p = systemFor(s);
  assert.match(p, /knowledge_search/); assert.match(p, /NUNCA invente/); assert.match(p, /NÃO está validada pela AGT/);
  assert.match(p, /Facturação sem dor de cabeça/); assert.match(p, /NUNCA critique concorrentes/);
  assert.match(p, /NÃO POR MÓDULOS/); assert.match(p, /present_system/); assert.match(p, /NÃO pergunte qual é a dor/);
  assert.match(p, /Facturação, Contabilidade, Financeiro, Comercial \(CRM\)/); // os módulos estão nomeados no prompt
});

test('o prompt manda convidar para o teste e proíbe perguntar pela dor', () => {
  const p = systemFor(getSession('wa:244977000009'));
  assert.match(p, /Quer experimentar 30 dias ou prefere que lhe explique algum ponto/);
  assert.match(p, /NÃO diga "diga-me o que precisa"/);
});

test('identidade: chama-se "Vendas MarkSuite", sem nome de pessoa', () => {
  delete process.env.SALES_AGENT_NAME;
  const p = systemFor(getSession('wa:244977000008'));
  assert.match(p, /"Vendas MarkSuite"/);
  assert.doesNotMatch(p, /Kiala/);
  assert.doesNotMatch(p, /Você é a /); // não se apresenta no feminino nem com nome de pessoa
  assert.match(p, /formas neutras quanto ao género/);
});

test('limpeza de notas internas do modelo', () => {
  assert.equal(clean('Olá!\n\n(Aguardando resposta do utilizador)'), 'Olá!');
  assert.equal(clean('Olá!\n\n*(Aguardando resposta do cliente)*'), 'Olá!');
  assert.equal(clean('Olá!\n_[Nota: ferramenta chamada]_'), 'Olá!');
  assert.equal(clean('Segue (abaixo) o sistema.\n[Nota: ferramenta chamada]'), 'Segue (abaixo) o sistema.');
});

test('ferramentas: pesquisa, dúvida registada e cartões', () => {
  const s = getSession('wa:244977000001');
  assert.ok(runTool(s, 'knowledge_search', { query: 'retenção na fonte' }).trechos.length > 0);
  assert.equal(runTool(s, 'knowledge_search', { query: 'xyzqwk' }).trechos.length, 0);
  assert.ok(runTool(s, 'log_unanswered', { question: 'Integra com o BAI?' }).ok);
  runTool(s, 'present_system', {});
  runTool(s, 'present_system', {}); // não duplica o cartão
  const cards = s.outbox.filter((o) => o.type === 'system');
  assert.equal(cards.length, 1);
  const nomes = cards[0].system.modulos.map((m) => m.nome);
  for (const n of ['Facturação', 'Contabilidade', 'Financeiro', 'Comercial (CRM)', 'Projectos', 'Central de Análise', 'Automação e IA']) assert.ok(nomes.includes(n), n);
  assert.equal(TOOLS_NAMES().includes('show_modules'), false);
});

test('lead: validações, consentimento e pontuação', () => {
  const s = getSession('wa:244977000001');
  const bad = L.saveLead(s, { name: 'Rui', company: 'Loja', email: 'rui@', nif: '123', consent: false });
  assert.ok(bad.erros.email && bad.erros.nif && bad.erros.consent);
  const ok = L.saveLead(s, { name: 'Ana Dias', company: 'Dias & Filhos', email: 'ana@dias.example', consent: true, decisor: true, urgencia: 'agora', users: 6, interests: ['facturacao', 'crm'], nif: '5417000009' });
  assert.equal(ok.pontuacao.nivel, 'QUENTE');
  assert.equal(L.leadScore({ urgencia: 'a_pesquisar' }).nivel, 'FRIO');
});

test('fecho: handoff avisa a equipa, o agente cala-se e a equipa responde pelo mesmo número', async () => {
  const cli = getSession('wa:244977000001'), dono = getSession('wa:5517992853162');
  assert.match(L.handoff(getSession('wa:244000000000'), { motivo: 'fecho', resumo: 'x' }).error, /save_lead/);
  dono.outbox.length = 0;
  assert.ok(L.handoff(cli, { motivo: 'fecho', resumo: 'Quer começar o teste' }).ok);
  assert.match(dono.outbox[0].text, /Lead pronto para fecho[\s\S]*QUENTE[\s\S]*Ana Dias[\s\S]*\/r 244977000001/);
  assert.equal(await handleMessage(cli, 'quando começamos?'), L.HANDOFF_ACK);
  assert.equal(await handleMessage(cli, 'olá?'), null);
  assert.match(dono.outbox.at(-1).text, /olá\?/);
  cli.outbox.length = 0;
  assert.match(await handleMessage(dono, '/r 244977000001 Olá Ana, sou o Paulo da equipa'), /Enviado a Ana Dias/);
  assert.equal(cli.outbox[0].text, 'Olá Ana, sou o Paulo da equipa');
  assert.match(await handleMessage(dono, '/leads'), /Ana Dias[\s\S]*QUENTE/);
  assert.match(await handleMessage(dono, '/devolver 244977000001'), /devolvida/);
  assert.equal(cli.handoff, false);
  assert.match(await handleMessage(dono, '/convertido 244977000001'), /CONVERTIDO/);
});

test('/duvidas lista as perguntas sem resposta; o número brasileiro do dono é reconhecido com ou sem o 9', async () => {
  const dono = getSession('wa:551792853162'); // sem o 9.º dígito
  assert.ok(L.isOwner('551792853162') && L.isOwner('5517992853162'));
  assert.match(await handleMessage(dono, '/duvidas'), /Integra com o BAI/);
});

test('quem não é da equipa não executa comandos', async () => {
  const cli = getSession('wa:244955555555');
  assert.doesNotMatch(String(await handleMessage(cli, '/leads')), /Ana Dias/); // vai para o modelo (sem chave: aviso de configuração)
  assert.ok(!L.isOwner('244955555555'));
});
