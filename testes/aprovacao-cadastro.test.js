// Aprovação de cadastro pelo desenvolvedor (todas as modalidades):
// nasce pendente sem uso/teste, aprovado usa com teste da modalidade,
// negado sem uso com dados preservados e pode ser reaprovado.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createFitMundiService } = require("../backend/src/services/fitmundi-service");
const rules = require("../backend/src/domain/rules");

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
      let rows = table(name).filter((r) => matches(r, params));
      if (params.limit) rows = rows.slice(0, Number(params.limit));
      return rows;
    },
    async selectOne(name, params = {}) {
      return (await this.select(name, params))[0] || null;
    },
    async insert(name, row) {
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
    async authCreateUser({ email }) { return { id: `auth-${++seq}`, email }; },
    async authDeleteUser() {},
    async authSignIn({ email }) {
      const account = table("accounts").find((a) => a.email === email);
      return { access_token: "token-teste", refresh_token: "refresh-teste",
        expires_in: 3600, user: { id: account.auth_user_id } };
    },
    async authGetUser() { throw new Error("não usado neste teste"); },
  };
}
const env = { CPF_HASH_PEPPER: "pepper-de-teste-longo-123456",
  CPF_ENCRYPTION_KEY: "b".repeat(64) };

test("regras puras de aprovação", () => {
  assert.equal(rules.registrationAccess({ registration_status: "pendente" }).approved, false);
  assert.equal(rules.registrationAccess({ registration_status: "negado" }).denied, true);
  // Proprietário nunca fica trancado fora
  assert.equal(rules.registrationAccess(
    { is_platform_owner: true, registration_status: "pendente" }).approved, true);
  assert.equal(rules.validateRegistrationReview(
    { isPlatformOwner: false, decision: "aprovado" }).ok, false);
  assert.equal(rules.validateRegistrationReview(
    { isPlatformOwner: true, decision: "negar" }).decision, "negado");
});

test("pendente sem uso, negado preserva, reaprovado usa com teste", async () => {
  const db = fakeDb();
  const svc = createFitMundiService({ db, env });
  const owner = await db.insert("accounts", { kind: "individual",
    email: "dono@exemplo.com", is_platform_owner: true, status: "active",
    registration_status: "aprovado" });
  const ownerAuth = { account: owner, kind: "individual" };

  // Academia nasce pendente, sem teste do painel
  const academia = await svc.register({ modality: "academia",
    name: "Dona Exemplo", email: "academia@exemplo.com",
    password: "senha-forte-teste", cpf: "529.982.247-25",
    cnpj: "11.222.333/0001-81", businessName: "Academia Exemplo" });
  assert.equal(academia.registrationStatus, "pendente");
  assert.equal(academia.account.access.trialEndsAt, null);
  assert.equal((db.tables.trials || []).length, 0);

  // Login retorna pendente e o uso é bloqueado
  const login = await svc.login(
    { email: "academia@exemplo.com", password: "senha-forte-teste" });
  assert.equal(login.registrationStatus, "pendente");
  assert.equal(login.usable, false);
  const academiaAccount = db.tables.accounts.find(
    (a) => a.id === academia.account.id);
  const bundle = await svc.accountBundle(academiaAccount);
  const academiaAuth = { account: academiaAccount, kind: "academia",
    organization: bundle.organization, user: bundle.user, access: bundle.access };
  await assert.rejects(() => svc.listStudents(academiaAuth, {}),
    (err) => err.code === "registration_pending");
  assert.deepEqual(svc.visiblePlans(academiaAuth).plans, []);

  // Fila do desenvolvedor + negar: sem uso, dados preservados
  const queue = await svc.developerRegistrations(ownerAuth, {});
  assert.equal(queue.registrations.length, 1);
  const denied = await svc.developerReviewRegistration(ownerAuth, {
    accountId: academia.account.id, decision: "negado", note: "conferir depois" });
  assert.equal(denied.registrationStatus, "negado");
  assert.ok(db.tables.accounts.find((a) => a.id === academia.account.id));
  assert.ok(db.tables.organizations.length);
  const deniedLogin = await svc.login(
    { email: "academia@exemplo.com", password: "senha-forte-teste" });
  assert.equal(deniedLogin.registrationStatus, "negado");
  await assert.rejects(() => svc.listStudents(academiaAuth, {}),
    (err) => err.code === "registration_denied");

  // Reaprovar depois: usa normalmente e o teste do painel começa agora
  const approved = await svc.developerReviewRegistration(ownerAuth, {
    accountId: academia.account.id, decision: "aprovado" });
  assert.equal(approved.trialStarted, true);
  assert.ok(approved.account.access.trialEndsAt);
  assert.equal(approved.account.access.usable, true);
  const bundle2 = await svc.accountBundle(academiaAccount);
  const auth2 = { ...academiaAuth, access: bundle2.access };
  assert.deepEqual(await svc.listStudents(auth2, {}), { students: [] });
  assert.ok(svc.visiblePlans(auth2).plans.length > 0);

  // Não pode negar o próprio desenvolvedor; não-proprietário não decide
  await assert.rejects(() => svc.developerReviewRegistration(ownerAuth, {
    accountId: owner.id, decision: "negado" }), /não pode ser negado/);
  await assert.rejects(() => svc.developerReviewRegistration(auth2, {
    accountId: academia.account.id, decision: "negado" }), /desenvolvedor/);
});
