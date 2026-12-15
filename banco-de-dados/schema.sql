-- FitMundi — esquema inicial PostgreSQL no Supabase (decisão do proprietário,
-- 2026-12-11; plano Pro como referência de produção). Ver docs/supabase.md.
-- Este arquivo é o espelho legível; a fonte de verdade p/ aplicar é
-- supabase/migrations/ (mesmo conteúdo + Auth/RLS/Storage na 2ª migração).
-- Regras no banco: CPF único (hash), limites e isolamento por organização
-- (organization_id + RLS). CPF: NUNCA texto puro. cpf_hash = HMAC p/
-- unicidade/busca; cpf_encrypted = criptografado na aplicação; só máscara.
-- RETENÇÃO: nenhum dado é apagado por falta de renovação/fim de teste ou de
-- liberação — acesso suspende, dados ficam e voltam intactos ao renovar.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE account_kind AS ENUM ('individual','personal','academia','enrolled_student');
CREATE TYPE org_kind     AS ENUM ('personal','academia');
CREATE TYPE billing_kind AS ENUM ('monthly','annual_12x','one_time');
CREATE TYPE intensity_kind AS ENUM
  ('muito_leve','leve','moderada','forte','muito_forte','maxima');

CREATE TABLE accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Vínculo com o Supabase Auth (auth.users.id); FK criada na migração
  -- 20261211000200 (schema "auth" só existe no Supabase). A senha fica no
  -- Auth — nunca guardar senha/hash de senha nesta tabela.
  auth_user_id UUID UNIQUE,
  kind account_kind NOT NULL,
  email TEXT NOT NULL UNIQUE,
  -- Só o proprietário (modo desenvolvedor). Definido manualmente pelo dono
  -- no painel/SQL do Supabase; NUNCA aceito de cadastro/API pública.
  is_platform_owner BOOLEAN NOT NULL DEFAULT FALSE,
  -- Aprovação pelo desenvolvedor: conta nova nasce pendente (sem uso),
  -- aprovado usa normalmente, negado sem uso e dados preservados.
  registration_status TEXT NOT NULL DEFAULT 'pendente'
    CHECK (registration_status IN ('pendente','aprovado','negado')),
  registration_reviewed_at TIMESTAMPTZ,
  registration_reviewed_by UUID REFERENCES accounts(id),
  registration_review_note TEXT,
  status TEXT NOT NULL DEFAULT 'active', -- active|suspended (sem apagar dados)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Registro protegido do CPF: 1 CPF = 1 conta (unicidade real).
CREATE TABLE cpf_registry (
  cpf_hash TEXT PRIMARY KEY,
  account_id UUID NOT NULL UNIQUE REFERENCES accounts(id),
  cpf_encrypted BYTEA NOT NULL,
  cpf_last2 TEXT NOT NULL,               -- apenas p/ máscara de exibição
  ebook_purchase_ref TEXT,               -- vínculo do teste de 7 dias
  trial_used_at TIMESTAMPTZ,             -- teste Individual: um por CPF
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE organizations (             -- Personal ou Academia (CNPJ)
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_account_id UUID NOT NULL REFERENCES accounts(id),
  kind org_kind NOT NULL,                -- perguntar no cadastro CNPJ
  legal_name TEXT NOT NULL,
  cnpj_hash TEXT NOT NULL UNIQUE,
  cnpj_encrypted BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID REFERENCES accounts(id),       -- nulo p/ aluno sem login próprio
  organization_id UUID REFERENCES organizations(id),
  full_name TEXT NOT NULL,
  sex TEXT CHECK (sex IN ('female','male')),
  birth_date DATE,
  phone TEXT,
  training_days_per_week INT CHECK (training_days_per_week BETWEEN 2 AND 6),
  experience_level TEXT CHECK (experience_level IN
    ('iniciante','intermediario','avancado')),
  session_minutes INT CHECK (session_minutes IN (60,90,120)),
  -- Medidas OPCIONAIS (perfil individual): sempre que informadas, alimentam
  -- as dicas automáticas/"Seu norte FitMundi". Nunca obrigatórias.
  height_cm NUMERIC(5,1) CHECK (height_cm BETWEEN 80 AND 250),
  current_weight_kg NUMERIC(6,2) CHECK (current_weight_kg BETWEEN 20 AND 400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Histórico de medidas (opcional), p/ evolução e norte automático.
CREATE TABLE body_measurements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  organization_id UUID REFERENCES organizations(id),
  weight_kg NUMERIC(6,2), height_cm NUMERIC(5,1),
  measurements JSONB NOT NULL DEFAULT '{}', -- cintura, braço etc. (opcional)
  measured_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_body_measurements_user
  ON body_measurements(user_id, measured_at DESC);

-- Profissionais da academia/personal (papel, especialidade, CREF, permissões)
CREATE TABLE professionals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  user_id UUID NOT NULL REFERENCES users(id),
  role TEXT NOT NULL, specialty TEXT, cref TEXT, whatsapp TEXT,
  permissions JSONB NOT NULL DEFAULT '{}',
  UNIQUE (organization_id, user_id)
);

-- Aluno vinculado a uma organização (coberto pela assinatura dela)
CREATE TABLE enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  student_user_id UUID NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'active',
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, student_user_id)
);
CREATE INDEX idx_enrollments_org ON enrollments(organization_id);

CREATE TABLE goals (
  code TEXT PRIMARY KEY, label TEXT NOT NULL,
  is_strengthening BOOLEAN NOT NULL DEFAULT FALSE
);
-- Até 3 objetivos por usuário; position 1 = principal (define o método).
-- Incompatibilidades validadas na API (backend/src/domain/rules.js).
CREATE TABLE user_goals (
  user_id UUID NOT NULL REFERENCES users(id),
  goal_code TEXT NOT NULL REFERENCES goals(code),
  position INT NOT NULL CHECK (position BETWEEN 1 AND 3),
  PRIMARY KEY (user_id, position), UNIQUE (user_id, goal_code)
);

CREATE TABLE methods (
  code TEXT PRIMARY KEY, label TEXT NOT NULL, description TEXT
);
CREATE TABLE exercises (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL, muscle_group TEXT, equipment TEXT,
  -- Caminhos no Supabase Storage (buckets privados; acesso por URL assinada
  -- gerada pelo backend): exercise-videos/ e exercise-posters/.
  video_path TEXT, poster_path TEXT,
  instructions TEXT
);

CREATE TABLE workouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES organizations(id), -- nulo = individual/sistema
  owner_user_id UUID REFERENCES users(id),
  method_code TEXT REFERENCES methods(code),
  name TEXT NOT NULL,                    -- ex.: Treino A
  is_system_template BOOLEAN NOT NULL DEFAULT FALSE, -- padrão pré-montado
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE workout_exercises (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workout_id UUID NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  exercise_id UUID NOT NULL REFERENCES exercises(id),
  position INT NOT NULL,
  sets INT, reps TEXT, rest_seconds INT,
  observation TEXT,                      -- observação por exercício (todas modalidades)
  UNIQUE (workout_id, position)
);
-- Atribuição de treino (padrão ou montado) a um aluno
CREATE TABLE workout_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workout_id UUID NOT NULL REFERENCES workouts(id),
  student_user_id UUID NOT NULL REFERENCES users(id),
  assigned_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE workout_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  organization_id UUID REFERENCES organizations(id),
  workout_id UUID REFERENCES workouts(id),
  workout_name TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  duration_seconds INT,
  intensity intensity_kind,              -- OBRIGATÓRIA ao finalizar (CHECK abaixo)
  comment TEXT,                          -- opcional; visível no painel
  CHECK (finished_at IS NULL OR intensity IS NOT NULL)
);
CREATE TABLE set_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE,
  exercise_id UUID REFERENCES exercises(id),
  set_number INT NOT NULL, reps INT, load_kg NUMERIC(8,2),
  observation TEXT
);
-- Peso total levantado = SUM(load_kg * reps) por sessão.

CREATE TABLE attendance (                -- presença marcada pelo profissional
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  student_user_id UUID NOT NULL REFERENCES users(id),
  professional_id UUID REFERENCES professionals(id),
  workout_id UUID REFERENCES workouts(id), -- qual treino foi feito
  attended_on DATE NOT NULL,
  UNIQUE (organization_id, student_user_id, attended_on)
);

CREATE TABLE assessments (               -- avaliações/evolução (registros reais)
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  organization_id UUID REFERENCES organizations(id),
  weight_kg NUMERIC(6,2), measurements JSONB NOT NULL DEFAULT '{}',
  assessed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE plans (
  code TEXT PRIMARY KEY,
  modality TEXT NOT NULL CHECK (modality IN ('individual','personal','academia')),
  billing billing_kind NOT NULL,
  student_limit INT,
  price_from_cents INT,                  -- "de" riscado (nulo se não definido)
  price_cents INT NOT NULL               -- "por" cobrado (anual = parcela)
);

CREATE TABLE subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID REFERENCES accounts(id),
  organization_id UUID REFERENCES organizations(id),
  plan_code TEXT NOT NULL REFERENCES plans(code),
  status TEXT NOT NULL DEFAULT 'active', -- active|past_due|canceled|expired
  current_period_start TIMESTAMPTZ, current_period_end TIMESTAMPTZ,
  renewal_date DATE,                     -- downgrade só nesta data
  gateway_customer_id TEXT, gateway_subscription_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (account_id IS NOT NULL OR organization_id IS NOT NULL)
);

CREATE TABLE trials (                    -- teste grátis de 7 dias, sem auto-cobrança
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID REFERENCES accounts(id),
  organization_id UUID REFERENCES organizations(id),
  cpf_hash TEXT REFERENCES cpf_registry(cpf_hash), -- Individual: 1 por CPF
  student_limit INT,                     -- 10 no painel Personal/Academia
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '7 days',
  converted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_trial_per_cpf ON trials(cpf_hash) WHERE cpf_hash IS NOT NULL;

-- Pagamentos via gateway. NUNCA armazenar cartão/CVV — só ids do gateway.
CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID REFERENCES subscriptions(id),
  account_id UUID REFERENCES accounts(id),
  amount_cents INT NOT NULL, method TEXT, -- card|pix|boleto (via gateway)
  status TEXT NOT NULL, gateway_payment_id TEXT UNIQUE,
  paid_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE webhook_events (            -- idempotência dos webhooks
  gateway_event_id TEXT PRIMARY KEY,     -- id do evento no provedor
  provider TEXT NOT NULL,                -- gateway OU plataforma de venda
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL, processed_at TIMESTAMPTZ
);

-- Modo desenvolvedor: o proprietário libera acesso sem cobrança por
-- 15/30/60 dias p/ pessoa já cadastrada (qualquer modalidade). Ao fim ou
-- revogar, acesso suspende e NENHUM dado é apagado. Só backend (service
-- role) escreve; cliente nunca acessa esta tabela (RLS sem políticas).
CREATE TABLE developer_access_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID REFERENCES accounts(id),
  organization_id UUID REFERENCES organizations(id),
  granted_by_account_id UUID NOT NULL REFERENCES accounts(id),
  days INT NOT NULL CHECK (days IN (15,30,60)),
  reason TEXT,                           -- opcional
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (account_id IS NOT NULL OR organization_id IS NOT NULL),
  CHECK (ends_at > starts_at)
);
CREATE INDEX idx_dev_grants_account ON developer_access_grants(account_id, ends_at DESC);
CREATE INDEX idx_dev_grants_org ON developer_access_grants(organization_id, ends_at DESC);

CREATE TABLE terms_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_type TEXT NOT NULL,                -- privacidade|uso|cancelamento
  version TEXT NOT NULL, body TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (doc_type, version)
);
CREATE TABLE consents (                  -- aceite versionado (LGPD/CDC)
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id),
  terms_version_id UUID NOT NULL REFERENCES terms_versions(id),
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(), ip INET,
  UNIQUE (account_id, terms_version_id)
);

CREATE TABLE share_cards (               -- sem exercícios/intensidade/objetivo
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES workout_sessions(id),
  template TEXT NOT NULL,                -- 1 dos 8 modelos
  photo_path TEXT,                       -- bucket privado user-photos/
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_account_id UUID, organization_id UUID,
  action TEXT NOT NULL, entity TEXT, entity_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_users_org ON users(organization_id);
CREATE INDEX idx_sessions_user ON workout_sessions(user_id, started_at DESC);
CREATE INDEX idx_attendance_org_date ON attendance(organization_id, attended_on);
