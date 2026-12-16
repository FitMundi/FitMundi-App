// Senha: esqueci (sem revelar existência), redefinir pelo link de
// recovery e trocar logado exigindo a senha atual.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createFitMundiService } =
  require("../backend/src/services/fitmundi-service");

const jwt = (method) => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "none" })}.${b64({ sub: "auth-1",
    amr: [{ method, timestamp: 1 }] })}.assinatura`;
};

function fakeDb() {
  const account = { id: "acc-1", kind: "individual",
    email: "pessoa@exemplo.com", auth_user_id: "auth-1",
    registration_status: "aprovado", status: "active" };
  const state = { password: "senha-atual-123", recoverCalls: [],
    updates: [], audits: [], reauth: 0, recoverFails: false };
  return {
    account, state,
    async select() { return []; },
    async selectOne(name, params = {}) {
      if (name === "accounts" &&
          params.auth_user_id === "eq.auth-1") return account;
      return null;
    },
    async insert(name, row) {
      if (name === "audit_logs") state.audits.push(row.action);
      return { id: "id-1", ...row };
    },
    async authRecoverPassword(args) {
      state.recoverCalls.push(args);
      if (state.recoverFails) throw Object.assign(
        new Error("user not found"), { status: 400 });
      return {};
    },
    async authGetUser(token) {
      if (token === "expirado") throw Object.assign(
        new Error("invalid JWT"), { status: 401 });
      return { id: "auth-1", email: account.email };
    },
    async authSignIn({ email, password }) {
      if (email !== account.email || password !== state.password)
        throw Object.assign(new Error("invalid"), { status: 400 });
      return { access_token: "tok", refresh_token: "ref",
        expires_in: 3600, user: { id: "auth-1" } };
    },
    async authUpdatePassword(token, body) {
      state.updates.push({ token, ...body });
      state.password = body.password;
      return { id: "auth-1" };
    },
    async authReauthenticate() { state.reauth++; return {}; },
  };
}
const env = { CPF_HASH_PEPPER: "pepper-de-teste-longo-123456",
  CPF_ENCRYPTION_KEY: "b".repeat(64) };

test("esqueci minha senha: resposta igual exista ou não a conta", async () => {
  const db = fakeDb();
  const svc = createFitMundiService({ db, env });
  const ok = await svc.requestPasswordReset(
    { email: " Pessoa@Exemplo.com " });
  assert.equal(ok.ok, true);
  assert.match(ok.message, /Se este e-mail tiver conta/);
  assert.deepEqual(db.state.recoverCalls, [{
    email: "pessoa@exemplo.com",
    redirectTo: "https://usefitmundi.com.br/?auth=recovery" }]);
  // E-mail sem conta / erro do Supabase: mesma resposta, sem revelar
  db.state.recoverFails = true;
  const same = await svc.requestPasswordReset(
    { email: "ninguem@exemplo.com" });
  assert.deepEqual(same, ok);
  await assert.rejects(() => svc.requestPasswordReset({ email: "x" }),
    (e) => e.code === "invalid_email");
  // Redirect fora do domínio oficial é ignorado (sem open redirect)
  const svc2 = createFitMundiService({ db, env: { ...env,
    PASSWORD_RESET_REDIRECT_URL: "https://site-malicioso.example/" } });
  assert.equal(svc2.passwordResetRedirectUrl(),
    "https://usefitmundi.com.br/?auth=recovery");
});

test("redefinir pelo link: só token de recovery, senha 8+ confirmada", async () => {
  const db = fakeDb();
  const svc = createFitMundiService({ db, env });
  const done = await svc.completePasswordReset({
    accessToken: jwt("recovery"), newPassword: "nova-senha-456",
    confirmPassword: "nova-senha-456" });
  assert.equal(done.ok, true);
  assert.equal(db.state.password, "nova-senha-456");
  assert.ok(db.state.audits.includes("password_reset_completed"));
  // Token de login comum não redefine sem senha atual
  await assert.rejects(() => svc.completePasswordReset({
    accessToken: jwt("password"), newPassword: "outra-senha-789" }),
    (e) => e.code === "password_reset_link_invalid");
  // Link expirado e confirmação divergente
  await assert.rejects(() => svc.completePasswordReset({
    accessToken: "expirado", newPassword: "outra-senha-789" }),
    (e) => e.code === "password_reset_link_invalid");
  await assert.rejects(() => svc.completePasswordReset({
    accessToken: jwt("recovery"), newPassword: "curta",
    confirmPassword: "curta" }), (e) => e.code === "weak_password");
  await assert.rejects(() => svc.completePasswordReset({
    accessToken: jwt("recovery"), newPassword: "nova-senha-456",
    confirmPassword: "diferente-456" }),
    (e) => e.code === "password_confirmation_mismatch");
});

test("trocar logado: exige senha atual correta e diferente da nova", async () => {
  const db = fakeDb();
  const svc = createFitMundiService({ db, env });
  const auth = { account: db.account, kind: "individual" };
  await assert.rejects(() => svc.changePassword(auth,
    { newPassword: "nova-senha-456" }, "tok"),
    (e) => e.code === "current_password_required");
  await assert.rejects(() => svc.changePassword(auth,
    { currentPassword: "errada-123", newPassword: "nova-senha-456" }, "tok"),
    (e) => e.code === "current_password_incorrect");
  await assert.rejects(() => svc.changePassword(auth,
    { currentPassword: "senha-atual-123",
      newPassword: "senha-atual-123" }, "tok"),
    (e) => e.code === "password_unchanged");
  const done = await svc.changePassword(auth, {
    currentPassword: "senha-atual-123", newPassword: "nova-senha-456",
    confirmPassword: "nova-senha-456" }, "tok");
  assert.equal(done.ok, true);
  assert.equal(db.state.password, "nova-senha-456");
  // Prova repassada ao Supabase (secure password change)
  assert.equal(db.state.updates.at(-1).currentPassword, "senha-atual-123");
  assert.ok(db.state.audits.includes("password_changed"));
  // Aluno cadastrado não tem senha de e-mail
  await assert.rejects(() => svc.changePassword(
    { kind: "enrolled_student", account: null },
    { currentPassword: "x", newPassword: "nova-senha-456" }, "fm_tok"),
    (e) => e.code === "student_access_code_only");
  // Código por e-mail (nonce) p/ reautenticação
  const sent = await svc.requestPasswordReauthentication(auth, "tok");
  assert.equal(sent.ok, true);
  assert.equal(db.state.reauth, 1);
});
