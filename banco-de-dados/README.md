# Banco de dados — FitMundi

**PostgreSQL no Supabase** (decisão do proprietário, 2026-12-11; plano Pro
como referência de produção): banco, Auth, Storage, backups e RLS. Guia
completo em `../docs/supabase.md`.

- **Fonte de verdade p/ aplicar:** `../supabase/migrations/` +
  `../supabase/seed.sql` (via Supabase CLI, homologação primeiro).
- Esta pasta é o **espelho legível** (`schema.sql` + `seed-planos.sql`).
  Mudança de schema entra como migração nova e é refletida aqui; migração
  já aplicada nunca é editada.
- Desenvolvimento local: `supabase start` + `supabase db reset` (com
  Auth/RLS/Storage) ou PostgreSQL puro:

```bash
createdb fitmundi
psql fitmundi -f schema.sql
psql fitmundi -f seed-planos.sql
```

Pontos obrigatórios:

- **CPF protegido e único**: `cpf_registry.cpf_hash` (HMAC com pepper fora do banco) garante 1 conta por CPF; valor real só criptografado; exibição mascarada; tabela sem acesso de cliente (RLS).
- **Isolamento por organização**: RLS em todas as tabelas + filtro `organization_id` na API; testar acesso cruzado entre organizações.
- **Sem cartão/CVV**: `payments` guarda só ids/status do gateway.
- **Retenção**: nenhum dado apagado por falta de renovação/fim de teste ou de liberação do desenvolvedor (15/30/60 dias); acesso suspende e volta intacto.
- **Backups**: diários no Pro (retenção de 7 dias — confirmar vigente), cópia externa dos buckets e teste de restauração em homologação.
- Auditoria em ações sensíveis (cadastro de aluno, presença, assinatura, aceite de termos, liberação do desenvolvedor).
