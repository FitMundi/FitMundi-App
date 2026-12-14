// Testes das regras atuais — rodar: cd backend && npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const r = require("../backend/src/domain/rules");
const { PLANS, planByCode } = require("../backend/src/config/plans");

test("objetivos: principal + secundário + ênfase, incompatibilidades", () => {
  assert.equal(r.validateGoals(["hipertrofia", "mobilidade", "fortalecer-joelho"]).ok, true);
  assert.equal(r.validateGoals(["fortalecer-core"]).ok, true); // só ênfase
  assert.equal(r.validateGoals(["mobilidade"]).ok, false); // secundário sem principal
  assert.equal(r.validateGoals(["hipertrofia", "forca", "definicao"]).ok, false);
  for (const pair of [["emagrecimento", "ganho-massa"],
                      ["definicao", "ganho-massa"],
                      ["emagrecimento", "hipertrofia"]]) {
    const res = r.validateGoals(pair);
    assert.equal(res.ok, false);
    assert.match(res.error, /não podem ser juntos, tem que ser um de cada vez/);
  }
  assert.equal(r.methodForGoals(["hipertrofia", "mobilidade"]), "ABCDE");
  assert.equal(r.methodForGoals(["fortalecer-joelho"]), "Frequência 2 + Ênfase");
  assert.equal(r.methodForGoals(["emagrecimento"]), "Full Body + Cardio");
});

test("foco do corpo igual p/ masculino e feminino, até 2 regiões", () => {
  assert.deepEqual(r.validateBodyFocus(["pernas", "gluteos"], "feminino").bodyFocus,
    ["pernas", "gluteos"]);
  assert.deepEqual(r.validateBodyFocus(["pernas", "gluteos"], "masculino").bodyFocus,
    ["pernas", "gluteos"]); // homem também pode focar perna
  assert.equal(r.validateBodyFocus(["pernas", "gluteos", "peito"]).ok, false);
  assert.equal(r.validateBodyFocus(["equilibrado", "peito"]).ok, false);
  assert.deepEqual(r.validateBodyFocus(undefined, "feminino").bodyFocus, ["pernas", "gluteos"]);
  assert.deepEqual(r.validateBodyFocus(undefined, "masculino").bodyFocus, ["peito", "bracos"]);
});

test("modalidades: preços só da própria; aluno nenhum; troca guiada x livre", () => {
  assert.deepEqual(r.visiblePriceModalities("individual"), ["individual"]);
  assert.deepEqual(r.visiblePriceModalities("personal"), ["personal"]);
  assert.deepEqual(r.visiblePriceModalities("academia"), ["academia"]);
  assert.deepEqual(r.visiblePriceModalities("enrolled_student"), []);
  assert.equal(r.canEditWorkout("enrolled_student"), false);
  assert.equal(r.workoutSwapMode("individual"), "guided_same_movement");
  assert.equal(r.workoutSwapMode("enrolled_student"), "guided_same_movement");
  assert.equal(r.workoutSwapMode("personal"), "free");
  assert.equal(r.workoutSwapMode("academia"), "free");
});

test("Personal por CPF: CREF pendente não libera alunos", () => {
  const pending = { kind: "personal", cref_status: "pendente" };
  assert.equal(r.personalCpfAccess(pending).panelReleased, false);
  assert.equal(r.canAddStudent({ inTrial: true, currentStudents: 0,
    panelReleased: false }).ok, false);
  assert.equal(r.personalCpfAccess({ kind: "personal", cref_status: "aprovado" }).panelReleased, true);
  assert.equal(r.validateCrefRequest({ name: "Nome Completo", cref: "123456-G", crefState: "SP" }).ok, true);
  assert.equal(r.validateCrefRequest({ name: "Nome", cref: "123", crefState: "SP" }).ok, false);
  assert.equal(r.validateCrefReview({ isPlatformOwner: true, decision: "aprovado",
    checks: { nome: true, numero: true, situacaoAtiva: false } }).ok, false);
  assert.equal(r.validateCrefReview({ isPlatformOwner: true, decision: "aprovado",
    checks: { nome: true, numero: true, situacaoAtiva: true } }).ok, true);
  assert.equal(r.validateCrefReview({ isPlatformOwner: false, decision: "recusado" }).ok, false);
});

test("teste do painel limita a 10; blocos Academia; upgrade/downgrade", () => {
  assert.equal(r.canAddStudent({ inTrial: true, currentStudents: 9 }).ok, true);
  assert.equal(r.canAddStudent({ inTrial: true, currentStudents: 10 }).ok, false);
  assert.equal(r.academiaBlockMonthlyCents(1000), 98998);
  assert.equal(r.academiaBlockMonthlyCents(1500), 148497);
  assert.equal(r.upgradeChargeCents({ currentAnnualCents: 120000,
    newAnnualCents: 240000, daysRemaining: 182.5 }), 60000);
  assert.equal(r.downgradeAllowed({ isRenewalDate: false }), false);
  assert.equal(r.downgradeAllowed({ isRenewalDate: true }), true);
});

test("preços atuais conferem (de/por 9,99, anual e blocos)", () => {
  assert.equal(planByCode("individual_mensal").priceFromCents, 6999);
  assert.equal(planByCode("individual_mensal").priceCents, 3999);
  assert.equal(planByCode("individual_anual").priceCents, 2999);
  assert.equal(planByCode("personal_20_mensal").priceFromCents, 19999);
  assert.equal(planByCode("personal_20_anual").priceCents, 12999);
  assert.equal(planByCode("academia_500_mensal").priceCents, 54999);
  assert.equal(planByCode("academia_1000_mensal").priceCents, 98998);
  assert.equal(planByCode("academia_1500_anual").priceCents, 122999);
  assert.equal(PLANS.length, 22);
});

test("finalizar: intensidade obrigatória + presença automática", () => {
  assert.equal(r.validateWorkoutFinish({}).ok, false);
  assert.equal(r.validateWorkoutFinish({ intensity: "Forte" }).intensity, "forte");
  const att = r.automaticAttendance({ startedAt: "2026-12-14T10:00:00Z",
    finishedAt: "2026-12-14T11:00:00Z", intensity: "Moderada" });
  assert.deepEqual(att, { ok: true, attendedOn: "2026-12-14", source: "automatic_app" });
  assert.equal(r.totalWeightKg([{ loadKg: 50, reps: 10 }, { loadKg: 20, reps: 12 }]), 740);
  assert.equal(r.totalWeightKg([{ reps: 10 }]), null);
});

test("compartilhamento: modelos/layouts/posições/fontes/texto livre", () => {
  const ok = r.validateShareCard({ model: "texto-livre", layout: 3,
    position: "centro", font: "esportiva", customText: "De hoje tá pago",
    workoutName: "Treino A", setLogs: [{ loadKg: 50, reps: 10 }] });
  assert.equal(ok.ok, true);
  assert.equal(ok.card.totalWeightKg, 500);
  assert.equal("exercises" in ok.card, false);
  assert.equal("intensity" in ok.card, false);
  assert.equal(r.validateShareCard({ model: "x" }).ok, false);
  assert.equal(r.validateShareCard({ layout: 9 }).ok, false);
  assert.equal(r.validateShareCard({ position: "x" }).ok, false);
  assert.equal(r.validateShareCard({ font: "x" }).ok, false);
});

test("desenvolvedor 15/30/60 e retenção total", () => {
  assert.equal(r.validateDeveloperGrant({ isPlatformOwner: true, days: 30 }).ok, true);
  assert.equal(r.validateDeveloperGrant({ isPlatformOwner: true, days: 45 }).ok, false);
  assert.equal(r.validateDeveloperGrant({ isPlatformOwner: false, days: 15 }).ok, false);
  const expired = r.accessStatus({ trialEndsAt: "2026-12-01",
    now: new Date("2026-12-14T12:00:00Z") });
  assert.deepEqual(expired, { active: false, suspended: true, dataRetained: true });
});

test("perfil só altura e peso; norte com IMC/objetivos", () => {
  assert.equal(r.validateHeightWeight({ heightCm: 175, weightKg: 80 }).bmi, 26.1);
  assert.equal(r.validateHeightWeight({ heightCm: 30 }).ok, false);
  assert.equal(r.northTips({}).hasBodyData, false);
  const north = r.northTips({ heightCm: 175, weightKg: 80,
    goals: ["hipertrofia", "mobilidade", "fortalecer-joelho"] });
  assert.equal(north.hasBodyData, true);
  assert.ok(north.tips.length >= 3);
});

test("barra compacta embaixo, acima das abas, avança até concluir", () => {
  const start = r.startWorkoutExecution(["ex1", "ex2"]);
  let bar = r.workoutExecutionBar(start.state, { workoutElapsedSeconds: 65, restRemainingSeconds: 30 });
  assert.equal(bar.position, "bottom_above_tabs");
  assert.equal(bar.compact, true);
  assert.equal(bar.scrollsWithPage, false);
  assert.equal(bar.label, "Exercício 1 de 2");
  const after = r.completeCurrentExercise(start.state);
  bar = r.workoutExecutionBar(after.state, {});
  assert.equal(bar.label, "Exercício 2 de 2");
  assert.equal(r.completeCurrentExercise(after.state).state.status, "finished");
});
