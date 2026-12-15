// Ligação completa com o banco (banco falso em memória):
// treino do painel, semana do banco, foto no Storage, histórico,
// equipamento, refresh, treino em andamento e webhook preparado.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { createFitMundiService } =
  require("../backend/src/services/fitmundi-service");

function fakeDb() {
  const tables = {}, storage = [];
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
      if (v === "is.null") return row[key] == null;
      return true;
    });
  return {
    tables, storage,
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
    async authRefresh(token) {
      if (token !== "refresh-teste") throw new Error("inválido");
      const account = table("accounts").find((a) => a.email === "pessoa@exemplo.com");
      return { access_token: "token-novo", refresh_token: "refresh-novo",
        expires_in: 3600, user: { id: account.auth_user_id } };
    },
    async authGetUser() { throw new Error("não usado"); },
    async storageUpload(bucket, path, buffer, contentType) {
      storage.push({ bucket, path, size: buffer.length, contentType });
      return { Key: `${bucket}/${path}` };
    },
    async storageSignedUrl(bucket, path) {
      return `https://storage.exemplo/${bucket}/${path}?assinada=1`;
    },
  };
}
const env = { CPF_HASH_PEPPER: "pepper-de-teste-longo-123456",
  CPF_ENCRYPTION_KEY: "b".repeat(64) };

async function cenario() {
  const db = fakeDb();
  const svc = createFitMundiService({ db, env });
  const owner = await db.insert("accounts", { kind: "individual",
    email: "dono@exemplo.com", is_platform_owner: true, status: "active",
    registration_status: "aprovado" });
  const ownerAuth = { account: owner, kind: "individual" };
  const individual = await svc.register({ modality: "individual",
    name: "Pessoa Exemplo", email: "pessoa@exemplo.com",
    password: "senha-forte-teste", cpf: "529.982.247-25", sex: "feminino",
    goals: ["hipertrofia"], bodyFocus: ["pernas"], daysPerWeek: 3,
    experience: "iniciante", durationMin: 60,
    equipmentPreference: ["Halter", "Polia/cabo"], ebookPurchased: true });
  await svc.developerReviewRegistration(ownerAuth,
    { accountId: individual.account.id, decision: "aprovado" });
  const personal = await svc.register({ modality: "personal",
    name: "Personal Exemplo", email: "personal@exemplo.com",
    password: "senha-forte-teste", cpf: "987.654.321-00",
    sex: "masculino", cref: "123456-G", crefState: "SP" });
  await svc.developerReviewRegistration(ownerAuth,
    { accountId: personal.account.id, decision: "aprovado" });
  await svc.developerReviewCref(ownerAuth,
    { accountId: personal.account.id, decision: "aprovado",
      checks: { nome: true, numero: true, situacaoAtiva: true } });
  const personalAccount =
    db.tables.accounts.find((a) => a.id === personal.account.id);
  const bundle = await svc.accountBundle(personalAccount);
  const personalAuth = { account: personalAccount, kind: "personal",
    organization: bundle.organization, user: bundle.user,
    access: bundle.access };
  const created = await svc.createStudent(personalAuth, {
    name: "Aluna Exemplo", cpf: "111.222.333-96", sex: "feminino",
    goals: ["emagrecimento"], bodyFocus: ["pernas"], daysPerWeek: 3,
    experience: "iniciante", durationMin: 60,
    equipmentPreference: ["Máquina"] });
  const studentSession = await svc.studentLogin(
    { cpf: "11122233396", accessCode: created.accessCode });
  const studentAuth = await svc.authenticate(studentSession.accessToken);
  const individualAccount =
    db.tables.accounts.find((a) => a.id === individual.account.id);
  const indBundle = await svc.accountBundle(individualAccount);
  const individualAuth = { account: individualAccount, kind: "individual",
    user: indBundle.user, access: indBundle.access,
    public: indBundle.public };
  return { db, svc, ownerAuth, individual, individualAuth,
    personalAuth, created, studentSession, studentAuth };
}

test("equipamento salvo e devolvido no login/me; inválido recusa", async () => {
  const { svc, individual } = await cenario();
  assert.deepEqual(individual.account.equipmentPreference,
    ["Halter", "Polia/cabo"]);
  const login = await svc.login(
    { email: "pessoa@exemplo.com", password: "senha-forte-teste" });
  assert.deepEqual(login.account.equipmentPreference,
    ["Halter", "Polia/cabo"]);
  const { individualAuth } = await cenario();
  await assert.rejects(() => svc.updateProfile(individualAuth,
    { equipmentPreference: ["Elásticoo"] }), /Equipamento inválido/);
});

test("refresh renova conta e aluno com rotação", async () => {
  const { svc, studentSession } = await cenario();
  const renewed = await svc.refreshSession(
    { refreshToken: "refresh-teste" });
  assert.equal(renewed.accessToken, "token-novo");
  assert.deepEqual(renewed.account.equipmentPreference,
    ["Halter", "Polia/cabo"]);
  const studentRenewed = await svc.refreshSession(
    { refreshToken: studentSession.refreshToken });
  assert.match(studentRenewed.accessToken, /^fm_/);
  assert.notEqual(studentRenewed.refreshToken, studentSession.refreshToken);
  assert.deepEqual(studentRenewed.student.equipmentPreference, ["Máquina"]);
  await assert.rejects(() => svc.refreshSession(
    { refreshToken: studentSession.refreshToken }), /Sessão expirada/);
  const auth = await svc.authenticate(studentRenewed.accessToken);
  assert.equal(auth.kind, "enrolled_student");
});

test("painel monta, atribui e aluno vê semana completa do banco", async () => {
  const { db, svc, personalAuth, created, studentAuth } = await cenario();
  const { workout } = await svc.panelCreateWorkout(personalAuth, {
    studentId: created.student.id, label: "Treino A · Peito",
    focus: "Empurrar", method: "ABC", dayIndex: 0,
    exercises: [
      { name: "Supino reto com barra", sets: 4, reps: "8-10",
        restSec: 90, observation: "Descer controlado" },
      { name: "Tríceps na polia", sets: 3, reps: "12", restSec: 60 },
    ] });
  assert.equal(db.tables.workouts.length, 1);
  assert.equal(db.tables.workout_exercises.length, 2);
  assert.equal(db.tables.workout_assignments[0].active, true);
  const week = await svc.myWeek(studentAuth);
  assert.equal(week.source, "banco");
  assert.equal(week.days.length, 1);
  assert.equal(week.days[0].workoutId, workout.id);
  assert.equal(week.days[0].exercises[0].observation, "Descer controlado");
  assert.ok(week.days[0].exercises[0].guidedOptions.length > 0);
  // Editar no painel reflete no banco e na semana do aluno
  await svc.panelUpdateWorkout(personalAuth, workout.id, {
    exercises: [{ name: "Supino inclinado com halteres", sets: 3,
      reps: "10", restSec: 60 }] });
  const week2 = await svc.myWeek(studentAuth);
  assert.equal(week2.days[0].exercises[0].name,
    "Supino inclinado com halteres");
  // Padrão pré-montado aplicado substitui atribuições sem apagar
  const applied = await svc.panelApplyStandardTemplate(
    personalAuth, created.student.id,
    { templateKey: "padrao-fullbody-iniciante" });
  assert.equal(applied.workouts.length, 3);
  const week3 = await svc.myWeek(studentAuth);
  assert.equal(week3.days.length, 3);
  assert.ok(db.tables.workout_assignments.some((a) => a.active === false));
  assert.ok(db.tables.workouts.length >= 4); // nada apagado
});

test("semana do Individual salva no banco e relê do banco", async () => {
  const { db, svc, individualAuth } = await cenario();
  const week = await svc.myWeek(individualAuth);
  assert.equal(week.persisted, true);
  assert.equal(week.days.length, 3);
  assert.ok(week.days.every((d) => d.workoutId && d.exercises.length));
  const saved = db.tables.workouts.length;
  const again = await svc.myWeek(individualAuth);
  assert.equal(db.tables.workouts.length, saved); // relê, não duplica
  assert.deepEqual(again.days.map((d) => d.workoutId),
    week.days.map((d) => d.workoutId));
  // Mudou o perfil: nova semana salva, antiga arquivada (não apagada)
  await svc.updateProfile(individualAuth, { daysPerWeek: 4 });
  const changed = await svc.myWeek(individualAuth);
  assert.equal(changed.days.length, 4);
  assert.ok(db.tables.workouts.some((w) => w.archived_at));
});

test("treino em andamento salva, restaura e finaliza sem duplicar", async () => {
  const { db, svc, studentAuth } = await cenario();
  const saved = await svc.saveWorkoutProgress(studentAuth, {
    workoutName: "Treino A", currentExerciseIndex: 1,
    currentExerciseName: "Tríceps na polia",
    exercisesSnapshot: [{ name: "Supino reto com barra", sets: 4 }],
    setLogs: [{ exerciseName: "Supino reto com barra", setNumber: 1,
      reps: 10, loadKg: 50, observation: "fácil" }],
    observations: { "Supino reto com barra": "subir carga" },
    startedAt: new Date(Date.now() - 1800000).toISOString(),
    status: "pausado", accumulatedPauseSeconds: 120,
    restSecondsRemaining: 45 });
  const restored = await svc.getWorkoutProgress(studentAuth);
  assert.equal(restored.progress.id, saved.progress.id);
  assert.equal(restored.progress.currentExerciseIndex, 1);
  assert.equal(restored.progress.status, "pausado");
  assert.equal(restored.progress.setLogs[0].loadKg, 50);
  const finished = await svc.finishWorkout(studentAuth, {
    progressId: saved.progress.id, intensity: "Forte",
    comment: "bom treino" });
  assert.equal(finished.totalWeightKg, 500);
  assert.equal(finished.attendance.source, "automatic_app");
  assert.equal((await svc.getWorkoutProgress(studentAuth)).progress, null);
  const again = await svc.finishWorkout(studentAuth, {
    progressId: saved.progress.id, intensity: "Forte" });
  assert.equal(again.alreadyFinished, true);
  assert.equal(db.tables.workout_sessions.length, 1);
  assert.equal(db.tables.attendance.length, 1);
});

test("histórico detalhado e foto do cartão no Storage", async () => {
  const { db, svc, personalAuth, created, studentAuth } = await cenario();
  const finished = await svc.finishWorkout(studentAuth, {
    workoutName: "Treino A", intensity: "Moderada", comment: "ok",
    exercisesSnapshot: [{ name: "Supino reto com barra", sets: 4 }],
    setLogs: [{ exerciseName: "Supino reto com barra", setNumber: 1,
      reps: 10, loadKg: 40, muscle: "Peito", equipment: "Barra" }] });
  const history = await svc.myHistory(studentAuth, {});
  assert.equal(history.total, 1);
  assert.equal(history.sessions[0].setLogs[0].loadKg, 40);
  assert.equal(history.sessions[0].intensity, "moderada");
  const panelHistory = await svc.panelStudentHistory(
    personalAuth, created.student.id, {});
  assert.equal(panelHistory.sessions.length, 1);
  // Foto PNG mínima válida
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0, 0, 0, 0]).toString("base64");
  const upload = await svc.uploadSharePhoto(studentAuth, {
    sessionId: finished.session.id,
    dataUrl: `data:image/png;base64,${png}` });
  assert.equal(db.storage.length, 1);
  assert.equal(db.storage[0].bucket, "user-photos");
  const card = await svc.createShareCard(studentAuth, {
    sessionId: finished.session.id, model: "classico",
    photoPath: upload.photoPath, contentType: "image/png",
    sizeBytes: upload.sizeBytes,
    photoTransform: { scale: 1.5, x: 0, y: 0 } });
  assert.equal(card.saved, true);
  assert.equal(card.card.photoPath, upload.photoPath);
  assert.match(card.card.photoUrl, /assinada=1/);
  assert.equal(card.card.workoutName, "Treino A");
  const cards = await svc.listShareCards(studentAuth, {});
  assert.equal(cards.cards.length, 1);
  // Foto de outra conta e tipo inválido são recusados
  await assert.rejects(() => svc.createShareCard(studentAuth, {
    sessionId: finished.session.id, model: "classico",
    photoPath: "outra-conta/foto.png" }), /não pertence/);
  await assert.rejects(() => svc.uploadSharePhoto(studentAuth, {
    dataUrl: `data:image/gif;base64,${png}` }), /JPG, PNG ou WebP/);
});

test("isolamento: outro painel não vê nem atribui treino alheio", async () => {
  const { svc, personalAuth, created } = await cenario();
  const { workout } = await svc.panelCreateWorkout(personalAuth, {
    studentId: created.student.id, label: "Treino A",
    exercises: [{ name: "Supino reto com barra", sets: 3, reps: "10" }] });
  const otherOrgAuth = { ...personalAuth,
    organization: { id: "org-de-outra-academia" } };
  await assert.rejects(() => svc.panelGetWorkout(otherOrgAuth, workout.id),
    /não encontrado/);
  await assert.rejects(() => svc.panelAssignWorkout(
    otherOrgAuth, workout.id, { studentId: created.student.id }),
    /não encontrado/);
  const list = await svc.panelListWorkouts(otherOrgAuth, {});
  assert.equal(list.workouts.length, 0);
});

test("webhook preparado: sem segredo 501, com segredo valida e não duplica", async () => {
  const { db, svc, individual } = await cenario();
  await assert.rejects(() => svc.handleWebhook("lowify",
    { headers: {}, rawBody: "{}", body: {} }),
    /sem segredo configurado/);
  const svcHook = createFitMundiService({ db,
    env: { ...env, PAYMENT_GATEWAY_WEBHOOK_SECRET: "segredo-teste" } });
  const body = { id: "evt-1", type: "subscription_activated",
    data: { accountId: individual.account.id,
      planCode: "individual_mensal", subscriptionId: "sub-1",
      cardNumber: "nao-guardar", cvv: "nao-guardar" } };
  const rawBody = JSON.stringify(body);
  await assert.rejects(() => svcHook.handleWebhook("pagamento",
    { headers: { "x-signature": "errada" }, rawBody, body }),
    /Assinatura/);
  const signature = crypto.createHmac("sha256", "segredo-teste")
    .update(rawBody).digest("hex");
  const result = await svcHook.handleWebhook("pagamento",
    { headers: { "x-signature": signature }, rawBody, body });
  assert.equal(result.processed, true);
  assert.equal(db.tables.subscriptions.length, 1);
  assert.equal(JSON.stringify(db.tables.webhook_events)
    .includes("nao-guardar"), false);
  const duplicate = await svcHook.handleWebhook("pagamento",
    { headers: { "x-signature": signature }, rawBody, body });
  assert.equal(duplicate.duplicate, true);
  assert.equal(db.tables.subscriptions.length, 1);
});
