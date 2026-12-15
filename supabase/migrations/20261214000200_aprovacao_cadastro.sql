-- Migração 2026-12-14 (2) — aprovação de cadastro pelo desenvolvedor.
-- Aplicar DEPOIS das migrações anteriores, no Supabase → SQL Editor.
-- Regra: conta nova de QUALQUER modalidade (Individual, Personal,
-- Academia) nasce "pendente" e só utiliza o aplicativo depois que o
-- desenvolvedor/proprietário aprovar. Negado fica sem uso, com todos os
-- dados preservados, e pode ser reaprovado depois. Nada aqui apaga dados.
-- Contas que já existiam antes desta migração ficam "aprovado" (ninguém
-- que já estava dentro é trancado); o desenvolvedor pode negar qualquer
-- uma delas depois, pela área do desenvolvedor.

alter table accounts add column if not exists registration_status text;
alter table accounts add column if not exists registration_reviewed_at timestamptz;
alter table accounts add column if not exists registration_reviewed_by uuid
  references accounts(id);
alter table accounts add column if not exists registration_review_note text;

-- Quem já existia: aprovado. Quem se cadastrar daqui em diante: pendente.
update accounts set registration_status = 'aprovado'
  where registration_status is null;
alter table accounts alter column registration_status set default 'pendente';
alter table accounts alter column registration_status set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'accounts_registration_status_check'
  ) then
    alter table accounts add constraint accounts_registration_status_check
      check (registration_status in ('pendente','aprovado','negado'));
  end if;
end $$;

create index if not exists idx_accounts_registration_status
  on accounts(registration_status, created_at desc);

comment on column accounts.registration_status is
  'Aprovação do cadastro pelo desenvolvedor: pendente (nasce assim, sem uso), aprovado (usa normalmente), negado (sem uso, dados preservados, pode reaprovado).';

-- O proprietário nunca fica pendente/negado.
update accounts set registration_status = 'aprovado'
  where is_platform_owner = true and registration_status <> 'aprovado';

-- Permissões da chave secreta do backend (idempotente)
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
