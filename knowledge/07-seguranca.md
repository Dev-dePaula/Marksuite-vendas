# Segurança e privacidade

## Acesso e contas
- Palavras-passe com pelo menos 10 caracteres, com letras e números, e lista de palavras demasiado comuns bloqueada; guardadas cifradas (bcrypt).
- Bloqueio da conta após 5 tentativas falhadas (15 minutos, e depois aumenta).
- Autenticação em dois passos (2FA) opcional com aplicação no telemóvel e códigos de recuperação.
- Sessões que expiram ao fim de 12 horas, com máximo de 5 sessões por utilizador; mudar a palavra-passe termina as outras sessões e há opção de terminar as outras sessões.

## Isolamento e perfis
Cada empresa-cliente tem os seus dados isolados das outras. Os perfis (Director-Geral, CFO, Director Comercial, Director de Projectos, Director de Pessoas) controlam quem pode escrever em cada módulo; o Director-Geral convida e gere os utilizadores da equipe.

## Protecção contra ataques
Limite de tentativas de acesso por endereço, bloqueio automático de endereços que fazem muitas falhas ou procuram ficheiros sensíveis, cabeçalhos de segurança no navegador e limites de utilização da API e da IA.

## Dados
Cópia de segurança diária com rotação, registo de eventos de segurança e registo de actividade por empresa (módulo Monitorização: acessos por dia, por utilizador e erros).

## O que não prometer
Não se conhecem certificações de segurança externas (como ISO 27001) nem a localização dos servidores nesta informação; se o cliente perguntar, deve passar a questão à equipe.
