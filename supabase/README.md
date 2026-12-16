# Supabase — migrações e permissões

Ordem de aplicação em banco novo:
1. `migrations/20261211000100_schema_inicial.sql`
2. `migrations/20261211000200_auth_rls_storage.sql`
3. `migrations/20261214000100_estado_atual_e_permissoes.sql` (estado
   atual + GRANTs da chave secreta)
4. `migrations/20261214000200_aprovacao_cadastro.sql` (aprovação de
   cadastro pelo desenvolvedor: conta nova nasce pendente)
5. `migrations/20261214000300_ligacao_completa_banco.sql` (treino do
   painel salvo/atribuído, semana do banco, foto do cartão no Storage,
   histórico detalhado, equipamento, refresh do aluno e treino em
   andamento salvo)
6. `migrations/20261214000400_trials_created_at.sql` (adiciona
   `created_at`/`updated_at` em `trials`; corrige o erro
   `column trials.created_at does not exist` no cadastro)
7. `migrations/20261215000100_notificacoes_desenvolvedor.sql`
   (inscrições Web Push do desenvolvedor p/ aviso de cadastro novo)
8. `migrations/20261215000200_finalizacao_idempotente.sql`
   (`progress_id`/`idempotency_key` + índices únicos em
   `workout_sessions`: repetir a finalização não duplica
   histórico/presença)
9. `seed.sql` (planos/objetivos atuais; a migração 3 já aplica os valores)
10. Vincular o desenvolvedor pelo CPF do proprietário, no computador
   dele: `node scripts/vincular-desenvolvedor-cpf.js` na raiz do pacote
   (pede o CPF sem ecoar, usa o `.env` local; ver README.md passo 5b).
   Alternativa: `desenvolvedor-proprietario.sql` marca pelo e-mail do
   cadastro (conferir o e-mail antes de rodar)

Banco que já existe (projeto do proprietário): aplicar as migrações que
ainda faltam no SQL Editor, na ordem. Se o backend responder `403 permission denied`, rodar
`permissoes-service-role.sql`. Depois: `node scripts/testar-supabase.js`.

Nunca editar migração já aplicada em produção: criar uma nova.
Chave secreta só no backend; cliente usa chave publicável + RLS.
