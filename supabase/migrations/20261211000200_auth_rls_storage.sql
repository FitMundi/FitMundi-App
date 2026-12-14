-- Migração 2/2 — Supabase Auth + RLS (isolamento) + Storage (buckets).
-- Princípio: negar por padrão. O backend (chave secreta/service role, que
-- ignora RLS) é a autoridade p/ CPF, teste, preços, pagamentos e liberações
-- do desenvolvedor; estas políticas protegem também o acesso direto via
-- Data API com a chave publicável/anon. Ver docs/supabase.md.

-- Vínculo conta FitMundi <-> usuário do Supabase Auth. ON DELETE RESTRICT:
-- apagar login não apaga dados do produto (regra de retenção do dono).
ALTER TABLE public.accounts
  ADD CONSTRAINT accounts_auth_user_fk
  FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE RESTRICT;

-- Funções auxiliares (schema privado, SECURITY DEFINER c/ search_path fixo).
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.current_account_id()
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT id FROM public.accounts
      WHERE auth_user_id = (SELECT auth.uid()) $$;

CREATE OR REPLACE FUNCTION private.is_org_member(org UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT org IS NOT NULL AND (
  EXISTS (SELECT 1 FROM public.organizations o
          WHERE o.id = org AND o.owner_account_id = private.current_account_id())
  OR EXISTS (SELECT 1 FROM public.professionals p
             JOIN public.users u ON u.id = p.user_id
             WHERE p.organization_id = org
               AND u.account_id = private.current_account_id())
  OR EXISTS (SELECT 1 FROM public.users u
             WHERE u.organization_id = org
               AND u.account_id = private.current_account_id())) $$;

-- Equipe = dono da organização ou profissional (aluno NÃO é equipe).
CREATE OR REPLACE FUNCTION private.is_org_staff(org UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT org IS NOT NULL AND (
  EXISTS (SELECT 1 FROM public.organizations o
          WHERE o.id = org AND o.owner_account_id = private.current_account_id())
  OR EXISTS (SELECT 1 FROM public.professionals p
             JOIN public.users u ON u.id = p.user_id
             WHERE p.organization_id = org
               AND u.account_id = private.current_account_id())) $$;

CREATE OR REPLACE FUNCTION private.owns_user(uid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.users u
                     WHERE u.id = uid
                       AND u.account_id = private.current_account_id()) $$;

CREATE OR REPLACE FUNCTION private.can_access_user(uid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT private.owns_user(uid) OR EXISTS (
  SELECT 1 FROM public.users u WHERE u.id = uid
    AND private.is_org_staff(u.organization_id)) $$;

CREATE OR REPLACE FUNCTION private.can_access_workout(wid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.workouts w WHERE w.id = wid AND (
  w.is_system_template OR private.owns_user(w.owner_user_id)
  OR private.is_org_member(w.organization_id))) $$;

-- Editar treino: individual (dono) ou equipe. Aluno cadastrado: nunca.
CREATE OR REPLACE FUNCTION private.can_edit_workout(wid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.workouts w WHERE w.id = wid AND (
  private.owns_user(w.owner_user_id)
  OR private.is_org_staff(w.organization_id))) $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA private TO authenticated;

-- RLS ligado em TODAS as tabelas do schema public; anon sem acesso algum.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts','cpf_registry','organizations','users','professionals',
    'enrollments','goals','user_goals','methods','exercises','workouts',
    'workout_exercises','workout_assignments','workout_sessions','set_logs',
    'attendance','assessments','body_measurements','plans','subscriptions',
    'trials','payments','webhook_events','developer_access_grants',
    'terms_versions','consents','share_cards','audit_logs']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
  END LOOP;
END $$;
-- Sem política e sem GRANT = cliente não lê nem escreve (só backend):
-- cpf_registry, plans (preço é por modalidade, filtrado na API), payments,
-- webhook_events, developer_access_grants e audit_logs.

-- Conta e organização: leitura da própria; escrita sensível só no backend.
GRANT SELECT ON public.accounts, public.organizations TO authenticated;
CREATE POLICY accounts_select_own ON public.accounts FOR SELECT
  TO authenticated USING (id = private.current_account_id());
CREATE POLICY organizations_select_member ON public.organizations FOR SELECT
  TO authenticated USING (private.is_org_member(id));

-- Usuários/alunos: próprios ou da organização da equipe. Sem DELETE
-- (retenção: não renovar nunca apaga dados). UPDATE só em colunas seguras:
-- cliente nunca troca account_id/organization_id de uma linha existente.
GRANT SELECT, INSERT ON public.users TO authenticated;
GRANT UPDATE (full_name, sex, birth_date, phone, training_days_per_week,
  experience_level, session_minutes, height_cm, current_weight_kg)
  ON public.users TO authenticated;
CREATE POLICY users_select ON public.users FOR SELECT TO authenticated
  USING (private.can_access_user(id));
CREATE POLICY users_insert ON public.users FOR INSERT TO authenticated
  WITH CHECK ((account_id = private.current_account_id()
               AND organization_id IS NULL)
              OR private.is_org_staff(organization_id));
CREATE POLICY users_update ON public.users FOR UPDATE TO authenticated
  USING (private.can_access_user(id))
  WITH CHECK (private.can_access_user(id));

GRANT SELECT, INSERT ON public.professionals, public.enrollments
  TO authenticated;
GRANT UPDATE (role, specialty, cref, whatsapp, permissions)
  ON public.professionals TO authenticated;
GRANT UPDATE (status) ON public.enrollments TO authenticated;
CREATE POLICY professionals_select ON public.professionals FOR SELECT
  TO authenticated USING (private.is_org_member(organization_id));
CREATE POLICY professionals_write ON public.professionals FOR INSERT
  TO authenticated WITH CHECK (private.is_org_staff(organization_id));
CREATE POLICY professionals_update ON public.professionals FOR UPDATE
  TO authenticated USING (private.is_org_staff(organization_id))
  WITH CHECK (private.is_org_staff(organization_id));
CREATE POLICY enrollments_select ON public.enrollments FOR SELECT
  TO authenticated USING (private.is_org_member(organization_id)
                          OR private.owns_user(student_user_id));
CREATE POLICY enrollments_write ON public.enrollments FOR INSERT
  TO authenticated WITH CHECK (private.is_org_staff(organization_id));
CREATE POLICY enrollments_update ON public.enrollments FOR UPDATE
  TO authenticated USING (private.is_org_staff(organization_id))
  WITH CHECK (private.is_org_staff(organization_id));

-- Catálogo de leitura (sem preços): objetivos, métodos, exercícios, termos.
GRANT SELECT ON public.goals, public.methods, public.exercises,
  public.terms_versions TO authenticated;
CREATE POLICY goals_select ON public.goals FOR SELECT TO authenticated
  USING (TRUE);
CREATE POLICY methods_select ON public.methods FOR SELECT TO authenticated
  USING (TRUE);
CREATE POLICY exercises_select ON public.exercises FOR SELECT
  TO authenticated USING (TRUE);
CREATE POLICY terms_select ON public.terms_versions FOR SELECT
  TO authenticated USING (TRUE);

GRANT SELECT, INSERT ON public.user_goals, public.workouts,
  public.workout_exercises, public.workout_assignments,
  public.workout_sessions, public.set_logs, public.attendance,
  public.assessments, public.body_measurements, public.share_cards
  TO authenticated;
-- UPDATE restrito a colunas seguras (nunca dono/organização/vínculos).
GRANT UPDATE (goal_code, position) ON public.user_goals TO authenticated;
GRANT UPDATE (name, method_code) ON public.workouts TO authenticated;
GRANT UPDATE (exercise_id, position, sets, reps, rest_seconds, observation)
  ON public.workout_exercises TO authenticated;
GRANT UPDATE (workout_id) ON public.workout_assignments TO authenticated;
GRANT UPDATE (finished_at, duration_seconds, intensity, comment)
  ON public.workout_sessions TO authenticated;
GRANT UPDATE (set_number, reps, load_kg, observation)
  ON public.set_logs TO authenticated;
GRANT UPDATE (professional_id, workout_id, attended_on)
  ON public.attendance TO authenticated;
GRANT UPDATE (weight_kg, measurements, assessed_at)
  ON public.assessments TO authenticated;
GRANT UPDATE (weight_kg, height_cm, measurements, measured_at)
  ON public.body_measurements TO authenticated;
GRANT UPDATE (template, photo_path) ON public.share_cards TO authenticated;

CREATE POLICY user_goals_all_own ON public.user_goals FOR SELECT
  TO authenticated USING (private.can_access_user(user_id));
CREATE POLICY user_goals_insert ON public.user_goals FOR INSERT
  TO authenticated WITH CHECK (private.owns_user(user_id)
                               OR private.can_access_user(user_id));
CREATE POLICY user_goals_update ON public.user_goals FOR UPDATE
  TO authenticated USING (private.can_access_user(user_id))
  WITH CHECK (private.can_access_user(user_id));

CREATE POLICY workouts_select ON public.workouts FOR SELECT TO authenticated
  USING (is_system_template OR private.owns_user(owner_user_id)
         OR private.is_org_member(organization_id));
CREATE POLICY workouts_insert ON public.workouts FOR INSERT TO authenticated
  WITH CHECK (NOT is_system_template
              AND (private.owns_user(owner_user_id)
                   OR private.is_org_staff(organization_id)));
CREATE POLICY workouts_update ON public.workouts FOR UPDATE TO authenticated
  USING (private.can_edit_workout(id))
  WITH CHECK (private.owns_user(owner_user_id)
              OR private.is_org_staff(organization_id));

CREATE POLICY workout_exercises_select ON public.workout_exercises
  FOR SELECT TO authenticated USING (private.can_access_workout(workout_id));
CREATE POLICY workout_exercises_insert ON public.workout_exercises
  FOR INSERT TO authenticated WITH CHECK (private.can_edit_workout(workout_id));
CREATE POLICY workout_exercises_update ON public.workout_exercises
  FOR UPDATE TO authenticated USING (private.can_edit_workout(workout_id))
  WITH CHECK (private.can_edit_workout(workout_id));

CREATE POLICY assignments_select ON public.workout_assignments FOR SELECT
  TO authenticated USING (private.can_access_user(student_user_id));
CREATE POLICY assignments_insert ON public.workout_assignments FOR INSERT
  TO authenticated WITH CHECK (private.can_access_user(student_user_id)
                               AND NOT private.owns_user(student_user_id));
CREATE POLICY assignments_update ON public.workout_assignments FOR UPDATE
  TO authenticated USING (private.can_access_user(student_user_id)
                          AND NOT private.owns_user(student_user_id))
  WITH CHECK (private.can_access_user(student_user_id));

CREATE POLICY sessions_select ON public.workout_sessions FOR SELECT
  TO authenticated USING (private.can_access_user(user_id));
CREATE POLICY sessions_insert ON public.workout_sessions FOR INSERT
  TO authenticated WITH CHECK (private.owns_user(user_id));
CREATE POLICY sessions_update ON public.workout_sessions FOR UPDATE
  TO authenticated USING (private.owns_user(user_id))
  WITH CHECK (private.owns_user(user_id));

CREATE POLICY set_logs_select ON public.set_logs FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.workout_sessions s
                 WHERE s.id = session_id
                   AND private.can_access_user(s.user_id)));
CREATE POLICY set_logs_insert ON public.set_logs FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.workout_sessions s
                      WHERE s.id = session_id
                        AND private.owns_user(s.user_id)));
CREATE POLICY set_logs_update ON public.set_logs FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.workout_sessions s
                 WHERE s.id = session_id AND private.owns_user(s.user_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.workout_sessions s
                      WHERE s.id = session_id
                        AND private.owns_user(s.user_id)));

CREATE POLICY attendance_select ON public.attendance FOR SELECT
  TO authenticated USING (private.is_org_member(organization_id)
                          OR private.owns_user(student_user_id));
CREATE POLICY attendance_insert ON public.attendance FOR INSERT
  TO authenticated WITH CHECK (private.is_org_staff(organization_id));
CREATE POLICY attendance_update ON public.attendance FOR UPDATE
  TO authenticated USING (private.is_org_staff(organization_id))
  WITH CHECK (private.is_org_staff(organization_id));

CREATE POLICY assessments_select ON public.assessments FOR SELECT
  TO authenticated USING (private.can_access_user(user_id));
CREATE POLICY assessments_insert ON public.assessments FOR INSERT
  TO authenticated WITH CHECK (private.can_access_user(user_id));
CREATE POLICY assessments_update ON public.assessments FOR UPDATE
  TO authenticated USING (private.can_access_user(user_id))
  WITH CHECK (private.can_access_user(user_id));

CREATE POLICY body_measurements_select ON public.body_measurements
  FOR SELECT TO authenticated USING (private.can_access_user(user_id));
CREATE POLICY body_measurements_insert ON public.body_measurements
  FOR INSERT TO authenticated WITH CHECK (private.can_access_user(user_id));
CREATE POLICY body_measurements_update ON public.body_measurements
  FOR UPDATE TO authenticated USING (private.can_access_user(user_id))
  WITH CHECK (private.can_access_user(user_id));

CREATE POLICY share_cards_select ON public.share_cards FOR SELECT
  TO authenticated USING (EXISTS (
    SELECT 1 FROM public.workout_sessions s WHERE s.id = session_id
      AND private.can_access_user(s.user_id)));
CREATE POLICY share_cards_insert ON public.share_cards FOR INSERT
  TO authenticated WITH CHECK (EXISTS (
    SELECT 1 FROM public.workout_sessions s WHERE s.id = session_id
      AND private.owns_user(s.user_id)));
CREATE POLICY share_cards_update ON public.share_cards FOR UPDATE
  TO authenticated USING (EXISTS (
    SELECT 1 FROM public.workout_sessions s WHERE s.id = session_id
      AND private.owns_user(s.user_id)))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.workout_sessions s WHERE s.id = session_id
      AND private.owns_user(s.user_id)));

-- Assinatura/teste/consentimento: cliente só lê o próprio; quem escreve é
-- o backend (gateway/plataforma via webhook, aceite validado na API).
GRANT SELECT ON public.subscriptions, public.trials TO authenticated;
CREATE POLICY subscriptions_select ON public.subscriptions FOR SELECT
  TO authenticated USING (account_id = private.current_account_id()
                          OR private.is_org_member(organization_id));
CREATE POLICY trials_select ON public.trials FOR SELECT TO authenticated
  USING (account_id = private.current_account_id()
         OR private.is_org_member(organization_id));
GRANT SELECT, INSERT ON public.consents TO authenticated;
CREATE POLICY consents_select ON public.consents FOR SELECT TO authenticated
  USING (account_id = private.current_account_id());
CREATE POLICY consents_insert ON public.consents FOR INSERT TO authenticated
  WITH CHECK (account_id = private.current_account_id());

-- Storage: buckets PRIVADOS. Vídeos/capas de exercício só são entregues por
-- URL assinada de curta duração gerada pelo backend após conferir acesso
-- (assinatura/teste/liberação ativa) — por isso NÃO há política de leitura
-- direta p/ authenticated nesses buckets; upload é só via backend/admin.
INSERT INTO storage.buckets (id, name, public, allowed_mime_types) VALUES
  ('exercise-videos',  'exercise-videos',  FALSE,
   ARRAY['video/mp4','video/webm','video/quicktime']),
  ('exercise-posters', 'exercise-posters', FALSE,
   ARRAY['image/jpeg','image/png','image/webp']),
  ('user-photos',      'user-photos',      FALSE,
   ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;

-- Fotos do usuário: pasta = auth.uid() (ex.: user-photos/<auth_uid>/foto.jpg).
-- Só o dono lê/envia/altera/apaga a própria foto; profissional acessa, se
-- autorizado, por URL assinada gerada pelo backend.
CREATE POLICY user_photos_select ON storage.objects FOR SELECT
  TO authenticated USING (bucket_id = 'user-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT);
CREATE POLICY user_photos_insert ON storage.objects FOR INSERT
  TO authenticated WITH CHECK (bucket_id = 'user-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT);
CREATE POLICY user_photos_update ON storage.objects FOR UPDATE
  TO authenticated USING (bucket_id = 'user-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT)
  WITH CHECK (bucket_id = 'user-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT);
CREATE POLICY user_photos_delete ON storage.objects FOR DELETE
  TO authenticated USING (bucket_id = 'user-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT);
