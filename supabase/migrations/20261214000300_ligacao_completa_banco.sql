-- Migração 2026-12-14 (3) — ligação completa com o banco.
-- Aplicar DEPOIS das migrações anteriores, no Supabase → SQL Editor.
-- O que passa a ficar salvo de verdade:
--   * montagem/atribuição de treino do painel Personal/Academia
--     (treino montado, padrão pré-montado e gerado pelo perfil);
--   * semana exibida no aplicativo vinda do banco (workouts +
--     workout_exercises), não só gerada na hora;
--   * foto do cartão de compartilhamento no Storage (bucket privado
--     user-photos) + caminho e dados do cartão em share_cards;
--   * histórico detalhado de sessões (sessão + séries + cartão);
--   * preferência de equipamento do perfil (já existia a coluna;
--     aqui fica documentada e indexada pelo uso);
--   * renovação de sessão do aluno cadastrado (refresh token, só hash).
-- Retenção total: nada aqui apaga dados. Treino substituído é arquivado
-- (archived_at), atribuição antiga é desativada (active = false) e o
-- histórico continua inteiro. Idempotente: pode rodar de novo.

-- 1) Métodos (seed que faltava: workouts.method_code aponta para cá)
insert into methods (code, label, description) values
('Full Body', 'Full Body', 'Corpo inteiro em cada sessão.'),
('Full Body + Cardio', 'Full Body + Cardio', 'Corpo inteiro com cardio.'),
('ABC', 'ABC', 'Três treinos que giram na semana.'),
('ABCD', 'ABCD', 'Quatro treinos com mais foco por grupamento.'),
('ABCDE', 'ABCDE', 'Cinco treinos, um grupamento por dia.'),
('Upper / Lower', 'Upper / Lower', 'Superior e inferior alternados.'),
('Push / Pull / Legs', 'Push / Pull / Legs', 'Empurrar, puxar e pernas.'),
('Frequência 2 + Ênfase', 'Frequência 2 + Ênfase',
 'Frequência equilibrada com ênfase de fortalecimento.')
on conflict (code) do update set label = excluded.label,
  description = excluded.description;

-- 2) Treino montado/atribuído e semana do aplicativo vindos do banco
alter table workouts add column if not exists label text;
alter table workouts add column if not exists focus text;
alter table workouts add column if not exists day_index int;
alter table workouts add column if not exists source text
  not null default 'painel'
  check (source in ('sistema', 'painel', 'padrao'));
alter table workouts add column if not exists template_key text;
alter table workouts add column if not exists method_label text;
alter table workouts add column if not exists goals text[]
  not null default '{}';
alter table workouts add column if not exists body_focus text[]
  not null default '{}';
alter table workouts add column if not exists updated_at timestamptz
  not null default now();
alter table workouts add column if not exists archived_at timestamptz;
comment on column workouts.source is
  'sistema = semana gerada pelo perfil e salva; painel = montado pelo profissional; padrao = padrão pré-montado aplicado.';
comment on column workouts.archived_at is
  'Treino substituído é arquivado, nunca apagado (retenção total).';

-- Exercício do treino guarda nome/grupo/equipamento/opções guiadas para
-- a tela abrir completa direto do banco, mesmo se a biblioteca mudar.
alter table workout_exercises alter column exercise_id drop not null;
alter table workout_exercises add column if not exists exercise_name text;
alter table workout_exercises add column if not exists muscle_group text;
alter table workout_exercises add column if not exists equipment text;
alter table workout_exercises add column if not exists movement text;
alter table workout_exercises add column if not exists tip text;
alter table workout_exercises add column if not exists guided_options jsonb
  not null default '[]';

-- Atribuição: organização, quem atribuiu, vigência e ativo/inativo.
alter table workout_assignments add column if not exists organization_id
  uuid references organizations(id);
alter table workout_assignments add column if not exists
  assigned_by_account_id uuid references accounts(id);
alter table workout_assignments add column if not exists active boolean
  not null default true;
alter table workout_assignments add column if not exists starts_on date;
alter table workout_assignments add column if not exists ends_on date;
alter table workout_assignments add column if not exists updated_at
  timestamptz not null default now();
comment on column workout_assignments.active is
  'Atribuição substituída vira active=false; a linha fica no histórico.';

-- 3) Histórico detalhado: foto do que foi exibido + séries completas
alter table workout_sessions add column if not exists exercises_snapshot
  jsonb not null default '[]';
alter table set_logs add column if not exists muscle_group text;
alter table set_logs add column if not exists equipment text;
comment on column workout_sessions.exercises_snapshot is
  'Exercícios exibidos na sessão (nome, séries, reps, descanso, observação), para o histórico abrir igual ao dia.';

-- 4) Cartão de compartilhamento: foto no Storage + dados do cartão
alter table share_cards add column if not exists user_id
  uuid references users(id);
alter table share_cards add column if not exists account_id
  uuid references accounts(id);
alter table share_cards add column if not exists organization_id
  uuid references organizations(id);
alter table share_cards add column if not exists photo_bucket text
  not null default 'user-photos';
alter table share_cards add column if not exists photo_content_type text;
alter table share_cards add column if not exists photo_size_bytes int;
alter table share_cards add column if not exists workout_name text;
alter table share_cards add column if not exists duration_seconds int;
alter table share_cards add column if not exists total_weight_kg
  numeric(10,2);
alter table share_cards add column if not exists card_date date;
comment on column share_cards.photo_path is
  'Caminho da foto no bucket privado user-photos (<dono>/<sessão>/<arquivo>); leitura só por URL assinada gerada pelo backend.';

-- Bucket privado das fotos (garante existência, tipos e tamanho máximo)
insert into storage.buckets (id, name, public, file_size_limit,
  allowed_mime_types)
values ('user-photos', 'user-photos', false, 8388608,
  array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false,
  file_size_limit = 8388608,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- 5) Renovação de sessão do aluno cadastrado (CPF + código):
-- refresh token guardado só como hash, com validade própria.
alter table app_sessions add column if not exists refresh_token_hash text;
alter table app_sessions add column if not exists refresh_expires_at
  timestamptz;
create unique index if not exists app_sessions_refresh_unique
  on app_sessions(refresh_token_hash) where refresh_token_hash is not null;

-- 6) Preferência de equipamento (coluna já existente): documenta o uso.
comment on column users.equipment_preference is
  'Equipamentos preferidos (Barra, Halter, Polia/cabo, Máquina, Peso corporal, Elástico, Kettlebell): salva no perfil, devolvida no login/me e usada na montagem da semana.';

-- 7) Índices das consultas novas
create index if not exists idx_workouts_org_active
  on workouts(organization_id, archived_at, day_index);
create index if not exists idx_workouts_owner_source
  on workouts(owner_user_id, source, template_key, archived_at);
create index if not exists idx_assignments_student_active
  on workout_assignments(student_user_id, active, created_at desc);
create index if not exists idx_assignments_org_active
  on workout_assignments(organization_id, active);
create index if not exists idx_workout_exercises_workout
  on workout_exercises(workout_id, position);
create index if not exists idx_sessions_user_finished
  on workout_sessions(user_id, finished_at desc);
create index if not exists idx_set_logs_session
  on set_logs(session_id, set_number);
create index if not exists idx_share_cards_user
  on share_cards(user_id, created_at desc);
create index if not exists idx_share_cards_session
  on share_cards(session_id, created_at desc);

-- 8) Permissões da chave secreta do backend (idempotente)
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public
  to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public
  grant usage, select on sequences to service_role;

-- 9) Treino em andamento: não se perde se o celular bloquear, o
-- aplicativo recarregar ou trocar de aparelho. Um ativo por pessoa;
-- ao finalizar vira sessão no histórico + presença automática.
create table if not exists workout_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  account_id uuid references accounts(id),
  organization_id uuid references organizations(id),
  workout_id uuid references workouts(id),
  workout_name text not null default 'Treino',
  label text,
  day_index int,
  method_label text,
  exercises_snapshot jsonb not null default '[]',
  current_exercise_index int not null default 0,
  current_exercise_name text,
  set_logs jsonb not null default '[]',
  observations jsonb not null default '{}',
  started_at timestamptz not null default now(),
  paused_at timestamptz,
  accumulated_pause_seconds int not null default 0,
  rest_ends_at timestamptz,
  rest_seconds_remaining int,
  status text not null default 'em_andamento'
    check (status in ('em_andamento','pausado','finalizado','descartado')),
  finished_session_id uuid references workout_sessions(id),
  last_saved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists workout_progress_one_active
  on workout_progress(user_id)
  where status in ('em_andamento', 'pausado');
create index if not exists idx_workout_progress_user_status
  on workout_progress(user_id, status, updated_at desc);
alter table workout_progress enable row level security;
revoke all on workout_progress from anon, authenticated;
grant select, insert, update, delete on workout_progress to service_role;
comment on table workout_progress is
  'Treino em andamento salvo no banco: exercício atual, séries/cargas/reps, observações, início, pausas, descanso e status. Finalizar vira histórico sem duplicar; descartado/finalizado ficam preservados.';
