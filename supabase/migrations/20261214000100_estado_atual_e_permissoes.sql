-- Migração 2026-12-14 — estado atual do FitMundi + permissões service_role.
-- Aplicar DEPOIS das migrações de 2026-12-11 (schema + Auth/RLS/Storage).
-- Idempotente onde possível (add column if not exists / on conflict).
-- Retenção total: nada aqui apaga dados de usuário.

-- 1) Permissões da chave secreta (corrige 403 permission denied)
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public
  grant usage, select on sequences to service_role;

-- 2) Conta: Personal por CPF + CREF em verificação/aprovação do desenvolvedor
alter table accounts add column if not exists business_name text;
alter table accounts add column if not exists phone text;
alter table accounts add column if not exists cref text;
alter table accounts add column if not exists cref_state text;
alter table accounts add column if not exists cref_status text
  check (cref_status in ('pendente','aprovado','recusado'));
alter table accounts add column if not exists cref_reviewed_at timestamptz;
alter table accounts add column if not exists cref_reviewed_by uuid references accounts(id);
alter table accounts add column if not exists cref_review_note text;

-- Organização pode ser Personal por CPF (sem CNPJ, após aprovação do CREF)
alter table organizations alter column cnpj_hash drop not null;
alter table organizations alter column cnpj_encrypted drop not null;
alter table organizations add column if not exists document_type text
  not null default 'cnpj' check (document_type in ('cnpj','cpf'));
alter table organizations add column if not exists cnpj_last2 text;

-- 3) Perfil total do aluno + foco do corpo + altura/peso
alter table users add column if not exists email text;
alter table users add column if not exists whatsapp text;
alter table users add column if not exists body_focus text[] not null default '{}';
alter table users add column if not exists equipment_preference text[] not null default '{}';
alter table users add column if not exists training_history text
  check (training_history in ('primeira_vez','ja_treinava'));
alter table users add column if not exists training_time text;
alter table users add column if not exists plan_type text
  check (plan_type in ('mensal','trimestral','anual'));
alter table users add column if not exists plan_frequency text
  check (plan_frequency in ('2x','3x','5x','5x_sabado','5x_sabado_domingo'));
alter table users add column if not exists other_activity boolean;
alter table users add column if not exists other_activity_text text;
alter table users add column if not exists body_problem boolean;
alter table users add column if not exists body_problem_text text;
alter table users add column if not exists objective_note text;
alter table users add column if not exists active boolean not null default true;
-- Aluno cadastrado: CPF protegido + código de acesso (hash)
alter table users add column if not exists cpf_hash text;
alter table users add column if not exists cpf_encrypted bytea;
alter table users add column if not exists cpf_last2 text;
alter table users add column if not exists access_code_hash text;
create unique index if not exists users_cpf_hash_unique
  on users(cpf_hash) where cpf_hash is not null;
comment on column users.height_cm is
  'Perfil: só altura e peso (opcionais). Medidas antigas ficam no histórico, sem exibição/edição no perfil.';
comment on column users.body_focus is
  'Foco do corpo: até 2 regiões ou equilibrado; mesmas opções p/ masculino e feminino.';

-- Sessões do aluno cadastrado (CPF + código); token guardado só como hash
create table if not exists app_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  user_id uuid not null references users(id),
  organization_id uuid references organizations(id),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
alter table app_sessions enable row level security;
revoke all on app_sessions from anon, authenticated;
grant select, insert, update, delete on app_sessions to service_role;

-- 4) Objetivos: principal / secundário / fortalecimento + textos
alter table goals add column if not exists group_kind text
  check (group_kind in ('principal','secundario','fortalecimento'));
alter table goals add column if not exists description text;
alter table goals add column if not exists provides text;
alter table goals add column if not exists for_whom text;
alter table goals add column if not exists in_workout text;
alter table user_goals add column if not exists role text
  check (role in ('principal','secundario','fortalecimento'));

insert into goals (code, label, is_strengthening, group_kind) values
('emagrecimento','Emagrecimento',false,'principal'),
('forca','Ganhar força',false,'principal'),
('hipertrofia','Aumentar massa magra (hipertrofia)',false,'principal'),
('definicao','Definição',false,'principal'),
('ganho-massa','Ganho de massa',false,'principal'),
('recomposicao','Recomposição corporal',false,'principal'),
('resistencia','Resistência muscular',false,'principal'),
('condicionamento','Condicionamento físico',false,'principal'),
('saude','Saúde e qualidade de vida',false,'principal'),
('performance','Performance esportiva',false,'principal'),
('sair-sedentarismo','Sair do sedentarismo',false,'principal'),
('manutencao','Manutenção do físico',false,'principal'),
('mobilidade','Mobilidade',false,'secundario'),
('postura','Postura',false,'secundario'),
('equilibrio','Equilíbrio e coordenação',false,'secundario'),
('flexibilidade','Flexibilidade',false,'secundario'),
('fortalecer-ombro','Fortalecimento de ombro',true,'fortalecimento'),
('fortalecer-joelho','Fortalecimento de joelho',true,'fortalecimento'),
('fortalecer-costas','Fortalecimento de costas',true,'fortalecimento'),
('fortalecer-quadril','Fortalecimento de quadril',true,'fortalecimento'),
('fortalecer-tornozelo','Fortalecimento de tornozelo',true,'fortalecimento'),
('fortalecer-core','Fortalecimento de core/lombar',true,'fortalecimento'),
('fortalecer-punho-cotovelo','Fortalecimento de punho/cotovelo',true,'fortalecimento')
on conflict (code) do update set label = excluded.label,
  is_strengthening = excluded.is_strengthening, group_kind = excluded.group_kind;

-- 5) Biblioteca por equipamento/variação + opções guiadas
alter table exercises add column if not exists movement text;
alter table exercises add column if not exists tip text;
create unique index if not exists exercises_name_unique on exercises(name);
alter table workout_exercises add column if not exists original_exercise_name text;
alter table workout_exercises add column if not exists emphasis_goal text;
alter table workout_exercises add column if not exists secondary_goal text;
alter table workout_exercises add column if not exists body_focus text;
comment on table exercises is
  'Biblioteca (157 exercícios) por grupo/equipamento/variação. Individual: só mesmo movimento em outro equipamento; painel: troca livre.';

-- 6) Sessão, presença automática e compartilhamento completo
alter table workout_sessions add column if not exists account_id uuid references accounts(id);
alter table workout_sessions add column if not exists total_weight_kg numeric(10,2);
alter table set_logs add column if not exists exercise_name text;
alter table attendance alter column organization_id drop not null;
alter table attendance add column if not exists account_id uuid references accounts(id);
alter table attendance add column if not exists session_id uuid references workout_sessions(id);
alter table attendance add column if not exists workout_name text;
alter table attendance add column if not exists source text not null default 'manual_professional'
  check (source in ('automatic_app','manual_professional'));
create unique index if not exists attendance_automatic_unique
  on attendance(student_user_id, attended_on) where source = 'automatic_app';
comment on column attendance.source is
  'automatic_app = aluno iniciou e finalizou o treino no aplicativo.';

alter table share_cards add column if not exists model text;
alter table share_cards add column if not exists layout int check (layout between 1 and 5);
alter table share_cards add column if not exists position text
  check (position in ('inf-esq','inf-dir','sup-esq','sup-dir','centro','lateral'));
alter table share_cards add column if not exists font text
  check (font in ('padrao','esportiva','classica','moderna','manuscrita','mono'));
alter table share_cards add column if not exists custom_text text;
alter table share_cards add column if not exists photo_transform jsonb not null default '{}';

-- 7) Planos atuais (de/por 9,99; anual = parcela com mensal como "de";
--    blocos Academia 1.000/1.500 explícitos)
insert into plans (code, modality, billing, student_limit, price_from_cents, price_cents) values
('individual_mensal','individual','monthly',1,6999,3999),
('individual_anual','individual','annual_12x',1,3999,2999),
('personal_10_mensal','personal','monthly',10,12999,9999),
('personal_15_mensal','personal','monthly',15,16999,12999),
('personal_20_mensal','personal','monthly',20,19999,14999),
('personal_10_anual','personal','annual_12x',10,9999,7999),
('personal_15_anual','personal','annual_12x',15,12999,10999),
('personal_20_anual','personal','annual_12x',20,14999,12999),
('academia_50_mensal','academia','monthly',50,29999,22999),
('academia_100_mensal','academia','monthly',100,37999,28999),
('academia_200_mensal','academia','monthly',200,45999,34999),
('academia_300_mensal','academia','monthly',300,57999,43999),
('academia_500_mensal','academia','monthly',500,71999,54999),
('academia_1000_mensal','academia','monthly',1000,129999,98998),
('academia_1500_mensal','academia','monthly',1500,189999,148497),
('academia_50_anual','academia','annual_12x',50,22999,18999),
('academia_100_anual','academia','annual_12x',100,28999,23999),
('academia_200_anual','academia','annual_12x',200,34999,28999),
('academia_300_anual','academia','annual_12x',300,43999,36999),
('academia_500_anual','academia','annual_12x',500,54999,45999),
('academia_1000_anual','academia','annual_12x',1000,98999,81999),
('academia_1500_anual','academia','annual_12x',1500,148999,122999)
on conflict (code) do update set modality = excluded.modality,
  billing = excluded.billing, student_limit = excluded.student_limit,
  price_from_cents = excluded.price_from_cents, price_cents = excluded.price_cents;

create index if not exists idx_attendance_student_date
  on attendance(student_user_id, attended_on desc);
create index if not exists idx_accounts_cref_status
  on accounts(cref_status) where cref_status is not null;
