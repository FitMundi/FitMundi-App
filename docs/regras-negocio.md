# Regras de negócio — estado atual (2026-12-14)

## Modalidades e acesso
| Modalidade | Documento | Vê preços | Edita treino |
|---|---|---|---|
| Individual | CPF | só Individual | treino pronto + opções guiadas |
| Personal | CNPJ ou CPF+CREF aprovado | só Personal | define o dos alunos (troca livre) |
| Academia/empresa | CNPJ | só Academia | define o dos alunos (troca livre) |
| Aluno cadastrado | CPF + código | nenhum | não — somente leitura + opções guiadas |

Cadastro CNPJ pergunta o tipo: Personal ou Academia. Aluno registrado sob
Personal/Academia não paga plano individual. Profissionais da academia
marcam presença/treino do dia e atribuem treinos padrão ou montados.
Dados de cada organização isolados: nenhuma academia/personal enxerga
alunos, presenças, avaliações ou feedbacks de outra.

## Personal por CPF e CREF
Sem CNPJ, o personal informa CREF + estado e entra em verificação:
nenhum aluno liberado e nenhum plano Personal cobrado até o proprietário
conferir nome completo, número e situação ativa na consulta oficial
CONFEF/CREF (manual, sem API pública oficial) e aprovar na área do
desenvolvedor. Aprovado: painel + teste de 7 dias (até 10 alunos).
Recusado: continua usuário comum, pode corrigir e reenviar, sem apagar
dados.

## CPF único e teste
Um CPF = uma conta (hash HMAC + criptografia; só máscara exibida).
Individual: teste grátis de 7 dias após comprar o e-book, um por CPF, sem
cobrança automática. Personal/Academia: teste de 7 dias do painel, até
10 alunos, sem cobrança automática ao fim. Upgrade a qualquer momento
pagando a diferença proporcional; downgrade só na renovação anual, sem
reembolso da diferença no meio do período.

## Preços (de/por, padrão 9,99 — fonte: backend/src/config/plans.js)
- Individual: mensal de R$69,99 por R$39,99; anual 12x de R$39,99 por R$29,99.
- Personal mensal: 10 alunos de R$129,99 por R$99,99; 15 de R$169,99 por
  R$129,99; 20 de R$199,99 por R$149,99. Anual 12x: R$79,99 / R$109,99 /
  R$129,99.
- Academia mensal: 50 de R$299,99 por R$229,99; 100 de R$379,99 por
  R$289,99; 200 de R$459,99 por R$349,99; 300 de R$579,99 por R$439,99;
  500 de R$719,99 por R$549,99. Só a faixa de 500 multiplica em blocos:
  1.000 alunos por R$989,98/mês e 1.500 por R$1.484,97/mês (10% off no
  total). Anual 12x: R$189,99 / R$239,99 / R$289,99 / R$369,99 / R$459,99;
  blocos 1.000/1.500: 12x R$819,99 / R$1.229,99. Acima disso ou ilimitado:
  suporte no WhatsApp.
- Avulsos vitalícios: e-book de R$39,99 por R$27,99; Guia de Alimentação
  e Suplementação de R$19,99 por R$11,99. PDFs de e-book/bumps sem preço
  impresso (venda pela plataforma).
- Suporte incluído no WhatsApp (17) 99600-1750, sem dia/horário
  anunciado: entra na fila e é respondido o quanto antes; mensagens
  ilimitadas para dúvidas, uso do sistema, falhas e dicas.

## Painel, relatórios e presença
Dashboard, alunos com busca, montador de treinos, presença, avaliações,
relatórios, equipe (papel, especialidade, CREF, WhatsApp, permissões),
assinatura e perfil. “Gerar relatórios”: todos os alunos ou um aluno pelo
nome, período, dias previstos pela frequência do plano, dias frequentou,
dias não foi, presença automática/manual, frequência %, treinos, peso
levantado, evolução e CSV — controle também para pagamento.
Presença automática: iniciar e finalizar o treino no app marca o dia.
Ver perfil mostra informações totais do aluno (ver docs/api.md).

## Desenvolvedor e retenção total
**Aprovação de cadastro (todas as modalidades):** conta nova nasce
pendente; o login reconhece a pessoa, mas não libera uso nem começa o
teste. Só o desenvolvedor/proprietário aprova ou nega, independente de
quem for. Aprovado utiliza o aplicativo normalmente e o teste grátis da
modalidade começa na aprovação (Personal por CPF continua precisando
também do CREF aprovado para o painel). Negado fica sem uso, com todos
os dados preservados, e pode ser reaprovado depois. Aluno cadastrado de
uma organização pendente/negada também fica sem uso. O login do
proprietário é vinculado pelo CPF dele com o script local
`scripts/vincular-desenvolvedor-cpf.js` (CPF digitado no computador do
proprietário, sem ecoar/logar; localiza a conta pelo `cpf_hash` com o
`CPF_HASH_PEPPER` do `.env` local e marca desenvolvedor + aprovado).
Alternativa: `supabase/desenvolvedor-proprietario.sql` pelo e-mail do
cadastro. Senha só do proprietário, fora do código.
Só o proprietário vê usuários cadastrados, adiciona 15/30/60 dias de
teste sem cobrança (estendendo do fim vigente), revoga, vê histórico e
confere CREF. **Nenhum dado é apagado** por não renovação, fim de teste
ou fim/revogação de liberação, em nenhuma modalidade: acesso suspende ou
limita, dados ficam salvos e voltam intactos ao renovar ou liberar de
novo. Termos no perfil: Privacidade (LGPD), Uso e Cancelamento/
Reembolso (CDC), com aceite versionado. Nunca armazenar cartão/CVV.
