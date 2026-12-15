// FitMundi — regras puras atuais (sem banco/rede), cobertas por testes/.
// A API chama estas funções E reforça as mesmas regras no banco.
"use strict";
const { ACADEMIA_BLOCK, TRIAL } = require("../config/plans");
const G = require("../config/goals");
const { SHARE_MODELS, SHARE_LAYOUTS, SHARE_POSITIONS, SHARE_FONTS } =
  require("../config/catalog-data");

// --- Objetivos: principal + secundário opcional + ênfase opcional ---
function validateGoals(selected) {
  if (!Array.isArray(selected) || selected.length === 0)
    return { ok: false, error: "Selecione ao menos 1 objetivo." };
  if (new Set(selected).size !== selected.length)
    return { ok: false, error: "Objetivos repetidos." };
  for (const g of selected)
    if (!G.goalByKey(g)) return { ok: false, error: `Objetivo inválido: ${g}` };
  for (const [a, b] of G.INCOMPATIBLE_PAIRS)
    if (selected.includes(a) && selected.includes(b))
      return { ok: false, error: `${G.goalLabel(a)} e ${G.goalLabel(b)} não podem ser juntos, tem que ser um de cada vez.` };
  const { principal, secondary, emphasis } = G.goalRoles(selected);
  if (!principal && !emphasis)
    return { ok: false, error: "Escolha um objetivo principal ou uma ênfase de fortalecimento." };
  if (secondary && !principal)
    return { ok: false, error: "O objetivo secundário precisa de um objetivo principal para apoiar." };
  const normalized = G.normalizeGoals(selected);
  if (normalized.length !== selected.length)
    return { ok: false, error: "Escolha 1 objetivo principal, 1 secundário opcional e 1 ênfase de fortalecimento opcional." };
  return { ok: true, goals: normalized, roles: { principal, secondary, emphasis } };
}
function methodForGoals(selected) {
  const { principal } = G.goalRoles(selected || []);
  if (!principal) return G.METHOD_BY_MAIN_GOAL._strengthening;
  return G.METHOD_BY_MAIN_GOAL[principal] || "Full Body";
}
function validateBodyFocus(keys, sex) {
  if (keys === undefined || keys === null)
    return { ok: true, bodyFocus: G.suggestedBodyFocus(sex), suggested: true };
  if (!Array.isArray(keys)) return { ok: false, error: "Foco do corpo inválido." };
  for (const k of keys)
    if (!G.BODY_FOCUS_KEYS.includes(k)) return { ok: false, error: `Foco do corpo inválido: ${k}` };
  if (keys.includes("equilibrado") && keys.length > 1)
    return { ok: false, error: "Corpo inteiro equilibrado não combina com região prioritária." };
  if (keys.length > 2)
    return { ok: false, error: "Escolha até 2 regiões de foco, ou corpo inteiro equilibrado." };
  return { ok: true, bodyFocus: G.normalizeBodyFocus(keys) };
}

// --- Modalidades / preços / edição ---
function visiblePriceModalities(accountKind) {
  return { individual: ["individual"], personal: ["personal"],
           academia: ["academia"], enrolled_student: [] }[accountKind] || [];
}
function canEditWorkout(accountKind) { return accountKind !== "enrolled_student"; }
// Individual/aluno: só opções guiadas do mesmo movimento. Personal/Academia:
// troca livre no montador (é o profissional quem prescreve).
function workoutSwapMode(accountKind) {
  return accountKind === "personal" || accountKind === "academia"
    ? "free" : "guided_same_movement";
}

// --- Personal por CPF + CREF ---
// Sem CREF aprovado: nenhum aluno liberado e nenhum plano Personal cobrado.
function personalCpfAccess(account) {
  if (!account || account.kind !== "personal" || !account.cref_status)
    return { applies: false, panelReleased: true, status: null };
  const approved = account.cref_status === "aprovado";
  return {
    applies: true, status: account.cref_status, panelReleased: approved,
    message: approved ? "CREF aprovado: painel Personal liberado."
      : account.cref_status === "pendente"
        ? "CREF em verificação: alunos liberam após a aprovação do proprietário."
        : "CREF não aprovado: confira nome, número e estado e envie de novo.",
  };
}
function validateCrefRequest({ name, cref, crefState } = {}) {
  if (!name || String(name).trim().split(/\s+/).length < 2)
    return { ok: false, error: "Informe seu nome completo, igual ao registro no CREF." };
  if (String(cref || "").replace(/\D/g, "").length < 4)
    return { ok: false, error: "Informe o número do seu CREF." };
  if (!/^[A-Z]{2}$/.test(String(crefState || "").toUpperCase()))
    return { ok: false, error: "Informe o estado (UF) do CREF." };
  return { ok: true, cref: String(cref).trim().toUpperCase(),
           crefState: String(crefState).toUpperCase() };
}
// Aprovação exige conferir nome + número + situação ativa na consulta
// oficial CONFEF/CREF (manual; sem API pública oficial).
function validateCrefReview({ isPlatformOwner, decision, checks } = {}) {
  if (!isPlatformOwner) return { ok: false, error: "Apenas o proprietário confere o CREF." };
  if (!["aprovado", "recusado"].includes(decision))
    return { ok: false, error: "Decisão deve ser aprovado ou recusado." };
  if (decision === "aprovado") {
    const c = checks || {};
    if (!(c.nome && c.numero && c.situacaoAtiva))
      return { ok: false, error: "Para aprovar, confirme nome, número e situação ativa na consulta oficial CONFEF/CREF." };
  }
  return { ok: true, decision };
}

// --- Aprovação de cadastro (todas as modalidades) ---
// Conta nova nasce "pendente": login reconhece a pessoa, mas não libera
// uso. Só o desenvolvedor/proprietário aprova ou nega; negado continua
// sem uso, com todos os dados preservados, e pode ser reaprovado depois.
// O proprietário é sempre considerado aprovado (nunca fica trancado fora).
function registrationAccess(account) {
  if (!account) return { status: null, approved: false, pending: false,
    denied: false, message: "Conta não encontrada." };
  const status = account.is_platform_owner ? "aprovado"
    : (account.registration_status || "aprovado");
  return {
    status, approved: status === "aprovado",
    pending: status === "pendente", denied: status === "negado",
    message: status === "aprovado"
      ? "Cadastro aprovado."
      : status === "negado"
        ? "Seu cadastro não foi aprovado no momento. Seus dados estão guardados; fale com o suporte pelo WhatsApp (17) 99600-1750."
        : "Cadastro em análise: aguardando aprovação do desenvolvedor. Assim que for aprovado, você poderá utilizar o aplicativo normalmente.",
  };
}
function validateRegistrationReview({ isPlatformOwner, decision } = {}) {
  if (!isPlatformOwner)
    return { ok: false, error: "Apenas o desenvolvedor pode aprovar ou negar cadastros." };
  const normalized = { aprovado: "aprovado", aprovar: "aprovado",
    approve: "aprovado", negado: "negado", negar: "negado",
    recusado: "negado", deny: "negado" }[String(decision || "").toLowerCase()];
  if (!normalized)
    return { ok: false, error: "Decisão deve ser aprovado ou negado." };
  return { ok: true, decision: normalized };
}

// --- Planos / limites / blocos ---
function canAddStudent({ inTrial, currentStudents, planStudentLimit, panelReleased = true }) {
  if (!panelReleased)
    return { ok: false, error: "Painel ainda não liberado: aguardando aprovação do CREF." };
  const limit = inTrial ? TRIAL.panelStudentLimit : planStudentLimit;
  if (limit == null) return { ok: false, error: "Sem plano ativo." };
  if (currentStudents >= limit)
    return { ok: false, error: inTrial
      ? "Limite de 10 alunos do teste grátis atingido. Assine para continuar."
      : "Limite de alunos do plano atingido." };
  return { ok: true, limit };
}
function academiaBlockMonthlyCents(students) {
  if (students <= 500 || students % ACADEMIA_BLOCK.blockSize !== 0) return null;
  const blocks = students / ACADEMIA_BLOCK.blockSize;
  return Math.round(blocks * ACADEMIA_BLOCK.monthlyBaseCents *
    (1 - ACADEMIA_BLOCK.discountRate));
}
function upgradeChargeCents({ currentAnnualCents, newAnnualCents, daysRemaining, periodDays = 365 }) {
  if (newAnnualCents <= currentAnnualCents) return 0;
  return Math.round((newAnnualCents - currentAnnualCents) * daysRemaining / periodDays);
}
function downgradeAllowed({ isRenewalDate }) { return Boolean(isRenewalDate); }

// --- Finalizar treino / presença automática ---
function validateWorkoutFinish({ intensity, comment } = {}) {
  const db = G.INTENSITY_DB[intensity];
  if (!db) return { ok: false, error: "Informe a intensidade do treino." };
  return { ok: true, intensity: db, comment: (comment || "").trim() || null };
}
// Iniciar + finalizar no app = presença automática do dia (sem marcar na mão).
function automaticAttendance({ startedAt, finishedAt, intensity } = {}) {
  if (!startedAt || !finishedAt) return { ok: false, error: "Treino não iniciado/finalizado." };
  const finish = validateWorkoutFinish({ intensity });
  if (!finish.ok) return finish;
  const day = new Date(finishedAt).toISOString().slice(0, 10);
  return { ok: true, attendedOn: day, source: "automatic_app" };
}
function totalWeightKg(setLogs) {
  let total = 0, hasLoad = false;
  for (const s of setLogs || []) {
    const load = s.loadKg ?? s.load_kg, reps = s.reps;
    if (load != null && reps != null) { total += Number(load) * Number(reps); hasLoad = true; }
  }
  return hasLoad ? Math.round(total * 100) / 100 : null;
}

// --- Compartilhamento: filtros/layouts/posições/fontes/texto livre ---
function validateShareCard(input = {}) {
  const model = input.model || input.template || "classico";
  if (!SHARE_MODELS.some((m) => m.key === model))
    return { ok: false, error: "Modelo de compartilhamento inválido." };
  const layout = Number(input.layout || 1);
  if (!SHARE_LAYOUTS.some((l) => l.key === layout))
    return { ok: false, error: "Layout de compartilhamento inválido." };
  const position = input.position || "inf-esq";
  if (!SHARE_POSITIONS.some((p) => p.key === position))
    return { ok: false, error: "Posição das informações inválida." };
  const font = input.font || "padrao";
  if (!SHARE_FONTS.some((f) => f.key === font))
    return { ok: false, error: "Fonte de compartilhamento inválida." };
  const customText = String(input.customText || "").slice(0, 120);
  return { ok: true, card: {
    model, layout, position, font, customText,
    workoutName: input.workoutName || null,
    durationSeconds: input.durationSeconds ?? null,
    totalWeightKg: totalWeightKg(input.setLogs),
    date: input.date || null, brand: "FitMundi",
    // Nunca: exercícios, intensidade, objetivo ou método.
  }};
}
const shareCardPayload = validateShareCard;

// --- Desenvolvedor / retenção ---
const DEVELOPER_GRANT_DAYS = [15, 30, 60];
function validateDeveloperGrant({ isPlatformOwner, days, reason } = {}) {
  if (!isPlatformOwner)
    return { ok: false, error: "Apenas o proprietário pode liberar acesso." };
  if (!DEVELOPER_GRANT_DAYS.includes(Number(days)))
    return { ok: false, error: "Liberação deve ser de 15, 30 ou 60 dias." };
  return { ok: true, days: Number(days), reason: (reason || "").trim() || null };
}
// Expirado suspende o acesso, mas NENHUM dado é apagado (retenção total).
function accessStatus({ subscriptionActive, trialEndsAt, grantEndsAt,
                        grantRevokedAt, now = new Date() } = {}) {
  const t = new Date(now).getTime();
  const future = (d) => d != null && new Date(d).getTime() > t;
  const active = Boolean(subscriptionActive) || future(trialEndsAt) ||
    (future(grantEndsAt) && !grantRevokedAt);
  return { active, suspended: !active, dataRetained: true };
}

// --- Perfil: só altura e peso (opcionais). Medidas antigas preservadas
// no histórico, mas não exibidas/editáveis no perfil. ---
function validateHeightWeight({ heightCm, weightKg } = {}) {
  const h = heightCm === "" || heightCm == null ? null : Number(heightCm);
  const w = weightKg === "" || weightKg == null ? null : Number(weightKg);
  if (h != null && !(h >= 80 && h <= 250))
    return { ok: false, error: "Altura deve ficar entre 80 e 250 cm." };
  if (w != null && !(w >= 20 && w <= 400))
    return { ok: false, error: "Peso deve ficar entre 20 e 400 kg." };
  const bmi = h && w ? Math.round((w / ((h / 100) ** 2)) * 10) / 10 : null;
  return { ok: true, heightCm: h, weightKg: w, bmi };
}
function northTips({ weightKg, heightCm, goals } = {}) {
  const { heightCm: h, weightKg: w, bmi } = validateHeightWeight({ heightCm, weightKg });
  const roles = G.goalRoles(goals || []);
  if (!h && !w) return { hasBodyData: false, bmi: null, tips: [
    "Altura e peso são opcionais: quando informar, usamos junto com seu objetivo e sua evolução para deixar as dicas mais certeiras."] };
  const tips = ["Acompanhe a tendência ao longo das semanas, não um dia isolado."];
  if (bmi) tips.push(`IMC ${String(bmi).replace(".", ",")}: indicador geral, não separa músculo de gordura — olhe junto com objetivo, cargas e evolução.`);
  if (roles.principal) tips.push(`Objetivo principal atual: ${G.goalLabel(roles.principal)}.`);
  if (roles.secondary) tips.push(`Objetivo secundário: ${G.goalLabel(roles.secondary)} entra no mesmo treino, sem virar treino separado.`);
  if (roles.emphasis) tips.push(`${G.goalLabel(roles.emphasis)} entra dentro de cada treino, leve e controlado, sem tirar os outros grupos.`);
  return { hasBodyData: true, bmi, tips };
}

// --- Barra de execução: compacta, fixa embaixo (acima das abas), sempre
// visível ao rolar, sem cobrir séries/botões; tela de exercícios em tela
// praticamente cheia, sem seletor de modalidade e sem "Olá, nome". ---
function startWorkoutExecution(exerciseIds) {
  const ids = Array.isArray(exerciseIds) ? exerciseIds.filter(Boolean) : [];
  if (!ids.length) return { ok: false, error: "Treino sem exercícios." };
  return { ok: true, state: { exerciseIds: [...ids], currentIndex: 0,
    completedExerciseIds: [], status: "in_progress" } };
}
function completeCurrentExercise(state) {
  if (!state || state.status !== "in_progress" || !state.exerciseIds?.length)
    return { ok: false, error: "Nenhum treino em execução." };
  const currentId = state.exerciseIds[state.currentIndex];
  if (currentId == null) return { ok: false, error: "Nenhum exercício atual." };
  const completedExerciseIds = [...state.completedExerciseIds, currentId];
  const isLast = state.currentIndex >= state.exerciseIds.length - 1;
  return { ok: true, state: { exerciseIds: [...state.exerciseIds],
    currentIndex: isLast ? state.currentIndex : state.currentIndex + 1,
    completedExerciseIds, status: isLast ? "finished" : "in_progress" } };
}
function workoutExecutionBar(state, timers = {}) {
  const total = state?.exerciseIds?.length || 0;
  const finished = state?.status === "finished";
  const currentNumber = total === 0 ? 0 : Math.min(state.currentIndex + 1, total);
  const restRemainingSeconds = timers.restRemainingSeconds ?? null;
  return {
    pinned: true, scrollsWithPage: false, position: "bottom_above_tabs",
    compact: true, anchor: "current_exercise",
    status: finished ? "finished" : "in_progress",
    currentExerciseNumber: currentNumber, totalExercises: total,
    currentExerciseId: total === 0 ? null : state.exerciseIds[state.currentIndex] ?? null,
    label: finished ? "Treino concluído" : `Exercício ${currentNumber} de ${total}`,
    workoutElapsedSeconds: timers.workoutElapsedSeconds ?? 0,
    restRemainingSeconds,
    showRestTimer: !finished && restRemainingSeconds != null,
    isLastExercise: total > 0 && currentNumber === total,
  };
}

module.exports = {
  validateGoals, methodForGoals, validateBodyFocus,
  visiblePriceModalities, canEditWorkout, workoutSwapMode,
  registrationAccess, validateRegistrationReview,
  personalCpfAccess, validateCrefRequest, validateCrefReview,
  canAddStudent, academiaBlockMonthlyCents, upgradeChargeCents, downgradeAllowed,
  validateWorkoutFinish, automaticAttendance, totalWeightKg,
  validateShareCard, shareCardPayload,
  DEVELOPER_GRANT_DAYS, validateDeveloperGrant, accessStatus,
  validateHeightWeight, northTips,
  startWorkoutExecution, completeCurrentExercise, workoutExecutionBar,
};
