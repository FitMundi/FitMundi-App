// FitMundi — objetivos, fortalecimentos, métodos e intensidade.
"use strict";

const GOALS = [
  "emagrecimento", "definicao", "hipertrofia", "ganho_de_massa",
  "recomposicao", "forca", "resistencia", "condicionamento",
];

// Fortalecimentos/ênfases — disponíveis para ambos os sexos.
const STRENGTHENING_GOALS = [
  "ombro", "joelho", "costas", "quadril",
  "tornozelo", "core_lombar", "punho_cotovelo",
];

const MAX_GOALS = 3; // o 1º define o método; os demais adaptam

// Pares que não podem coexistir (ordem não importa).
const INCOMPATIBLE_PAIRS = [
  ["emagrecimento", "ganho_de_massa"],
  ["definicao", "ganho_de_massa"],
  ["emagrecimento", "hipertrofia"],
];
const INCOMPATIBLE_MESSAGE =
  "Esses objetivos não podem ser juntos, tem que ser um de cada vez";

// Método pelo objetivo principal. Combinar com dias/semana (2–6),
// nível (tempo de treino) e duração da sessão (60/90/120 min).
const METHOD_BY_MAIN_GOAL = {
  emagrecimento: "full_body_cardio",
  definicao: "abcd",
  recomposicao: "upper_lower",
  hipertrofia: "abcde",
  ganho_de_massa: "abc",
  forca: "push_pull_legs",
  // qualquer fortalecimento como principal:
  _strengthening: "frequencia_2_enfase",
};

const TRAINING_DAYS_PER_WEEK = [2, 3, 4, 5, 6];
const SESSION_MINUTES = [60, 90, 120];
const LEVELS = ["iniciante", "intermediario", "avancado"];

// Intensidade obrigatória ao finalizar (único campo obrigatório).
const INTENSITIES = [
  "muito_leve", "leve", "moderada", "forte", "muito_forte", "maxima",
];

// 8 modelos de compartilhamento (sem exercícios/intensidade/objetivo/método).
const SHARE_TEMPLATES = [
  "classico_escuro", "claro_minimalista", "foto_destaque", "esportivo",
  "story_vertical", "foto_inteira_vidro_branco",
  "de_hoje_ta_pago", "um_por_cento_melhor_que_ontem",
];

module.exports = {
  GOALS, STRENGTHENING_GOALS, MAX_GOALS, INCOMPATIBLE_PAIRS,
  INCOMPATIBLE_MESSAGE, METHOD_BY_MAIN_GOAL, TRAINING_DAYS_PER_WEEK,
  SESSION_MINUTES, LEVELS, INTENSITIES, SHARE_TEMPLATES,
};
