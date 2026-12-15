// Fluxo do serviço com banco falso em memória (sem Supabase real):
// cadastro CPF único, Personal CPF/CREF, aluno, presença, relatórios, dev.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createFitMundiService } = require("../backend/src/services/fitmundi-service");

function fakeDb() {
  const tables = {};
  let seq = 0;
  const table = (name) => (tables[name] ||= []);
  const matches = (row, params) => Object.entries(params || {}).every(([key, value]) => {
    if (["select", "order", "limit"].includes(key)) return true;
    const v = String(value);
    if (key === "or") {
      return v.replace(/^\(|\)$/g, "").split(",").some((part) => {
        const [field, op, ...rest] = part.split(".");
        return op === "eq" && String(row[field]) === rest.join(".");
      });
    }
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
    async authCreateUser({ email }) {
      return { id: `auth-${++seq}`, email };
    },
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

test("fluxo completo: cadastro, CREF, aluno, presença, relatório, dev", async () => {
  const db = fakeDb();
  const svc = createFitMundiService({ db, env });

  // Individual com e-book: teste de 7 dias, CPF único protegido
  const individual = await svc.register({ modality: "individual",
    name: "Pessoa Exemplo", email: "pessoa@exemplo.com",
    password: "senha-forte-teste", cpf: "529.982.247-25", sex: "feminino",
    goals: ["hipertrofia", "mobilidade", "fortalecer-joelho"],
    bodyFocus: ["pernas", "gluteos"], daysPerWeek: 5,
    experience: "intermediario", durationMin: 90,
    heightCm: 165, weightKg: 65, ebookPurchased: true });
  assert.equal(individual.account.modality, "individual");
  // Cadastro nasce pendente: sem uso e sem teste até o desenvolvedor aprovar
  assert.equal(individual.registrationStatus, "pendente");
  assert.equal(individual.account.access.usable, false);
  assert.equal(individual.account.access.trialEndsAt, null);
  assert.equal(JSON.stringify(db.tables.cpf_registry).includes("52998224725"), false);
  await assert.rejects(() => svc.register({ modality: "individual",
    name: "Outra Pessoa", email: "outra@exemplo.com",
    password: "senha-forte-teste", cpf: "52998224725" }),
    /já tem conta/);

  // Personal por CPF: pendente até o desenvolvedor aprovar o CREF
  const personal = await svc.register({ modality: "personal",
    name: "Personal Exemplo", email: "personal@exemplo.com",
    password: "senha-forte-teste", cpf: "987.654.321-00", sex: "masculino",
    cref: "123456-G", crefState: "SP" });
  assert.equal(personal.account.crefStatus, "pendente");
  assert.equal(personal.account.registrationStatus, "pendente");
  assert.equal(personal.account.access.panelReleased, false);

  // Proprietário (criado direto no banco falso, como no Supabase)
  const owner = await db.insert("accounts", { kind: "individual",
    email: "dono@exemplo.com", is_platform_owner: true, status: "active",
    registration_status: "aprovado" });
  const ownerAuth = { account: owner, kind: "individual" };
  const queue = await svc.developerRegistrations(ownerAuth, {});
  assert.equal(queue.registrations.length, 2);
  const approvedIndividual = await svc.developerReviewRegistration(ownerAuth, {
    accountId: individual.account.id, decision: "aprovado" });
  assert.equal(approvedIndividual.trialStarted, true);
  assert.ok(approvedIndividual.account.access.trialEndsAt);
  await svc.developerReviewRegistration(ownerAuth, {
    accountId: personal.account.id, decision: "aprovado" });
  const users = await svc.developerUsers(ownerAuth, {});
  assert.equal(users.users.length, 3);
  assert.equal(users.registrationQueue.length, 0);
  assert.equal(users.crefQueue.length, 1);
  assert.equal(JSON.stringify(users).includes("cpf_hash"), false);

  const reviewed = await svc.developerReviewCref(ownerAuth, {
    accountId: personal.account.id, decision: "aprovado",
    checks: { nome: true, numero: true, situacaoAtiva: true } });
  assert.match(reviewed.message, /painel Personal liberado/);
  assert.ok(reviewed.organization);

  // Personal aprovado cadastra aluno com perfil total
  const personalAccount = db.tables.accounts.find((a) => a.id === personal.account.id);
  const bundle = await svc.accountBundle(personalAccount);
  const personalAuth = { account: personalAccount, kind: "personal",
    organization: bundle.organization, user: bundle.user, access: bundle.access };
  const created = await svc.createStudent(personalAuth, {
    name: "Aluna Exemplo", cpf: "111.222.333-96", sex: "feminino",
    whatsapp: "17999999999", goals: ["emagrecimento"],
    bodyFocus: ["pernas", "gluteos"], daysPerWeek: 3,
    experience: "iniciante", durationMin: 60,
    trainingHistory: "primeira_vez", trainingTime: "Primeira vez treinando",
    planType: "mensal", planFrequency: "3x",
    otherActivity: false, bodyProblem: true,
    bodyProblemText: "joelho direito", objectiveNote: "emagrecer com saúde" });
  assert.ok(created.accessCode);
  assert.equal(created.student.cpfMasked, "***.***.***-96");
  assert.equal(created.student.bodyProblemText, "joelho direito");

  // Aluno entra com CPF + código, finaliza treino, presença automática
  const studentSession = await svc.studentLogin({
    cpf: "11122233396", accessCode: created.accessCode });
  assert.match(studentSession.accessToken, /^fm_/);
  const studentAuth = await svc.authenticate(studentSession.accessToken);
  assert.equal(studentAuth.kind, "enrolled_student");
  assert.deepEqual(svc.visiblePlans(studentAuth).plans, []);
  const finished = await svc.finishWorkout(studentAuth, {
    workoutName: "Treino A", intensity: "Forte",
    startedAt: new Date(Date.now() - 3600000).toISOString(),
    setLogs: [{ exerciseName: "Supino reto com barra", setNumber: 1, reps: 10, loadKg: 50 }] });
  assert.equal(finished.totalWeightKg, 500);
  assert.equal(finished.attendance.source, "automatic_app");

  // Relatório do painel: um aluno pelo nome, com evolução e CSV
  const report = await svc.panelReports(personalAuth, {
    studentName: "Aluna", days: 30, includeEvolution: true });
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0].attendedDays, 1);
  assert.equal(report.rows[0].automaticAttendance, 1);
  assert.equal(report.rows[0].evolution.length, 1);
  assert.match(report.csv, /Aluna Exemplo/);

  // Desenvolvedor adiciona 30 dias de teste ao Individual
  const grant = await svc.developerGrant(ownerAuth, {
    accountId: individual.account.id, days: 30, reason: "teste" });
  assert.equal(grant.grant.days, 30);
  assert.ok(new Date(grant.grant.ends_at) > new Date(approvedIndividual.account.access.trialEndsAt));
  const revoked = await svc.developerRevokeGrant(ownerAuth, grant.grant.id);
  assert.ok(revoked.grant.revoked_at);
});
