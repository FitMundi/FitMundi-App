// Testes das regras principais — rodar: node --test "testes/*.test.js"
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const r = require("../backend/src/domain/rules");
const { PLANS } = require("../backend/src/config/plans");

test("objetivos: máx. 3 e incompatibilidades bloqueadas", () => {
  assert.equal(r.validateGoals(["hipertrofia", "ombro"]).ok, true);
  assert.equal(r.validateGoals(["forca", "ombro", "joelho", "costas"]).ok, false);
  for (const pair of [["emagrecimento", "ganho_de_massa"],
                      ["definicao", "ganho_de_massa"],
                      ["emagrecimento", "hipertrofia"]]) {
    const res = r.validateGoals(pair);
    assert.equal(res.ok, false);
    assert.match(res.error, /não podem ser juntos/);
  }
});

test("método pelo objetivo principal", () => {
  assert.equal(r.methodForGoals(["emagrecimento"]), "full_body_cardio");
  assert.equal(r.methodForGoals(["hipertrofia", "ombro"]), "abcde");
  assert.equal(r.methodForGoals(["joelho"]), "frequencia_2_enfase");
});

test("teste do painel limita a 10 alunos", () => {
  assert.equal(r.canAddStudent({ inTrial: true, currentStudents: 9 }).ok, true);
  assert.equal(r.canAddStudent({ inTrial: true, currentStudents: 10 }).ok, false);
  assert.equal(r.canAddStudent({ inTrial: false, currentStudents: 49,
                                 planStudentLimit: 50 }).ok, true);
});

test("blocos Academia: 1000 alunos = R$ 989,98/mês", () => {
  assert.equal(r.academiaBlockMonthlyCents(1000), 98998);
  assert.equal(r.academiaBlockMonthlyCents(1500), 148497);
  assert.equal(r.academiaBlockMonthlyCents(700), null);
});

test("upgrade proporcional; downgrade só na renovação", () => {
  const charge = r.upgradeChargeCents({ currentAnnualCents: 120000,
    newAnnualCents: 240000, daysRemaining: 182.5 });
  assert.equal(charge, 60000);
  assert.equal(r.downgradeAllowed({ isRenewalDate: false }), false);
  assert.equal(r.downgradeAllowed({ isRenewalDate: true }), true);
});

test("intensidade obrigatória, comentário opcional", () => {
  assert.equal(r.validateWorkoutFinish({}).ok, false);
  assert.equal(r.validateWorkoutFinish({ intensity: "forte" }).ok, true);
});

test("cartão de compartilhamento sem exercícios e com peso total", () => {
  const { card } = r.shareCardPayload({ template: "de_hoje_ta_pago",
    workoutName: "Treino A", durationSeconds: 3600, date: "2026-12-11",
    setLogs: [{ loadKg: 50, reps: 10 }, { loadKg: 20, reps: 12 }] });
  assert.equal(card.totalWeightKg, 740);
  assert.equal("exercises" in card, false);
  assert.equal("intensity" in card, false);
  assert.equal(r.totalWeightKg([{ reps: 10 }]), null); // sem carga: ocultar
});

test("aluno cadastrado não vê preços nem edita treino", () => {
  assert.deepEqual(r.visiblePriceModalities("enrolled_student"), []);
  assert.deepEqual(r.visiblePriceModalities("personal"), ["personal"]);
  assert.equal(r.canEditWorkout("enrolled_student"), false);
});

test("preços oficiais conferem (amostra)", () => {
  const by = Object.fromEntries(PLANS.map((p) => [p.code, p]));
  assert.equal(by.individual_mensal.priceCents, 3999);
  assert.equal(by.personal_20_mensal.priceFromCents, 19999);
  assert.equal(by.academia_500_anual.priceCents, 45999);
});

test("modo desenvolvedor: só proprietário, 15/30/60 dias", () => {
  assert.equal(r.validateDeveloperGrant(
    { isPlatformOwner: true, days: 30 }).ok, true);
  assert.equal(r.validateDeveloperGrant(
    { isPlatformOwner: true, days: 45 }).ok, false);
  assert.equal(r.validateDeveloperGrant(
    { isPlatformOwner: false, days: 15 }).ok, false);
});

test("sem renovação suspende, mas nenhum dado é apagado", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  assert.equal(r.accessStatus({ grantEndsAt: "2027-01-10", now }).active, true);
  assert.equal(r.accessStatus({ grantEndsAt: "2027-01-10",
    grantRevokedAt: "2026-12-11", now }).active, false);
  const expired = r.accessStatus({ trialEndsAt: "2026-12-01", now });
  assert.deepEqual(expired,
    { active: false, suspended: true, dataRetained: true });
});

test("medidas opcionais alimentam o norte automático", () => {
  assert.equal(r.northTips({}).hasBodyData, false);
  const withBody = r.northTips(
    { weightKg: 80, heightCm: 175, mainGoal: "hipertrofia" });
  assert.equal(withBody.hasBodyData, true);
  assert.ok(withBody.tips.length >= 2);
});

test("barra de tempo fixa no exercício atual, avança até concluir", () => {
  const start = r.startWorkoutExecution(["ex1", "ex2", "ex3"]);
  assert.equal(start.ok, true);
  assert.equal(r.startWorkoutExecution([]).ok, false);

  // Exercício 1: barra travada nele, sem rolar como segunda aba.
  let bar = r.workoutExecutionBar(start.state,
    { workoutElapsedSeconds: 65, restRemainingSeconds: 30 });
  assert.equal(bar.pinned, true);
  assert.equal(bar.scrollsWithPage, false);
  assert.equal(bar.anchor, "current_exercise");
  assert.equal(bar.label, "Exercício 1 de 3");
  assert.equal(bar.currentExerciseId, "ex1");
  assert.equal(bar.workoutElapsedSeconds, 65);
  assert.equal(bar.restRemainingSeconds, 30);
  assert.equal(bar.showRestTimer, true);
  assert.equal(bar.isLastExercise, false);

  // Finalizou o 1: a barra vai sozinha para o Exercício 2.
  const afterFirst = r.completeCurrentExercise(start.state);
  assert.equal(afterFirst.ok, true);
  assert.deepEqual(start.state.completedExerciseIds, []); // sem mutação
  bar = r.workoutExecutionBar(afterFirst.state, {});
  assert.equal(bar.label, "Exercício 2 de 3");
  assert.equal(bar.currentExerciseId, "ex2");
  assert.equal(bar.showRestTimer, false); // sem descanso ativo

  // Finalizou o 2: Exercício 3 (último); finalizar ele conclui o treino.
  const afterSecond = r.completeCurrentExercise(afterFirst.state);
  bar = r.workoutExecutionBar(afterSecond.state, {});
  assert.equal(bar.label, "Exercício 3 de 3");
  assert.equal(bar.isLastExercise, true);
  const done = r.completeCurrentExercise(afterSecond.state);
  assert.equal(done.state.status, "finished");
  assert.deepEqual(done.state.completedExerciseIds, ["ex1", "ex2", "ex3"]);
  bar = r.workoutExecutionBar(done.state, { restRemainingSeconds: 10 });
  assert.equal(bar.label, "Treino concluído");
  assert.equal(bar.showRestTimer, false);
  assert.equal(r.completeCurrentExercise(done.state).ok, false);
});
