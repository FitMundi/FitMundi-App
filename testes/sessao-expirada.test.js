// Sessão expirada + finalização idempotente (erro real 2026-12-15:
// finalizar treino respondeu "invalid JWT: token is expired" na tela).
// Contrato: 401 code session_expired p/ o site renovar pelo refresh e
// repetir a mesma finalização sem duplicar sessão/séries/presença.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createFitMundiService } =
  require("../backend/src/services/fitmundi-service");
const docs = require("../backend/src/lib/documents");

const env = { CPF_HASH_PEPPER: "pepper-de-teste-longo-123456",
  CPF_ENCRYPTION_KEY: "b".repeat(64) };
const jwtWithExp = (exp) => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256" })}.${b64({ sub: "auth-1", exp })}.assinatura`;
};
const expiredJwtError = () => Object.assign(new Error(
  "invalid JWT: unable to parse or verify signature, token has invalid " +
  "claims: token is expired"), { status: 401 });

function fakeDb(overrides = {}) {
  const tables = {}, calls = { authGetUser: 0 };
  let seq = 0;
  const table = (name) => (tables[name] ||= []);
  const matches = (row, params) =>
    Object.entries(params || {}).every(([key, value]) => {
      if (["select", "order", "limit"].includes(key)) return true;
      const v = String(value);
      if (key === "or") return v.replace(/^\(|\)$/g, "").split(",")
        .some((part) => {
          const [field, op, ...rest] = part.split(".");
          return op === "eq" && String(row[field]) === rest.join(".");
        });
      if (v.startsWith("eq.")) return String(row[key]) === v.slice(3);
      if (v.startsWith("gte.")) return String(row[key]) >= v.slice(4);
      if (v.startsWith("in.("))
        return v.slice(4, -1).split(",").includes(String(row[key]));
      return true;
    });
  const db = {
    tables, calls,
    async select(name, params = {}) {
      let rows = table(name).filter((r) => matches(r, params));
      if (params.limit) rows = rows.slice(0, Number(params.limit));
      return rows;
    },
    async selectOne(name, params = {}) {
      return (await this.select(name, params))[0] || null;
    },
    async insert(name, row) {
      // Índices únicos da migração 20261215000200 + presença automática.
      if (name === "workout_sessions" && table(name).some((r) =>
        (row.progress_id && r.progress_id === row.progress_id) ||
        (row.idempotency_key && r.user_id === row.user_id &&
          r.idempotency_key === row.idempotency_key)))
        throw Object.assign(new Error("duplicate key"), { status: 409, code: "23505" });
      if (name === "attendance" && table(name).some((r) =>
        r.student_user_id === row.student_user_id &&
        r.attended_on === row.attended_on))
        throw Object.assign(new Error("duplicate key"), { status: 409, code: "23505" });
      const saved = { id: row.id || `id-${++seq}`,
        created_at: new Date().toISOString(), ...row };
      table(name).push(saved);
      return saved;
    },
    async update(name, params, patch) {
      const rows = table(name).filter((r) => matches(r, params));
      rows.forEach((r) => Object.assign(r, patch));
      return rows;
    },
    async removeWhere(name, params) {
      tables[name] = table(name).filter((r) => !matches(r, params));
    },
    async authSignIn() {
      throw Object.assign(new Error("Invalid login credentials"),
        { status: 400 });
    },
    async authRefresh() { throw expiredJwtError(); },
    async authGetUser() { calls.authGetUser++; throw expiredJwtError(); },
    ...overrides,
  };
  return db;
}

function accountAuth(db) {
  const account = { id: "conta-1", kind: "individual",
    email: "pessoa@exemplo.com", auth_user_id: "auth-1",
    registration_status: "aprovado", status: "active" };
  const user = { id: "user-1", account_id: "conta-1",
    full_name: "Pessoa Exemplo", organization_id: null };
  db.tables.accounts = [account];
  db.tables.users = [user];
  return { account, user, kind: "individual" };
}
const isSessionExpired = (err) => {
  assert.equal(err.status, 401);
  assert.equal(err.code, "session_expired");
  assert.doesNotMatch(err.message, /invalid JWT/i);
  return true;
};

test("JWT vencido: authenticate responde 401 session_expired, sem erro cru", async () => {
  const db = fakeDb();
  accountAuth(db);
  const svc = createFitMundiService({ db, env });
  // exp vencido: nem chama o Supabase
  await assert.rejects(
    () => svc.authenticate(jwtWithExp(Math.floor(Date.now() / 1000) - 60)),
    isSessionExpired);
  assert.equal(db.calls.authGetUser, 0);
  // token sem exp legível, Supabase recusa com o erro real da tela
  await assert.rejects(() => svc.authenticate("token-qualquer"),
    isSessionExpired);
  await assert.rejects(() => svc.authenticate(null), isSessionExpired);
  await assert.rejects(() => svc.authenticate("fm_inexistente"),
    isSessionExpired);
});

test("rede/5xx não vira session_expired (não desloga)", async () => {
  const db = fakeDb({
    async authGetUser() {
      throw Object.assign(new Error("fetch failed"), { status: 0 });
    },
    async authRefresh() {
      throw Object.assign(new Error("fetch failed"), { status: 0 });
    },
  });
  accountAuth(db);
  const svc = createFitMundiService({ db, env });
  await assert.rejects(() => svc.authenticate("token-qualquer"),
    (err) => err.code !== "session_expired");
  await assert.rejects(() => svc.refreshSession({ refreshToken: "refresh-x" }),
    (err) => err.code !== "session_expired");
});

test("refresh de conta: recusado = session_expired; válido rotaciona", async () => {
  const db = fakeDb();
  const { account } = accountAuth(db);
  const svc = createFitMundiService({ db, env });
  await assert.rejects(() => svc.refreshSession({ refreshToken: "velho" }),
    isSessionExpired);
  await assert.rejects(() => svc.refreshSession({}), isSessionExpired);
  db.authRefresh = async (token) => {
    assert.equal(token, "refresh-valido");
    return { access_token: "token-novo", refresh_token: "refresh-novo",
      expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: account.auth_user_id } };
  };
  // accountBundle lê subscriptions/trials/grants/user_goals/organizations
  const renewed = await svc.refreshSession({ refreshToken: "refresh-valido" });
  assert.equal(renewed.accessToken, "token-novo");
  assert.equal(renewed.refreshToken, "refresh-novo");
  assert.ok(Date.parse(renewed.expiresAt) > Date.now());
});

test("login errado é invalid_credentials, não session_expired", async () => {
  const db = fakeDb();
  accountAuth(db);
  const svc = createFitMundiService({ db, env });
  await assert.rejects(
    () => svc.login({ email: "pessoa@exemplo.com", password: "errada" }),
    (err) => err.status === 401 && err.code === "invalid_credentials");
});

test("aluno: refresh rotaciona uma vez; reuso e vencido = session_expired", async () => {
  const db = fakeDb();
  const salt = "sal-de-teste";
  const accessHash = `scrypt:${salt}:` +
    crypto.scryptSync("123456", salt, 32).toString("hex");
  db.tables.users = [{ id: "aluno-1", full_name: "Aluna Exemplo",
    cpf_hash: docs.documentHash("111.222.333-96", env),
    access_code_hash: accessHash, organization_id: null,
    training_days_per_week: 3 }];
  db.tables.user_goals = [];
  const svc = createFitMundiService({ db, env });
  const session = await svc.studentLogin(
    { cpf: "11122233396", accessCode: "123456" });
  assert.ok(Date.parse(session.expiresAt) > Date.now());
  assert.ok(Date.parse(session.refreshExpiresAt) >
    Date.parse(session.expiresAt));
  const renewed = await svc.refreshSession(
    { refreshToken: session.refreshToken });
  assert.notEqual(renewed.refreshToken, session.refreshToken);
  // Refresh antigo (já rotacionado) não vale mais nem derruba o novo.
  await assert.rejects(
    () => svc.refreshSession({ refreshToken: session.refreshToken }),
    isSessionExpired);
  const auth = await svc.authenticate(renewed.accessToken);
  assert.equal(auth.kind, "enrolled_student");
  // Access vencido do aluno também pede renovação pelo refresh.
  db.tables.app_sessions[0].expires_at =
    new Date(Date.now() - 1000).toISOString();
  await assert.rejects(() => svc.authenticate(renewed.accessToken),
    isSessionExpired);
  const renewed2 = await svc.refreshSession(
    { refreshToken: renewed.refreshToken });
  assert.match(renewed2.accessToken, /^fm_/);
});

test("finalizar repetido (progressId + chave) não duplica nada", async () => {
  const db = fakeDb();
  const auth = accountAuth(db);
  const svc = createFitMundiService({ db, env });
  const startedAt = new Date(Date.now() - 3600000).toISOString();
  db.tables.workout_progress = [{ id: "progress-1", user_id: "user-1",
    workout_id: null, workout_name: "Treino A", started_at: startedAt,
    set_logs: [{ exerciseName: "Supino reto com barra", setNumber: 1,
      reps: 10, loadKg: 50 }],
    exercises_snapshot: [], status: "em_andamento",
    finished_session_id: null }];
  const body = { progressId: "progress-1", intensity: "Forte",
    comment: "bom", idempotencyKey: "finish-uuid-1234" };
  const first = await svc.finishWorkout(auth, body);
  assert.equal(first.alreadyFinished, false);
  assert.equal(first.attendance.source, "automatic_app");
  // Site renovou a sessão e repetiu o MESMO corpo:
  const again = await svc.finishWorkout(auth, body);
  assert.equal(again.alreadyFinished, true);
  assert.equal(again.session.id, first.session.id);
  assert.equal(again.attendance.id, first.attendance.id);
  assert.equal(db.tables.workout_sessions.length, 1);
  assert.equal(db.tables.set_logs.length, 1);
  assert.equal(db.tables.attendance.length, 1);
  // Repetir só com a chave (sem progressId) também reconhece.
  const byKey = await svc.finishWorkout(auth, {
    workoutName: "Treino A", intensity: "Forte",
    idempotencyKey: "finish-uuid-1234" });
  assert.equal(byKey.alreadyFinished, true);
  assert.equal(db.tables.workout_sessions.length, 1);
});

test("finalizar direto repetido com mesmo startedAt não duplica", async () => {
  const db = fakeDb();
  const auth = accountAuth(db);
  const svc = createFitMundiService({ db, env });
  const body = { workoutName: "Treino B", intensity: "Moderada",
    startedAt: "2026-12-15T12:00:00.000Z",
    finishedAt: "2026-12-15T13:00:00.000Z",
    setLogs: [{ exerciseName: "Agachamento", setNumber: 1, reps: 8,
      loadKg: 60 }] };
  const first = await svc.finishWorkout(auth, body);
  const again = await svc.finishWorkout(auth, body);
  assert.equal(again.alreadyFinished, true);
  assert.equal(again.session.id, first.session.id);
  assert.equal(db.tables.workout_sessions.length, 1);
  assert.equal(db.tables.set_logs.length, 1);
  assert.equal(db.tables.attendance.length, 1);
  assert.equal(again.attendance.attended_on, "2026-12-15");
});

test("presença manual do dia não quebra nem duplica ao finalizar", async () => {
  const db = fakeDb();
  const auth = accountAuth(db);
  const svc = createFitMundiService({ db, env });
  db.tables.attendance = [{ id: "presenca-manual", student_user_id: "user-1",
    attended_on: "2026-12-15", source: "manual_professional" }];
  const finished = await svc.finishWorkout(auth, {
    workoutName: "Treino C", intensity: "Leve",
    startedAt: "2026-12-15T12:00:00.000Z",
    finishedAt: "2026-12-15T13:00:00.000Z", setLogs: [] });
  assert.equal(finished.attendance.id, "presenca-manual");
  assert.equal(db.tables.attendance.length, 1);
});

test("migração de idempotência existe e é idempotente", () => {
  const sql = fs.readFileSync(path.join(__dirname, "..", "supabase",
    "migrations", "20261215000200_finalizacao_idempotente.sql"), "utf8");
  assert.match(sql, /add column if not exists progress_id/);
  assert.match(sql, /add column if not exists idempotency_key/);
  assert.match(sql, /create unique index if not exists[\s\S]*progress_id/);
  assert.match(sql, /create unique index if not exists[\s\S]*idempotency_key/);
});
