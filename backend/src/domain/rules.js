// FitMundi — regras puras (sem banco/rede), cobertas por testes/.
// A API deve chamar estas funções E reforçar as mesmas regras no banco.
"use strict";

const { ACADEMIA_BLOCK, TRIAL } = require("../config/plans");
const {
  GOALS, STRENGTHENING_GOALS, MAX_GOALS, INCOMPATIBLE_PAIRS,
  INCOMPATIBLE_MESSAGE, METHOD_BY_MAIN_GOAL, INTENSITIES, SHARE_TEMPLATES,
} = require("../config/goals");

const ALL_GOALS = new Set([...GOALS, ...STRENGTHENING_GOALS]);

function validateGoals(selected) {
  if (!Array.isArray(selected) || selected.length === 0)
    return { ok: false, error: "Selecione ao menos 1 objetivo." };
  if (selected.length > MAX_GOALS)
    return { ok: false, error: `No máximo ${MAX_GOALS} objetivos.` };
  if (new Set(selected).size !== selected.length)
    return { ok: false, error: "Objetivos repetidos." };
  for (const g of selected)
    if (!ALL_GOALS.has(g)) return { ok: false, error: `Objetivo inválido: ${g}` };
  for (const [a, b] of INCOMPATIBLE_PAIRS)
    if (selected.includes(a) && selected.includes(b))
      return { ok: false, error: INCOMPATIBLE_MESSAGE };
  return { ok: true };
}

function methodForGoals(selected) {
  const main = selected[0];
  if (STRENGTHENING_GOALS.includes(main)) return METHOD_BY_MAIN_GOAL._strengthening;
  return METHOD_BY_MAIN_GOAL[main] || null; // resistencia/condicionamento: definir na geração
}

// Teste Personal/Academia: teto de 10 alunos durante os 7 dias.
function canAddStudent({ inTrial, currentStudents, planStudentLimit }) {
  const limit = inTrial ? TRIAL.panelStudentLimit : planStudentLimit;
  if (limit == null) return { ok: false, error: "Sem plano ativo." };
  if (currentStudents >= limit)
    return { ok: false, error: inTrial
      ? "Limite de 10 alunos do teste grátis atingido. Assine para continuar."
      : "Limite de alunos do plano atingido." };
  return { ok: true };
}

// Academia acima de 500: blocos de 500 com 10% off (mensal, em centavos).
function academiaBlockMonthlyCents(students) {
  if (students <= 500 || students % ACADEMIA_BLOCK.blockSize !== 0) return null;
  const blocks = students / ACADEMIA_BLOCK.blockSize;
  return Math.round(blocks * ACADEMIA_BLOCK.monthlyBaseCents *
    (1 - ACADEMIA_BLOCK.discountRate));
}

// Upgrade anual: diferença proporcional ao período restante.
// Downgrade: só na renovação (retorna false fora dela).
function upgradeChargeCents({ currentAnnualCents, newAnnualCents, daysRemaining, periodDays = 365 }) {
  if (newAnnualCents <= currentAnnualCents) return 0;
  return Math.round((newAnnualCents - currentAnnualCents) * daysRemaining / periodDays);
}
function downgradeAllowed({ isRenewalDate }) { return Boolean(isRenewalDate); }

// Finalizar treino: intensidade obrigatória; comentário opcional.
function validateWorkoutFinish({ intensity, comment }) {
  if (!INTENSITIES.includes(intensity))
    return { ok: false, error: "Informe a intensidade do treino." };
  return { ok: true, comment: (comment || "").trim() || null };
}

// Peso total levantado = Σ carga(kg) × repetições; null se sem cargas.
function totalWeightKg(setLogs) {
  let total = 0, hasLoad = false;
  for (const s of setLogs || []) {
    if (s.loadKg != null && s.reps != null) { total += s.loadKg * s.reps; hasLoad = true; }
  }
  return hasLoad ? total : null;
}

// Cartão de compartilhamento: NUNCA inclui exercícios/intensidade/objetivo/método.
function shareCardPayload({ template, workoutName, durationSeconds, setLogs, date }) {
  if (!SHARE_TEMPLATES.includes(template))
    return { ok: false, error: "Modelo de compartilhamento inválido." };
  return { ok: true, card: {
    template, workoutName, durationSeconds,
    totalWeightKg: totalWeightKg(setLogs), date, brand: "FitMundi",
  }};
}

// Preços visíveis por modalidade; aluno cadastrado não vê preço algum.
function visiblePriceModalities(accountKind) {
  return { individual: ["individual"], personal: ["personal"],
           academia: ["academia"], enrolled_student: [] }[accountKind] || [];
}
function canEditWorkout(accountKind) { return accountKind !== "enrolled_student"; }

// Modo desenvolvedor: só o proprietário libera 15/30/60 dias, sem cobrança,
// p/ pessoa já cadastrada. A API confere is_platform_owner no banco.
const DEVELOPER_GRANT_DAYS = [15, 30, 60];
function validateDeveloperGrant({ isPlatformOwner, days, reason } = {}) {
  if (!isPlatformOwner)
    return { ok: false, error: "Apenas o proprietário pode liberar acesso." };
  if (!DEVELOPER_GRANT_DAYS.includes(days))
    return { ok: false, error: "Liberação deve ser de 15, 30 ou 60 dias." };
  return { ok: true, days, reason: (reason || "").trim() || null };
}

// Acesso ativo = assinatura, teste ou liberação do desenvolvedor vigente.
// Expirado suspende o acesso, mas NENHUM dado é apagado (retenção total).
function accessStatus({ subscriptionActive, trialEndsAt, grantEndsAt,
                        grantRevokedAt, now = new Date() } = {}) {
  const t = new Date(now).getTime();
  const future = (d) => d != null && new Date(d).getTime() > t;
  const active = Boolean(subscriptionActive) || future(trialEndsAt) ||
    (future(grantEndsAt) && !grantRevokedAt);
  return { active, suspended: !active, dataRetained: true };
}

// Medidas/peso/altura OPCIONAIS: sem eles, convite; com eles, norte
// automático a partir de objetivo e evolução (dicas gerais, sem promessa).
function northTips({ weightKg, heightCm, measurements, mainGoal } = {}) {
  const hasBody = weightKg != null || heightCm != null ||
    (measurements && Object.keys(measurements).length > 0);
  if (!hasBody) return { hasBodyData: false, tips: [
    "Informe peso, altura e medidas quando quiser (opcional): sempre que " +
    "informar, daremos as melhores dicas para o seu físico atual e " +
    "ajudaremos você a melhorar cada dia mais."] };
  const tips = ["Siga o método do seu objetivo principal e registre " +
    "cargas, intensidade e presença: é isso que alimenta o seu norte."];
  if (mainGoal) tips.push(`Objetivo principal atual: ${mainGoal}. ` +
    "Reavalie medidas e evolução antes de trocar de objetivo.");
  if (weightKg != null && heightCm != null)
    tips.push("Peso e altura registrados: acompanhe a tendência ao longo " +
      "das semanas, não um dia isolado.");
  return { hasBodyData: true, tips };
}

// Execução do treino: a barra de tempo do treino + tempo de descanso é
// FIXA (travada) no exercício atual. Ela não é uma segunda aba e não rola
// para baixo com a lista: fica presa ao exercício em execução (ex.: no
// Exercício 1), e ao finalizar esse exercício avança automaticamente para
// o próximo (Exercício 2, 3, ...), até concluir o treino. A tela deve
// renderizar a barra como elemento fixo/sticky no topo do exercício atual
// (ver app-aluno/src/screens/WorkoutExecution.md) e mostrar "Exercício X de N".
function startWorkoutExecution(exerciseIds) {
  const ids = Array.isArray(exerciseIds) ? exerciseIds.filter(Boolean) : [];
  if (ids.length === 0)
    return { ok: false, error: "Treino sem exercícios." };
  return { ok: true, state: {
    exerciseIds: [...ids], currentIndex: 0,
    completedExerciseIds: [], status: "in_progress",
  }};
}

// Finaliza o exercício atual e avança sozinho para o próximo; no último,
// conclui o treino. Não muta o estado recebido.
function completeCurrentExercise(state) {
  if (!state || state.status !== "in_progress" ||
      !Array.isArray(state.exerciseIds) || state.exerciseIds.length === 0)
    return { ok: false, error: "Nenhum treino em execução." };
  const currentId = state.exerciseIds[state.currentIndex];
  if (currentId == null)
    return { ok: false, error: "Nenhum exercício atual." };
  const completedExerciseIds = [...state.completedExerciseIds, currentId];
  const isLast = state.currentIndex >= state.exerciseIds.length - 1;
  return { ok: true, state: {
    exerciseIds: [...state.exerciseIds],
    currentIndex: isLast ? state.currentIndex : state.currentIndex + 1,
    completedExerciseIds,
    status: isLast ? "finished" : "in_progress",
  }};
}

// O que a barra fixa mostra. `pinned: true` e `scrollsWithPage: false` são
// a regra: a barra nunca rola como segunda aba; ela acompanha o exercício
// atual. Tempos são só repassados (a tela conta os segundos).
function workoutExecutionBar(state, timers = {}) {
  const total = state && Array.isArray(state.exerciseIds)
    ? state.exerciseIds.length : 0;
  const finished = Boolean(state) && state.status === "finished";
  const currentNumber = total === 0 ? 0
    : Math.min(state.currentIndex + 1, total);
  const restRemainingSeconds = timers.restRemainingSeconds ?? null;
  return {
    pinned: true,
    scrollsWithPage: false,
    anchor: "current_exercise",
    status: finished ? "finished" : "in_progress",
    currentExerciseNumber: currentNumber,
    totalExercises: total,
    currentExerciseId: total === 0 ? null
      : state.exerciseIds[state.currentIndex] ?? null,
    label: finished ? "Treino concluído"
      : `Exercício ${currentNumber} de ${total}`,
    workoutElapsedSeconds: timers.workoutElapsedSeconds ?? 0,
    restRemainingSeconds,
    showRestTimer: !finished && restRemainingSeconds != null,
    isLastExercise: total > 0 && currentNumber === total,
  };
}

module.exports = {
  validateGoals, methodForGoals, canAddStudent, academiaBlockMonthlyCents,
  upgradeChargeCents, downgradeAllowed, validateWorkoutFinish,
  totalWeightKg, shareCardPayload, visiblePriceModalities, canEditWorkout,
  DEVELOPER_GRANT_DAYS, validateDeveloperGrant, accessStatus, northTips,
  startWorkoutExecution, completeCurrentExercise, workoutExecutionBar,
};
