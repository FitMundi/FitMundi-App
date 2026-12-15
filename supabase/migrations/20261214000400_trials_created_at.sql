-- Migração 2026-12-14 (4) — corrige "column trials.created_at does not exist".
-- Aplicar DEPOIS das migrações anteriores, no Supabase → SQL Editor.
-- Causa: a tabela trials nasceu (migração inicial) só com starts_at,
-- ends_at e converted_at, sem created_at/updated_at, mas o backend
-- ordenava a consulta de acesso por trials.created_at — e o cadastro
-- quebrava ao montar a resposta, mesmo com a conta já criada.
-- Correção dupla: o código passou a ordenar por starts_at (coluna que
-- sempre existiu) E esta migração adiciona created_at/updated_at, para
-- o banco ficar completo e compatível. Idempotente: pode rodar de novo,
-- nada é apagado e nenhum dado existente é perdido.

alter table public.trials add column if not exists created_at timestamptz;
alter table public.trials add column if not exists updated_at timestamptz;

-- Linhas antigas: created_at/updated_at herdam o início do teste.
update public.trials
  set created_at = coalesce(starts_at, now())
  where created_at is null;
update public.trials
  set updated_at = coalesce(created_at, starts_at, now())
  where updated_at is null;

alter table public.trials alter column created_at set default now();
alter table public.trials alter column created_at set not null;
alter table public.trials alter column updated_at set default now();
alter table public.trials alter column updated_at set not null;

create index if not exists idx_trials_account_created
  on public.trials(account_id, created_at desc);
create index if not exists idx_trials_org_created
  on public.trials(organization_id, created_at desc);

comment on column public.trials.created_at is
  'Quando o teste grátis de 7 dias foi criado (migração 20261214000400; linhas antigas herdaram starts_at).';
comment on column public.trials.updated_at is
  'Última atualização do teste grátis (migração 20261214000400).';

-- Permissões da chave secreta do backend (idempotente)
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public
  to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Faz a API do Supabase enxergar as colunas novas na hora.
notify pgrst, 'reload schema';
