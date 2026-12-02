# Facturação (módulo "Faturação")

## Tipos de documento
O sistema emite 10 tipos de documento:
- Fiscais: Factura (FT), Factura-recibo (FR), Factura de adiantamento (FA), Nota de débito (ND), Autofacturação (AF), Factura global (FG) e Nota de crédito (NC).
- Não fiscais: Pró-forma (PF), Guia de transporte (GT) e Nota de encomenda (EN).
A Factura-recibo nasce já paga (pronto pagamento). A Guia de transporte exige data de carga e as moradas de carga e entrega. A Nota de encomenda exige data de entrega.

## Como se calcula um documento
- Desconto por linha e desconto global em percentagem.
- IVA por linha (14% por defeito, configurável nas taxas da empresa).
- Regimes de IVA por empresa: Geral, Simplificado e Exclusão. Nos regimes Simplificado e Exclusão o documento não liquida IVA.
- Retenção na fonte em percentagem.
- IVA cativo: o cliente pode ter uma percentagem de IVA cativo (por exemplo, entidades públicas), que o sistema desconta ao valor a receber.
- Valores com 2 casas decimais e valor total por extenso em kwanzas.
- Prazos de pagamento: Pronto pagamento, 15, 30, 45, 60 e 90 dias. Por defeito 45 dias (a pró-forma é pronto pagamento).
- O documento mostra o total, o IVA por taxa e o que o cliente tem a receber/pagar.

## Do rascunho à emissão
Primeiro cria-se um rascunho (pode ser editado, guardado e apagado). Ao emitir, o documento recebe o número definitivo, numerado em sequência por tipo e por série/ano (por exemplo FT 2026/0001), e deixa de poder ser alterado. Nos documentos fiscais o sistema gera ainda um hash SHA-256 encadeado (cada documento liga-se ao anterior do mesmo tipo e empresa), e pode aplicar assinatura digital RSA se a empresa configurar uma chave.

## Corrigir ou anular
Um documento emitido é imutável. Para corrigir, anula-se: o sistema emite automaticamente uma Nota de crédito e estorna o lançamento contabilístico. Não se anula uma Nota de crédito, uma Factura-recibo já paga nem um documento que já tenha pagamentos.
Existe uma demonstração de "tentativa de adulteração": se alguém alterar o valor de um documento emitido, o hash deixa de coincidir e o sistema detecta.

## Pagamentos e recibos
Regista-se o pagamento total ou parcial de uma factura, com o método: transferência, dinheiro, multicaixa ou cheque. O valor não pode ser maior do que o que está em aberto. Cada pagamento gera um recibo (RC), faz o lançamento contabilístico (banco ou caixa) e actualiza o estado da factura. O estado é calculado: A vencer, Parcial, Vencida ou Paga.

## Encargos por atraso (multa e juros de mora)
A empresa pode configurar uma multa em percentagem, juros de mora mensais em percentagem e dias de carência. O sistema calcula o valor dos encargos para as facturas vencidas, proporcional aos dias de atraso, e pode cobrá-los ao registar o pagamento. A mensagem de cobrança ao cliente pode mencionar esse valor.

## Notificações ao cliente por WhatsApp e e-mail
O sistema avisa o cliente em cinco momentos: documento emitido, a vencer, vencido, pagamento parcial e paga. Funciona por WhatsApp (ligação à API oficial do WhatsApp da Meta, com modelos de mensagem) e por e-mail. A cobrança automática corre em horário comercial (08h às 19h, hora de Luanda); para documentos vencidos envia no máximo 4 avisos, com pelo menos 7 dias entre eles; para a vencer envia um aviso quando faltam poucos dias (configurável). Cada cliente pode ter os canais ligados ou desligados. Há histórico das notificações por documento e um botão de teste de envio. Sem WhatsApp/e-mail configurados, as notificações ficam registadas como simuladas.
O cliente recebe uma ligação segura para ver e imprimir o documento, que inclui um código QR.

## Clientes, artigos e lista de documentos
- Clientes: nome, NIF, e-mail, WhatsApp, morada, IVA cativo e canais de notificação.
- Catálogo de artigos e serviços: referência, descrição, preço e taxa de IVA; ao emitir, o artigo preenche a linha.
- Lista de documentos com pesquisa por número ou cliente, filtros por estado e por datas, arquivar/desarquivar, apagar rascunhos em massa e contador de impressões.
- Converter uma Pró-forma ou Nota de encomenda emitida numa factura, mantendo a ligação ao documento de origem.

## Conformidade e calendário fiscal
O painel de conformidade verifica: identificação do emitente (nome e NIF da empresa), NIF do cliente nos documentos emitidos, numeração sequencial sem buracos nem datas a recuar e integridade do hash encadeado. Há apuramento do IVA por mês e um calendário com os prazos: Declaração periódica do IVA (Modelo 7, até ao último dia útil do mês), ficheiro de inventário (15 de Fevereiro), SAF-T de contabilidade (10 de Abril) e facturação electrónica obrigatória (1 de Janeiro de 2027).

## Estado da certificação AGT
A facturação do MarkSuite ainda NÃO está validada pela AGT. O sistema segue os princípios exigidos (numeração sequencial, hash encadeado, imutabilidade, notas de crédito e painel de conformidade), mas a certificação formal não foi concluída. Não se deve afirmar o contrário. O calendário fiscal lista o SAF-T como prazo, mas o sistema não gera ficheiro SAF-T nesta versão.
