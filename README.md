# FitMundi — pacote de código para o desenvolvedor

Pacote inicial para transformar o MVP funcional e o plano técnico do **FitMundi** (sem hífen) em plataforma de produção: aplicativo do aluno, painel web para Personal/Academia, backend/API e banco de dados.

> **Natureza deste pacote:** código-base comentado + especificação. Ele **não** é a plataforma publicada. Pagamento real, lojas, hospedagem de produção, domínio, certificado, contas Apple/Google, gateway e e-mail dependem de contas e acessos do proprietário. Nenhum segredo real está incluído.

> **Banco de dados (decisão do proprietário, 2026-12-11): PostgreSQL no
> Supabase**, plano Pro como referência de produção — banco, autenticação,
> armazenamento de arquivos/fotos/vídeos, backups e regras de segurança por
> linha (RLS) para isolamento entre organizações. Projeto criado na conta
> do proprietário; guia completo em `docs/supabase.md` e migrações em
> `supabase/migrations/`.

## O produto

Ecossistema fitness com e-book de entrada, order bumps e assinatura do app/painel. O e-book atrai para o **teste grátis de 7 dias**; não entrega treinos prontos. O app gera/adapta o treino pelos objetivos (até 3), sexo, dias por semana (2x–6x), nível e duração da sessão (1h, 1h30 ou 2h).

### Modalidades

| Modalidade | Quem paga | Vê quais preços | Edita treino |
|---|---|---|---|
| Individual (CPF) | o próprio usuário | só Individual | sim |
| Personal (CNPJ) | o personal | só Personal | define o dos alunos |
| Academia/empresa (CNPJ) | a academia | só Academia | define o dos alunos |
| Aluno cadastrado por Personal/Academia | não paga plano individual; coberto pela assinatura da organização | **nenhum** | **não — somente leitura** |

No cadastro CNPJ é obrigatório perguntar o tipo de conta: **Personal** ou **Academia**. Profissionais da academia marcam presença do dia, qual treino foi feito e podem atribuir treinos padrão pré-montados do sistema.

## Estrutura

```text
fitmundi/
├── README.md                  ← este arquivo
├── docs/                      regras, API, arquitetura, publicação, testes
├── backend/                   API base (Node, sem dependências p/ rodar o esqueleto)
│   └── src/config/            planos/preços e objetivos (fonte única)
│   └── src/domain/rules.js    regras puras testáveis
├── painel-web/                casca web do painel (HTML/CSS/JS base)
├── app-aluno/                 base do app (config de tema + telas previstas)
├── supabase/                  migrações + seed (PostgreSQL no Supabase)
├── banco-de-dados/            espelho legível do schema + seed de planos
├── testes/                    testes das regras (node --test)
├── .env.example               variáveis SEM valores reais
└── docker-compose.example.yml PostgreSQL local opcional (dev sem Supabase)
```

## Como rodar localmente (esqueleto)

Requer Node 20+.

```bash
cd backend
node src/server.js          # sobe em http://localhost:3000
curl http://localhost:3000/health
curl http://localhost:3000/api/v1/plans?modality=individual
cd .. && node --test "testes/*.test.js"
```

Painel: abra `painel-web/index.html` no navegador (casca visual de referência). Banco: local com a Supabase CLI (`supabase start` + `supabase db reset`, ver `supabase/README.md`) ou PostgreSQL local aplicando `banco-de-dados/schema.sql` e `seed-planos.sql` (sem Auth/RLS/Storage). Produção/homologação: projeto Supabase na conta do proprietário, migrações via `supabase db push`.

## O que já está pronto como referência

- MVP funcional aprovado (app + painel com dados salvos) como referência de fluxo e telas — **não** como código de produção.
- Regras, preços, paleta e textos de suporte fechados (ver `docs/`).
- Neste pacote: esquema SQL, configuração de planos/objetivos, regras puras com testes, esqueleto de API e cascas visuais.

## O que o desenvolvedor precisa implementar p/ produção

1. Criar/vincular o projeto Supabase do proprietário (Auth com confirmação de e-mail e SMTP próprio, migrações, RLS testado, buckets privados, backup/restauração testados — `docs/supabase.md`).
2. Persistência completa ligando API ↔ Supabase, mantendo o backend como autoridade de CPF/teste/preços/assinatura e o isolamento por organização em **todas** as consultas.
3. Proteção do CPF (hash p/ unicidade + criptografia em repouso; nunca exibir inteiro).
4. Gateway de pagamento e plataforma de venda por webhook assinado (sem armazenar cartão/CVV), assinaturas, upgrade/downgrade e inadimplência.
5. App nas lojas (builds assinados com contas do proprietário), painel completo, vídeos de exercícios nos buckets, e-mail transacional e monitoramento.
6. Termos no perfil do app (Política de Privacidade LGPD, Termos de Uso, Cancelamento/Reembolso CDC) com aceite versionado.
7. Modo desenvolvedor do proprietário (liberar 15/30/60 dias) e retenção total: sem renovação o acesso suspende, mas nenhum dado é apagado.

Detalhes: `docs/supabase.md`, `docs/regras-negocio.md`, `docs/api.md`, `docs/publicacao-checklist.md`, `docs/pendencias-proprietario.md`.
