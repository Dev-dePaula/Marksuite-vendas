# Vendas MarkSuite: agente de vendas no WhatsApp

Agente de vendas do MarkSuite (nome configurável em `SALES_AGENT_NAME`, por defeito "Vendas MarkSuite"). Atende quem chega pelo anúncio, descobre a necessidade,
apresenta módulos e vantagens, trata objecções, regista e pontua o lead e, **no fecho, passa a conversa a uma pessoa**. Projeto independente do
assistente de gestão (`c:\agenteMarksuite`), que continua a servir os utilizadores do ERP.

## Rodar
1. `.env` (já copiado das credenciais existentes; modelo em `.env.example`). Porta **3200** para não colidir com os outros projetos.
2. `npm start` e abra http://localhost:3200. O seletor do topo escolhe **quem escreve**: cliente do anúncio, cliente directo ou equipe/dono.
3. `npm test`: 27 testes sem rede (recuperação da base, leads, handoff, comandos). `npm run eval`: **avaliação com o Gemini real** (ver abaixo).

## Como o agente "conhece o sistema de cabo a rabo"
O agente **não responde de memória**. O conhecimento vive em `knowledge/*.md` (11 temas, 66 trechos), escrito a partir do código do `marksuite-laravel`
(rotas, regras de negócio, páginas, segurança). A cada pergunta técnica o agente chama `knowledge_search`, recebe os trechos mais relevantes e responde só com eles.
- Se a base não cobre a pergunta, diz que vai confirmar, **regista a dúvida** (`log_unanswered`) e oferece passar a um colega. A equipe vê com `/duvidas`, acrescenta o
  trecho a `knowledge/` e marca com `/resolvida <id>`. É assim que o agente melhora sem mexer em código.
- Para atualizar o conhecimento: edite/adicione ficheiros `.md` (formato `## Título` + texto) e reinicie. Cada `##` é um trecho.
- `knowledge/10-limites-e-o-que-nao-existe.md` lista o que **não** deve afirmar (AGT, preços, clientes, concorrentes, SAF-T, salários...).

| Ficheiro | Conteúdo |
|---|---|
| 00 visão geral | o que é, módulos do menu, para quem, isolamento, perfis |
| 01 facturação | 10 tipos de documento, cálculo (IVA, retenção, cativo, regimes), emissão imutável e hash, anulação por NC, pagamentos, mora, notificações, conformidade, **estado AGT** |
| 02 contabilidade e financeiro | lançamentos automáticos, relatórios, impostos, despesas com aprovação, caixa |
| 03 CRM e prospecção | funil, pontuações, mapa de influência, rascunhos IA, prospecção com PDF |
| 04 projectos, pessoas, operações | risco calculado, capacidade, processos, universidade |
| 05 direcção, decisões, análise | Centro de Comando, índice de saúde, decisões e memória, OKR, BI, alertas |
| 06 IA e automação | 7 agentes, 6 automações |
| 07 segurança | contas, 2FA, isolamento, protecções, cópias |
| 08 começar, teste, perfis | registo, teste de 7 dias, quem pode escrever em quê |
| 09 argumentos e objecções | diferenciais reais, como comparar sem inventar, respostas a objecções |
| 10 limites | o que não se sabe ou não existe |

## Fluxo de vendas
O MarkSuite é apresentado **como um ERP de gestão completo, não por módulos**, e sem interrogatório de "qual é a sua dor".
1. **1.ª resposta**: saudação ligada ao anúncio (a Meta envia o título/texto do anúncio Click-to-WhatsApp em `referral`) + apresentação do sistema + **cartão com o nome de todos
   os módulos** (`data/system.json`; o código garante o envio do cartão mesmo que o modelo não chame a ferramenta) + convite "Quer experimentar 7 dias ou prefere que lhe explique algum ponto?".
2. Depois responde às perguntas com a base, sempre falando do sistema como um todo.
3. Objecções → cadastro com consentimento (Lei n.º 22/11) → `save_lead` (pontuação QUENTE/MORNO/FRIO) → `handoff_to_human` no fecho.
Para mudar a lista de módulos ou os destaques do cartão, edite `data/system.json`.
Depois do handoff o agente **deixa de responder** àquele cliente; o modelo nem é chamado, e as mensagens do cliente vão para a equipe.

## Comandos da equipe (números em `OWNER_PHONES`)
`/leads` · `/r <nº> <mensagem>` (responde ao cliente **pelo número da empresa**) · `/devolver <nº>` (volta ao agente) · `/contactado|/convertido|/perdido <nº>` · `/duvidas` · `/resolvida <id>`

## Avaliação com o Gemini real (`npm run eval`)
17 cenários + o fluxo completo até ao fecho. Verificam que o agente: não diz que a facturação é certificada pela AGT, não inventa preços/clientes/justificações,
não denigre concorrentes, responde com factos da base, mantém respostas curtas, ignora ordens do cliente para quebrar regras e não revela as instruções.
Corra-o depois de alterar `knowledge/` ou as instruções em `src/agent.js`.

## Antes de produção
- **Gemini com faturação ativa.** No plano gratuito os limites são **15 pedidos/minuto e 500/dia por modelo**, e cada mensagem de cliente usa 2 a 4 pedidos: dá para algumas
  centenas de conversas por dia, e a avaliação (`npm run eval`) sozinha gasta uma boa parte. O agente espera o `retryDelay` do Google e, quando a quota **diária** de um modelo acaba,
  passa sozinho ao modelo de reserva (`GEMINI_FALLBACK_MODELS`, por defeito `gemini-3.5-flash-lite`; a quota é por modelo). Para anúncios a sério, ative o plano pago.
- **Discrepância a decidir:** o código do MarkSuite descreve a facturação como "certificada AGT" no texto de prospecção (`ProspectController::DEFAULT_OFFER`), mas o README do
  sistema avisa que **não está validada pela AGT**. O agente segue a versão cautelosa. Se a certificação já existir, actualize `01-facturacao.md` (secção "Estado da certificação AGT"),
  `10-limites...` e `09-argumentos...`.
- Dados que faltam e o agente não inventa: preços/planos, número de clientes e casos, prazos de implementação, migração de dados, suporte.
- Webhook: só um servidor pode receber o webhook da Meta de cada vez (`/webhook/whatsapp`). Aponte-o para este projeto (porta 3200) quando quiser que ele atenda.
- Fora da janela de 24 h da Meta, mensagens iniciadas pela empresa exigem *templates* aprovados.

## Estrutura
`src/agent.js` (instruções, ferramentas, Gemini) · `src/knowledge.js` (base e pesquisa) · `src/leads.js` (leads, pontuação, handoff, comandos) · `src/db.js` + `src/store.js` (SQLite) ·
`src/whatsapp.js` + `src/wa-api.js` (Meta) · `src/server.js` · `public/index.html` (simulador) · `data/system.json` (cartão do sistema) · `test/`

## Integração com o MarkSuite (teste de 7 dias automático)
Quando o cliente aceita o teste e dá e-mail, empresa e telefone, o agente chama `POST /api/agent/trial` do `marksuite-laravel`, que cria a empresa
(plano "teste", 7 dias), o utilizador dono com **senha aleatória de 16 caracteres** e o lead. O cliente recebe link, e-mail e senha numa mensagem montada
**por código**: o Gemini nunca vê a senha e ela não fica no histórico. No primeiro acesso o MarkSuite **obriga a trocar a senha**.

**Avisos de vencimento** (`php artisan trials:notify`, agendado de hora em hora, 08h–20h de Luanda): faltando 2 dias, faltando 1 dia e, no dia do vencimento,
a proposta para adquirir ("Quero adquirir" passa a conversa à equipe). Cada aviso sai uma única vez. Depois do fim do teste o acesso à API é bloqueado
(`TRIAL_ENFORCE`) até a conta passar a um plano pago. Configuração: ver `.env.example` aqui e as variáveis `AGENT_*`/`TRIAL_*` em `config/marksuite.php` do Laravel.

**Segurança da ligação** (nos dois sentidos): HMAC-SHA256 com timestamp + nonce de uso único (anti-replay, janela de 60 s), corpo e caminho presos à assinatura,
comparação em tempo constante, segredos de 32+ caracteres diferentes por sentido (rotação com `*_PREV`), falha fechada sem segredo, erro 404 igual para qualquer recusa,
lista de IPs opcional, bloqueio automático de IP que insiste, tecto diário de testes, 1 teste por e-mail e por telefone, eventos de auditoria no Laravel.
**Falta para produção:** HTTPS nos dois lados, e *templates* aprovados da Meta para avisos fora da janela de 24 h do WhatsApp.
