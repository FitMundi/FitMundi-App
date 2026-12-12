# Arquitetura — FitMundi

Banco/Auth/Storage: **PostgreSQL no Supabase** (decisão do proprietário,
2026-12-11; plano Pro como referência de produção). Guia: `docs/supabase.md`.

```text
App do aluno (iOS/Android) ─┐
Painel web (Personal/Acad.) ┼─► Backend/API ── chave secreta ─► Supabase
Site usefitmundi.com.br ────┘   (autoridade das regras)          ├─ Auth
Plataforma de venda ── webhook ─► Backend                         ├─ PostgreSQL + RLS
Gateway de pagamento ─ webhook ─► Backend                         └─ Storage (buckets)
App/painel/site ── chave publicável + login (RLS vale) ─────────► Supabase
```

- **Backend/API**: Node (esqueleto neste pacote). O desenvolvedor pode adotar framework/ORM, mantendo `config/` como fonte de preços/objetivos, `config/supabase.js` p/ variáveis/buckets e `domain/rules.js` como regras testáveis. Valida o token do Supabase Auth e a modalidade/organização no banco; só o backend usa a chave secreta.
- **Painel web**: aplicação web responsiva (computador e celular) — casca em `painel-web/`. Chave publicável apenas; preços sempre filtrados pela API.
- **App do aluno**: base em `app-aluno/`; tecnologia (nativo ou multiplataforma) a definir pelo desenvolvedor, com builds assinados nas contas do proprietário. Vídeos/fotos por URL assinada gerada pelo backend.
- **Site**: página de vendas em `usefitmundi.com.br`; compra do e-book/bumps acontece na plataforma de venda, que avisa o backend por webhook p/ liberar o teste de 7 dias do CPF.
- **Banco**: PostgreSQL no Supabase (`supabase/migrations/`, espelho em `banco-de-dados/`), RLS p/ isolamento por organização, buckets privados e backups diários do plano Pro.

Telas de referência (MVP aprovado): app com 5 abas (Início, Treino, Biblioteca, Evolução, Perfil c/ Termos), execução completa com cronômetros e séries, compartilhamento em 8 modelos, medidas opcionais com norte automático e botão de fechar (X/Fechar) em toda tela que abre; painel com dashboard, alunos, montador de treinos, avaliações, equipe/presença, relatórios, assinatura (Mensal/Anual 12x), configurações e área do desenvolvedor do proprietário.
