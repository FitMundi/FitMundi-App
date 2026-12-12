# Supabase — FitMundi

PostgreSQL no Supabase (decisão do proprietário, 2026-12-11; plano Pro como
referência de produção): banco, Auth, Storage, backups e RLS. Guia completo
em `../docs/supabase.md`.

```text
supabase/
├── config.toml     configuração local da CLI (sem segredos)
├── migrations/     fonte de verdade do schema (aplicar em ordem)
│   ├── 20261211000100_schema_inicial.sql
│   └── 20261211000200_auth_rls_storage.sql
└── seed.sql        planos/objetivos (idempotente; preços oficiais)
```

Aplicar (homologação primeiro; conferir flags da CLI instalada):

```bash
supabase login
supabase link --project-ref <SUPABASE_PROJECT_REF>
supabase db push --dry-run
supabase db push
psql "$DIRECT_URL" -f supabase/seed.sql
```

Local: `supabase start` + `supabase db reset`. Migração já aplicada nunca é
editada; mudança nova entra como migração nova (`supabase migration new`).
Nenhum segredo real neste pacote — variáveis em `../.env.example`.
