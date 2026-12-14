# Pendências e limites — ler antes de orçar/desenvolver

## Decisão fechada: banco de dados
**PostgreSQL no Supabase** (escolha do proprietário em 2026-12-11), plano
Pro como referência de produção: banco, Auth, Storage, backups e RLS.
Falta executar na conta do proprietário: criar organização/projetos
(homologação e produção), MFA, assinatura Pro, região, senha do banco em
cofre e convite do desenvolvedor com menor papel necessário.
Ver `docs/supabase.md`.

## Decisões ainda abertas (não presumir)
1. **Personal acima de 20 alunos**: hipótese registrada é migrar p/ tabela Academia, **sem confirmação**. Não implementar como regra definitiva.
2. **Gateway de pagamento**: Asaas recomendado p/ começar; Mercado Pago, Pagar.me, Iugu, Vindi e Stripe também apresentados. Nenhuma escolha feita.
3. **Plataforma de venda** do e-book/bumps (tipo Hotmart/Kiwify) e link de checkout: nenhuma escolha feita.
4. **E-mail de suporte**: ainda não criado.
5. **Domínio** `usefitmundi.com.br`: escolhido, ainda a registrar pelo proprietário. INPI e Instagram a verificar/garantir.
6. Hospedagem do site/painel/backend (o banco fica no Supabase) e contas Apple/Google: do proprietário.

## O que este pacote é / não é
- É: código-base comentado, migrações Supabase (schema + Auth/RLS/Storage), seed, configuração de preços/objetivos, regras puras com testes, especificação de API e checklists — ponto de partida organizado.
- Não é: plataforma publicada, app nas lojas, pagamento funcionando, projeto Supabase criado ou hospedagem contratada. Isso exige desenvolvimento adicional + contas/acessos do proprietário (Supabase, domínio, certificado, gateway/plataforma com webhooks testados, e-mail, builds assinados e revisão das lojas).

## Referências do projeto
- MVP funcional aprovado (app do aluno + painel) como referência de fluxo/telas, incluindo objetivos principal/secundário/ênfase, foco do corpo, opções guiadas, perfil só altura/peso com norte automático, calendário/frases/relatórios, presença automática, compartilhamento completo, Personal por CPF com CREF, modo desenvolvedor (usuários + 15/30/60 dias) e retenção total de dados.
- Plano técnico de 13 páginas (arquitetura, fases, testes e critérios de aceite).
- E-book e order bumps separados (Desafio 21 Dias; Mobilidade, Postura e Recuperação; Receitas e Suplementação) sem preços impressos, entregues por e-mail. O pacote combinado antigo de order bumps/termos ficou fora do projeto.
