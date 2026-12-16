-- Migração 2026-12-15 (1) — aviso ao desenvolvedor a cada cadastro novo.
-- Aplicar DEPOIS das migrações anteriores, no Supabase → SQL Editor.
-- Guarda as inscrições Web Push dos aparelhos da conta desenvolvedor
-- (celular/computador onde ele ativou "Receber avisos de cadastro").
-- Só o backend (chave secreta) lê/escreve: RLS ligado, sem policy
-- pública. Inscrição desativada/expirada é marcada (revoked_at),
-- nunca apagada. Idempotente: pode rodar de novo sem problema.

create table if not exists public.developer_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  failure_count integer not null default 0,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_dev_push_account_active
  on public.developer_push_subscriptions(account_id)
  where revoked_at is null;

comment on table public.developer_push_subscriptions is
  'Inscrições Web Push (VAPID) dos aparelhos do desenvolvedor p/ aviso de cadastro novo pendente. Só backend com chave secreta; desativada = revoked_at preenchido, sem apagar.';
comment on column public.developer_push_subscriptions.endpoint is
  'URL do serviço de push do navegador (única por aparelho/navegador).';
comment on column public.developer_push_subscriptions.p256dh is
  'Chave pública do aparelho p/ criptografar o aviso (RFC 8291). Não é segredo do proprietário.';
comment on column public.developer_push_subscriptions.auth is
  'Segredo de autenticação da inscrição gerado pelo navegador do aparelho.';

-- RLS ligado e nenhuma policy: anon/authenticated não acessam nada;
-- o backend usa a chave secreta (service_role), que ignora o RLS.
alter table public.developer_push_subscriptions
  enable row level security;

-- Permissões da chave secreta do backend (idempotente)
grant usage on schema public to service_role;
grant select, insert, update, delete
  on public.developer_push_subscriptions to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Faz a API do Supabase enxergar a tabela nova na hora.
notify pgrst, 'reload schema';
