// FitMundi — objetivos atuais: 1 principal + 1 secundário opcional +
// 1 ênfase de fortalecimento opcional (dentro do treino, nunca treino
// isolado) + foco do corpo (até 2 regiões ou equilibrado).
// As MESMAS opções para masculino e feminino; o sexo só sugere o foco
// inicial editável. Textos completos em catalog-data.js.
"use strict";
const { GOALS, BODY_FOCUSES, METHODS, EXPERIENCES } = require("./catalog-data");

const PRINCIPAL_GOAL_KEYS = GOALS.filter((g) => g.group === "principal").map((g) => g.key);
const SECONDARY_GOAL_KEYS = [
  "hipertrofia", "forca", "definicao", "resistencia", "condicionamento",
  "mobilidade", "postura", "equilibrio", "flexibilidade",
];
const STRENGTHENING_GOAL_KEYS = GOALS.filter((g) => g.group === "fortalecimento").map((g) => g.key);
const BODY_FOCUS_KEYS = BODY_FOCUSES.map((f) => f.key);

const INCOMPATIBLE_PAIRS = [
  ["emagrecimento", "ganho-massa"],
  ["definicao", "ganho-massa"],
  ["emagrecimento", "hipertrofia"],
];
const INCOMPATIBLE_MESSAGE =
  "Esses objetivos não podem ser juntos, tem que ser um de cada vez";

const METHOD_BY_MAIN_GOAL = {
  emagrecimento: "Full Body + Cardio",
  definicao: "ABCD",
  recomposicao: "Upper / Lower",
  performance: "Upper / Lower",
  hipertrofia: "ABCDE",
  "ganho-massa": "ABC",
  forca: "Push / Pull / Legs",
  resistencia: "Full Body",
  saude: "Full Body",
  "sair-sedentarismo": "Full Body",
  manutencao: "Full Body",
  condicionamento: "Full Body + Cardio",
  _strengthening: "Frequência 2 + Ênfase",
};

const TRAINING_DAYS_PER_WEEK = [2, 3, 4, 5, 6];
const SESSION_MINUTES = [60, 90, 120];
const LEVELS = EXPERIENCES.map((e) => e.key);
// Intensidade obrigatória ao finalizar (único campo obrigatório).
const INTENSITIES = ["Muito leve", "Leve", "Moderada", "Forte", "Muito forte", "Máxima"];
const INTENSITY_DB = {
  "Muito leve": "muito_leve", "Leve": "leve", "Moderada": "moderada",
  "Forte": "forte", "Muito forte": "muito_forte", "Máxima": "maxima",
  muito_leve: "muito_leve", leve: "leve", moderada: "moderada",
  forte: "forte", muito_forte: "muito_forte", maxima: "maxima",
};

const goalByKey = (key) => GOALS.find((g) => g.key === key) || null;
const goalLabel = (key) => (goalByKey(key) || {}).label || key;
const isPrincipalGoal = (key) => PRINCIPAL_GOAL_KEYS.includes(key);
const isSecondaryGoal = (key) => SECONDARY_GOAL_KEYS.includes(key);
const isStrengtheningGoal = (key) => STRENGTHENING_GOAL_KEYS.includes(key);
const bodyFocusByKey = (key) => BODY_FOCUSES.find((f) => f.key === key) || null;
const suggestedBodyFocus = (sex) =>
  sex === "feminino" || sex === "female" ? ["pernas", "gluteos"] : ["peito", "bracos"];

function goalRoles(goals) {
  const list = Array.isArray(goals) ? goals : [];
  const nonEmphasis = list.filter((g) => !isStrengtheningGoal(g));
  const principal = nonEmphasis.find(isPrincipalGoal) || null;
  const secondary = nonEmphasis.find((g) => g !== principal && isSecondaryGoal(g)) || null;
  const emphasis = list.find(isStrengtheningGoal) || null;
  return { principal, secondary, emphasis };
}
function normalizeGoals(goals) {
  const { principal, secondary, emphasis } = goalRoles(goals);
  return [principal, secondary, emphasis].filter(Boolean);
}
function normalizeBodyFocus(keys) {
  const clean = [...new Set((Array.isArray(keys) ? keys : []).filter((k) => BODY_FOCUS_KEYS.includes(k)))];
  if (clean.includes("equilibrado")) return ["equilibrado"];
  return clean.slice(0, 2);
}
function effectiveBodyFocus(keys, sex) {
  const normalized = normalizeBodyFocus(keys);
  return normalized.length ? normalized : suggestedBodyFocus(sex);
}
function bodyFocusMuscles(keys) {
  return [...new Set(normalizeBodyFocus(keys)
    .flatMap((k) => (bodyFocusByKey(k) || {}).muscles || []))];
}

module.exports = {
  GOALS, BODY_FOCUSES, METHODS, EXPERIENCES,
  PRINCIPAL_GOAL_KEYS, SECONDARY_GOAL_KEYS, STRENGTHENING_GOAL_KEYS,
  BODY_FOCUS_KEYS, INCOMPATIBLE_PAIRS, INCOMPATIBLE_MESSAGE,
  METHOD_BY_MAIN_GOAL, TRAINING_DAYS_PER_WEEK, SESSION_MINUTES, LEVELS,
  INTENSITIES, INTENSITY_DB, goalByKey, goalLabel, isPrincipalGoal,
  isSecondaryGoal, isStrengtheningGoal, bodyFocusByKey, suggestedBodyFocus,
  goalRoles, normalizeGoals, normalizeBodyFocus, effectiveBodyFocus, bodyFocusMuscles,
};
