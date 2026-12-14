# Supabase — migrações e permissões

Ordem de aplicação em banco novo:
1. `migrations/20261211000100_schema_inicial.sql`
2. `migrations/20261211000200_auth_rls_storage.sql`
3. `migrations/20261214000100_estado_atual_e_permissoes.sql` (estado
   atual + GRANTs da chave secreta)
4. `seed.sql` (planos/objetivos atuais; a migração 3 já aplica os valores)

Banco que já existe (projeto do proprietário): aplicar só a migração 3
no SQL Editor. Se o backend responder `403 permission denied`, rodar
`permissoes-service-role.sql`. Depois: `node scripts/testar-supabase.js`.

Nunca editar migração já aplicada em produção: criar uma nova.
Chave secreta só no backend; cliente usa chave publicável + RLS.
