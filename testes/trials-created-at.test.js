// Regressão: "column trials.created_at does not exist".
// A tabela trials nasceu sem created_at/updated_at (só starts_at,
// ends_at, converted_at) e o backend ordenava por created_at, quebrando
// o cadastro ao montar a resposta. Este fakeDb simula o banco real
// ANTES da migração 20261214000400: ordenar trials por coluna que não
// existe lança o mesmo erro do Postgres/PostgREST.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createFitMundiService } = require("../backend/src/services/fitmundi-service");

// Colunas reais de trials na migração inicial (sem created_at).
const TRIALS_COLUMNS = new Set(["id", "account_id", "organization_id",
  "cpf_hash", "student_limit", "starts_at", "ends_at", "converted_at"]);

function fakeDb() {
  const tables = {};
  let seq = 0;
  const table = (name) => (tables[name] ||= []);
  const matches = (row, params) => Object.entries(params || {}).every(([key, value]) => {
    if (["select", "order", "limit"].includes(key)) return true;
    const v = String(value);
    if (key === "or")
      return v.replace(/^\(|\)$/g, "").split(",").some((part) => {
        const [field, op, ...rest] = part.split(".");
        return op === "eq" && String(row[field]) === rest.join(".");
      });
    if (v.startsWith("eq.")) return String(row[key]) === v.slice(3);
    if (v.startsWith("gte.")) return String(row[key]) >= v.slice(4);
    if (v.startsWith("in.(")) return v.slice(4, -1).split(",").includes(String(row[key]));
    return true;
  });
  return {
    tables,
    async select(name, params = {}) {
      if (name === "trials" && params.order) {
        const column = String(params.order).split(".")[0];
        if (!TRIALS_COLUMNS.has(column))
          throw new Error(`column trials.${column} does not exist`);
      }
      let rows = table(name).filter((r) => matches(r, params));
      if (params.order) {
        const [column, dir] = String(params.order).split(".");
        rows = [...rows].sort((a, b) =>
          String(a[column] || "").localeCompare(String(b[column] || "")) *
          (dir === "desc" ? -1 : 1));
      }
      if (params.limit) rows = rows.slice(0, Number(params.limit));
      return rows;
    },
    async selectOne(name, params = {}) {
      return (await this.select(name, params))[0] || null;
    },
    async insert(name, row) {
      const saved = name === "trials"
        ? { id: row.id || `id-${++seq}`, ...row }
        : { id: row.id || `id-${++seq}`,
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
    async authCreateUser({ email }) { return { id: `auth-${++seq}`, email }; },
    async authDeleteUser() {},
    async authSignIn({ email }) {
      const account = table("accounts").find((a) => a.email === email);
      return { access_token: "token", refresh_token: "refresh",
        expires_in: 3600, user: { id: account.auth_user_id } };
    },
    async authGetUser() { throw new Error("não usado neste teste"); },
  };
}
const env = { CPF_HASH_PEPPER: "pepper-de-teste-longo-123456",
  CPF_ENCRYPTION_KEY: "b".repeat(64) };

test("cadastro Individual com e-book não quebra sem trials.created_at", async () => {
  const db = fakeDb();
  const svc = createFitMundiService({ db, env });
  const owner = await db.insert("accounts", { kind: "individual",
    email: "dono@exemplo.com", is_platform_owner: true, status: "active",
    registration_status: "aprovado" });
  const ownerAuth = { account: owner, kind: "individual" };

  // Mesmo fluxo da tela que deu erro: Individual + "já comprei o e-book".
  const created = await svc.register({ modality: "individual",
    name: "Pessoa Exemplo", email: "pessoa@exemplo.com",
    password: "senha-forte-teste", cpf: "529.982.247-25",
    sex: "masculino", daysPerWeek: 5, experience: "avancado",
    durationMin: 90, goals: ["definicao"], ebookPurchased: true });
  assert.equal(created.registrationStatus, "pendente");
  assert.equal(created.account.access.trialEndsAt, null);

  // Login pendente também monta o acesso (consulta trials) sem erro.
  const login = await svc.login(
    { email: "pessoa@exemplo.com", password: "senha-forte-teste" });
  assert.equal(login.registrationStatus, "pendente");
  assert.equal(login.usable, false);

  // Aprovar inicia o teste de 7 dias do e-book e o acesso enxerga o trial.
  const approved = await svc.developerReviewRegistration(ownerAuth, {
    accountId: created.account.id, decision: "aprovado" });
  assert.equal(approved.trialStarted, true);
  assert.equal((db.tables.trials || []).length, 1);
  assert.ok(db.tables.trials[0].starts_at);
  assert.ok(db.tables.trials[0].ends_at);
  assert.equal(approved.account.access.usable, true);
  assert.ok(approved.account.access.trialEndsAt);
});

test("migração 20261214000400 adiciona created_at/updated_at idempotente", () => {
  const sql = fs.readFileSync(path.join(__dirname, "..", "supabase",
    "migrations", "20261214000400_trials_created_at.sql"), "utf8");
  assert.match(sql, /alter table public\.trials add column if not exists created_at/);
  assert.match(sql, /alter table public\.trials add column if not exists updated_at/);
  assert.match(sql, /where created_at is null/);
  assert.match(sql, /notify pgrst, 'reload schema'/);
});
