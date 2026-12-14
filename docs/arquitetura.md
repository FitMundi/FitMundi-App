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

- **Backend/API**: Node puro sem dependências, ligado ao Supabase via REST (`lib/supabase-rest.js` + `services/fitmundi-service.js`). `config/` é a fonte de preços/objetivos/catálogo e `domain/` guarda regras, treino guiado/semana e relatórios testáveis. Valida o token do Supabase Auth e a modalidade/organização no banco; só o backend usa a chave secreta.
- **Painel web**: aplicação web responsiva (computador e celular) — casca em `painel-web/`. Chave publicável apenas; preços sempre filtrados pela API.
- **App do aluno**: base em `app-aluno/`; tecnologia (nativo ou multiplataforma) a definir pelo desenvolvedor, com builds assinados nas contas do proprietário. Vídeos/fotos por URL assinada gerada pelo backend.
- **Site**: página de vendas em `usefitmundi.com.br`; compra do e-book/bumps acontece na plataforma de venda, que avisa o backend por webhook p/ liberar o teste de 7 dias do CPF.
- **Banco**: PostgreSQL no Supabase (`supabase/migrations/`, espelho em `banco-de-dados/`), RLS p/ isolamento por organização, buckets privados e backups diários do plano Pro.

Telas de referência (MVP aprovado): app com Início (calendário + 150 frases), Treino em tela cheia com barra compacta embaixo e opções guiadas do mesmo movimento, Relatórios, Assinatura e Perfil (objetivos principal/secundário/ênfase, foco do corpo, só altura/peso, termos); compartilhamento em 9 filtros com texto livre/fontes/posições/layouts; painel com dashboard, alunos/perfil total, montador com troca livre, presença manual e automática, avaliações, Gerar relatórios, equipe, assinatura e área do desenvolvedor (usuários, 15/30/60 dias, fila de CREF).
