-- FitMundi — permissões da chave secreta (service_role) nas tabelas.
-- QUANDO RODAR: se o teste do backend responder
--   Status 403 / permission denied for table plans
-- isso acontece quando o projeto Supabase foi criado com a exposição
-- automática de tabelas desligada. A chave secreta ignora o RLS, mas
-- ainda precisa de GRANT nas tabelas.
-- COMO: Supabase > SQL Editor > New query > colar tudo > Run.
-- Depois rode de novo: node scripts/testar-supabase.js
-- Seguro rodar mais de uma vez. Não concede nada a anon/authenticated.

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public
  grant usage, select on sequences to service_role;
