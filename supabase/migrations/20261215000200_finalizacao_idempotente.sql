-- FitMundi — finalização de treino idempotente (2026-12-15).
-- Repetir a mesma finalização (site renovou a sessão após 401
-- session_expired e repetiu, resposta se perdeu, toque duplo) NÃO pode
-- duplicar histórico nem presença. A sessão finalizada guarda de qual
-- treino em andamento veio (progress_id) e a chave que o site gerou p/
-- aquela finalização (idempotency_key); os índices únicos barram a
-- segunda gravação mesmo em corrida, e o backend devolve a sessão já
-- existente com alreadyFinished: true. Nada é apagado.
-- Idempotente: pode rodar de novo sem problema. Rodar ANTES do git push
-- (o backend novo grava essas colunas ao finalizar; sem a migração ele
-- cai p/ a gravação antiga, mas sem a trava única no banco).

alter table workout_sessions
  add column if not exists progress_id uuid references workout_progress(id);
alter table workout_sessions
  add column if not exists idempotency_key text;

create unique index if not exists workout_sessions_progress_unique
  on workout_sessions(progress_id) where progress_id is not null;
create unique index if not exists workout_sessions_idempotency_unique
  on workout_sessions(user_id, idempotency_key)
  where idempotency_key is not null;

comment on column workout_sessions.progress_id is
  'Treino em andamento que gerou esta sessão finalizada (idempotência: finalizar de novo devolve a mesma sessão, sem duplicar).';
comment on column workout_sessions.idempotency_key is
  'Chave gerada pelo site p/ uma finalização (UUID); repetir com a mesma chave devolve a sessão já gravada, sem duplicar histórico/presença.';

grant select, insert, update, delete on workout_sessions to service_role;
