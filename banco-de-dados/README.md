# Banco de dados — espelho legível

Fonte de verdade para aplicar: `supabase/migrations/` (schema inicial,
Auth/RLS/Storage e estado atual de 2026-12-14 com CREF, foco do corpo,
perfil total do aluno, presença automática, compartilhamento completo,
sessões do aluno cadastrado, planos atuais e permissões service_role).
`schema.sql` é o espelho legível do schema inicial e `seed-planos.sql`
espelha `supabase/seed.sql`. Retenção total: nenhum dado é apagado por
falta de renovação ou fim de teste/liberação.
