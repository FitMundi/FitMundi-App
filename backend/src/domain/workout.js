// FitMundi — biblioteca, opções guiadas e geração da semana.
// Individual/aluno cadastrado: treino pronto; embaixo de cada exercício só
// opções do MESMO movimento em outro equipamento (supino reto na barra →
// fazer com halteres / na polia / na máquina), mantendo séries/reps/descanso.
// Personal/Academia: biblioteca completa e troca livre no montador.
"use strict";
const { EXERCISES, MOVEMENT_GROUPS, EQUIPMENTS, STANDARD_TEMPLATES,
        MOTIVATIONAL_PHRASES } = require("../config/catalog-data");
const G = require("../config/goals");
const { methodForGoals, workoutSwapMode } = require("./rules");

const exerciseByName = (name) => EXERCISES.find((e) => e.name === name) || null;
const movementOf = (name) =>
  MOVEMENT_GROUPS.find((g) => g.exercises.includes(name)) || null;
const MUSCLE_GROUPS = [...new Set(EXERCISES.map((e) => e.muscle))];

function library({ muscle, equipment, search } = {}) {
  const q = String(search || "").trim().toLowerCase();
  return EXERCISES.filter((e) =>
    (!muscle || e.muscle === muscle) &&
    (!equipment || e.equipment === equipment) &&
    (!q || e.name.toLowerCase().includes(q)))
    .map((e) => ({ ...e, movement: (movementOf(e.name) || {}).movement || null }));
}

const GUIDED_LABEL = {
  "Barra": "Fazer com barra", "Halter": "Fazer com halteres",
  "Polia/cabo": "Fazer na polia", "Máquina": "Fazer na máquina",
  "Peso corporal": "Fazer sem carga", "Elástico": "Fazer com elástico",
  "Kettlebell": "Fazer com kettlebell",
};
function guidedOptions(name) {
  const group = movementOf(name);
  if (!group) return [];
  const seen = new Set(); const options = [];
  for (const otherName of group.exercises) {
    if (otherName === name) continue;
    const exercise = exerciseByName(otherName);
    if (!exercise || seen.has(exercise.equipment)) continue;
    seen.add(exercise.equipment);
    options.push({ exercise, label: GUIDED_LABEL[exercise.equipment],
                   movement: group.movement });
  }
  return options;
}
function mountedLabel(name) {
  const ex = exerciseByName(name);
  if (!ex) return "Como montado";
  const eq = ex.equipment === "Polia/cabo" ? "polia" : ex.equipment.toLowerCase();
  return `Como montado · ${eq}`;
}
// Troca válida? Individual: só mesmo movimento. Painel: livre.
function validateExerciseSwap({ accountKind, fromName, toName }) {
  const from = exerciseByName(fromName), to = exerciseByName(toName);
  if (!from || !to) return { ok: false, error: "Exercício não encontrado na biblioteca." };
  if (workoutSwapMode(accountKind) === "free") return { ok: true, mode: "free" };
  const group = movementOf(fromName);
  if (!group || !group.exercises.includes(toName))
    return { ok: false, error: "No treino pronto, só dá para trocar pelo mesmo movimento em outro equipamento (ex.: supino reto na barra → halteres, polia ou máquina)." };
  return { ok: true, mode: "guided_same_movement", movement: group.movement };
}

const SPLITS = {
  "Full Body": [
    { label: "Full Body A", focus: "Corpo inteiro", muscles: ["Pernas", "Peito", "Costas", "Ombros", "Core"] },
    { label: "Full Body B", focus: "Corpo inteiro", muscles: ["Glúteos", "Costas", "Peito", "Bíceps", "Tríceps", "Core"] },
    { label: "Full Body C", focus: "Corpo inteiro", muscles: ["Pernas", "Ombros", "Costas", "Peito", "Panturrilha", "Core"] },
  ],
  "Full Body + Cardio": [
    { label: "Full Body A + Cardio", focus: "Corpo inteiro e cardio", muscles: ["Pernas", "Peito", "Costas", "Core", "Cardio"] },
    { label: "Full Body B + Cardio", focus: "Corpo inteiro e cardio", muscles: ["Glúteos", "Costas", "Ombros", "Tríceps", "Cardio"] },
    { label: "Full Body C + Cardio", focus: "Corpo inteiro e cardio", muscles: ["Pernas", "Peito", "Bíceps", "Core", "Cardio"] },
  ],
  ABC: [
    { label: "Treino A · Peito, ombros e tríceps", focus: "Empurrar", muscles: ["Peito", "Ombros", "Tríceps"] },
    { label: "Treino B · Costas e bíceps", focus: "Puxar", muscles: ["Costas", "Bíceps", "Antebraço"] },
    { label: "Treino C · Pernas e glúteos", focus: "Pernas", muscles: ["Pernas", "Glúteos", "Panturrilha", "Core"] },
  ],
  ABCD: [
    { label: "Treino A · Peito e tríceps", focus: "Peito e tríceps", muscles: ["Peito", "Tríceps"] },
    { label: "Treino B · Costas e bíceps", focus: "Costas e bíceps", muscles: ["Costas", "Bíceps"] },
    { label: "Treino C · Pernas e glúteos", focus: "Pernas e glúteos", muscles: ["Pernas", "Glúteos", "Panturrilha"] },
    { label: "Treino D · Ombros e core", focus: "Ombros e core", muscles: ["Ombros", "Core", "Antebraço"] },
  ],
  ABCDE: [
    { label: "Treino A · Peito", focus: "Peito", muscles: ["Peito", "Tríceps"] },
    { label: "Treino B · Costas", focus: "Costas", muscles: ["Costas", "Bíceps"] },
    { label: "Treino C · Pernas", focus: "Pernas", muscles: ["Pernas", "Panturrilha"] },
    { label: "Treino D · Ombros", focus: "Ombros", muscles: ["Ombros", "Antebraço"] },
    { label: "Treino E · Glúteos e braços", focus: "Glúteos e braços", muscles: ["Glúteos", "Bíceps", "Tríceps", "Core"] },
  ],
  "Upper / Lower": [
    { label: "Upper A · Parte superior", focus: "Superior", muscles: ["Peito", "Costas", "Ombros", "Tríceps"] },
    { label: "Lower A · Parte inferior", focus: "Inferior", muscles: ["Pernas", "Glúteos", "Panturrilha"] },
    { label: "Upper B · Parte superior", focus: "Superior", muscles: ["Costas", "Peito", "Bíceps", "Ombros"] },
    { label: "Lower B · Parte inferior", focus: "Inferior", muscles: ["Glúteos", "Pernas", "Core"] },
  ],
  "Push / Pull / Legs": [
    { label: "Push · Empurrar", focus: "Peito, ombros e tríceps", muscles: ["Peito", "Ombros", "Tríceps"] },
    { label: "Pull · Puxar", focus: "Costas e bíceps", muscles: ["Costas", "Bíceps", "Antebraço"] },
    { label: "Legs · Pernas", focus: "Pernas e glúteos", muscles: ["Pernas", "Glúteos", "Panturrilha", "Core"] },
  ],
  "Frequência 2 + Ênfase": [
    { label: "Treino A · Superior", focus: "Parte superior", muscles: ["Peito", "Costas", "Ombros"] },
    { label: "Treino B · Inferior", focus: "Parte inferior", muscles: ["Pernas", "Glúteos", "Core"] },
    { label: "Treino C · Superior 2", focus: "Parte superior", muscles: ["Costas", "Peito", "Bíceps", "Tríceps"] },
    { label: "Treino D · Ombros, braços e core", focus: "Complementar", muscles: ["Ombros", "Core", "Panturrilha", "Antebraço"] },
  ],
};
const EMPHASIS_EXERCISES = {
  "fortalecer-ombro": ["Face pull", "Rotação externa na polia"],
  "fortalecer-joelho": ["Cadeira extensora", "Agachamento goblet"],
  "fortalecer-costas": ["Remada cavalinho", "Encolhimento com halteres"],
  "fortalecer-quadril": ["Cadeira abdutora", "Ponte de glúteos"],
  "fortalecer-tornozelo": ["Panturrilha em pé", "Panturrilha sentado"],
  "fortalecer-core": ["Prancha abdominal", "Abdominal infra"],
  "fortalecer-punho-cotovelo": ["Rosca inversa", "Extensão de punho"],
};
const SECONDARY_BLOCK = {
  mobilidade: ["Mobilidade de quadril 90/90", "Mobilidade torácica"],
  postura: ["Retração escapular na polia", "Dead bug"],
  equilibrio: ["Equilíbrio em um pé só", "Avanço com pausa e equilíbrio"],
  flexibilidade: ["Alongamento de posteriores", "Alongamento de peitoral na parede"],
};

// Gera a semana: método pelo principal; secundário ajusta; foco do corpo
// com volume extra identificado; ênfase leve em TODOS os dias; quantidade
// por objetivo/nível/dias/duração (1h=4, 1h30=6, 2h=7 exercícios base).
function buildWeek(profile = {}) {
  const goals = G.normalizeGoals(profile.goals || []);
  const method = profile.method || methodForGoals(goals);
  const split = SPLITS[method] || SPLITS["Full Body"];
  const daysPerWeek = Math.min(6, Math.max(2, Number(profile.daysPerWeek) || 3));
  const durationMin = [60, 90, 120].includes(Number(profile.durationMin))
    ? Number(profile.durationMin) : 60;
  const experience = profile.experience || "iniciante";
  const { principal, secondary, emphasis } = G.goalRoles(goals);
  const mainGoal = principal || "";
  const has = (g) => principal === g || secondary === g;
  const perDay = durationMin >= 120 ? 7 : durationMin >= 90 ? 6 : 4;
  const sets = (mainGoal === "sair-sedentarismo" || mainGoal === "manutencao")
    ? 3 : experience === "avancado" ? 4 : 3;
  const reps = mainGoal === "forca" ? "5-6"
    : mainGoal === "performance" ? "6-10"
    : has("forca") && (has("emagrecimento") || has("condicionamento")) ? "10-15"
    : secondary === "resistencia" && mainGoal !== "forca" ? "15-20"
    : mainGoal === "emagrecimento" || mainGoal === "resistencia" ? "15-20"
    : mainGoal === "hipertrofia" || mainGoal === "ganho-massa" || secondary === "hipertrofia" ? "8-12"
    : "10-15";
  const restSec = mainGoal === "forca" ? 120
    : mainGoal === "performance" ? 90
    : has("forca") ? 75
    : mainGoal === "emagrecimento" || mainGoal === "resistencia" || secondary === "resistencia" ? 45
    : 60;
  const focusKeys = G.effectiveBodyFocus(profile.bodyFocus, profile.sex)
    .filter((k) => k !== "equilibrado");
  const focusMuscles = G.bodyFocusMuscles(focusKeys);
  const focusDayIndexes = split.map((d, i) =>
    d.muscles.some((m) => focusMuscles.includes(m)) ? i : -1).filter((i) => i >= 0);
  const sequence = [];
  if (daysPerWeek < split.length && focusDayIndexes.length) {
    sequence.push(...split.map((_, i) => i)
      .sort((a, b) => (focusDayIndexes.includes(a) ? 0 : 1) -
        (focusDayIndexes.includes(b) ? 0 : 1) || a - b)
      .slice(0, daysPerWeek));
  } else {
    for (let i = 0; i < Math.min(daysPerWeek, split.length); i++) sequence.push(i);
    const repeatFrom = focusDayIndexes.length ? focusDayIndexes : split.map((_, i) => i);
    for (let i = split.length; i < daysPerWeek; i++)
      sequence.push(repeatFrom[(i - split.length) % repeatFrom.length]);
  }
  const pref = profile.equipmentPreference || [];
  const days = [];
  for (let i = 0; i < daysPerWeek; i++) {
    const base = split[sequence[i] ?? i % split.length];
    const groups = base.muscles.map((m) => {
      const list = EXERCISES.filter((e) => e.muscle === m);
      return pref.length ? [...list].sort((a, b) =>
        (pref.includes(a.equipment) ? 0 : 1) - (pref.includes(b.equipment) ? 0 : 1)) : list;
    });
    const picked = []; const seen = new Set();
    for (let round = 0; round < 6 && picked.length < perDay; round++) {
      for (const g of groups) {
        if (picked.length >= perDay) break;
        const ex = g[(round + Math.floor(i / split.length)) % Math.max(1, g.length)];
        if (ex && round < g.length && !seen.has(ex.name)) { picked.push(ex); seen.add(ex.name); }
      }
    }
    // Volume extra do foco: troca o último fora do foco por um do foco.
    let focusTagName = null, focusTagKey = null;
    const dayFocusMuscles = base.muscles.filter((m) => focusMuscles.includes(m));
    if (dayFocusMuscles.length) {
      const focusKeyFor = (muscle) =>
        focusKeys.find((k) => ((G.bodyFocusByKey(k) || {}).muscles || []).includes(muscle)) || null;
      const target = durationMin >= 120 ? 3 : 2;
      const focusPicked = picked.filter((e) => dayFocusMuscles.includes(e.muscle));
      if (focusPicked.length >= target) {
        const tagged = focusPicked[focusPicked.length - 1];
        focusTagName = tagged.name; focusTagKey = focusKeyFor(tagged.muscle);
      } else {
        const extra = EXERCISES.find((e) =>
          dayFocusMuscles.includes(e.muscle) && !seen.has(e.name));
        if (extra) {
          let replaceIdx = -1;
          for (let idx = picked.length - 1; idx > 0; idx--)
            if (!dayFocusMuscles.includes(picked[idx].muscle) && picked[idx].muscle !== "Cardio") { replaceIdx = idx; break; }
          if (replaceIdx >= 0) {
            seen.delete(picked[replaceIdx].name);
            picked[replaceIdx] = extra; seen.add(extra.name);
            focusTagName = extra.name; focusTagKey = focusKeyFor(extra.muscle);
          }
        }
      }
    }
    const exercises = picked.map((ex, idx) => {
      const strengthMain = has("forca") && mainGoal !== "forca" && idx === 0 && ex.muscle !== "Cardio";
      return {
        name: ex.name, muscle: ex.muscle, equipment: ex.equipment,
        movement: (movementOf(ex.name) || {}).movement || null,
        sets: ex.muscle === "Cardio" ? 1 : strengthMain ? Math.max(sets, 4) : sets,
        reps: ex.muscle === "Cardio" ? "15 min"
          : ex.name === "Prancha abdominal" ? "30-45s" : strengthMain ? "5-6" : reps,
        restSec: ex.muscle === "Cardio" ? 0 : strengthMain ? 120 : restSec,
        tip: ex.name === focusTagName && focusTagKey
          ? `${ex.tip} Volume extra do seu foco do corpo (${(G.bodyFocusByKey(focusTagKey) || {}).label?.toLowerCase() || focusTagKey}), dentro do objetivo do treino.`
          : ex.tip,
        ...(ex.name === focusTagName && focusTagKey ? { bodyFocus: focusTagKey } : {}),
        guidedOptions: guidedOptions(ex.name).map((o) => ({
          label: o.label, name: o.exercise.name, equipment: o.exercise.equipment,
        })),
      };
    });
    // Ênfase de fortalecimento em todos os dias, leve e controlada.
    if (emphasis) {
      const names = EMPHASIS_EXERCISES[emphasis] || [];
      let already = false;
      exercises.forEach((e, idx) => {
        if (!names.includes(e.name)) return;
        exercises[idx] = { ...e, sets: 2, reps: e.name === "Prancha abdominal" ? "30-45s" : "12-15",
          restSec: 45, emphasisGoal: emphasis,
          tip: `${exerciseByName(e.name)?.tip || e.tip} Ênfase de fortalecimento: carga leve e controlada, sem forçar a região; pare se houver dor.` };
        already = true;
      });
      if (!already) {
        const ex = exerciseByName(names[i % Math.max(1, names.length)]);
        if (ex && !exercises.some((e) => e.name === ex.name))
          exercises.splice(Math.min(1, exercises.length), 0, {
            name: ex.name, muscle: ex.muscle, equipment: ex.equipment,
            movement: (movementOf(ex.name) || {}).movement || null,
            sets: 2, reps: ex.name === "Prancha abdominal" ? "30-45s" : "12-15",
            restSec: 45, emphasisGoal: emphasis,
            tip: `${ex.tip} Ênfase de fortalecimento: carga leve e controlada, sem forçar a região; pare se houver dor.`,
            guidedOptions: guidedOptions(ex.name).map((o) => ({
              label: o.label, name: o.exercise.name, equipment: o.exercise.equipment })),
          });
      }
    }
    if (secondary && SECONDARY_BLOCK[secondary]) {
      const ex = exerciseByName(SECONDARY_BLOCK[secondary][i % 2]);
      if (ex && !exercises.some((e) => e.name === ex.name)) {
        const block = { name: ex.name, muscle: ex.muscle, equipment: ex.equipment,
          movement: (movementOf(ex.name) || {}).movement || null,
          sets: 2, reps: "10-12", restSec: 30, secondaryGoal: secondary,
          tip: `${ex.tip} Objetivo secundário: ${G.goalLabel(secondary).toLowerCase()} — movimento controlado, sem dor.`,
          guidedOptions: [] };
        if (secondary === "flexibilidade") exercises.push(block);
        else exercises.splice(Math.min(1, exercises.length), 0, block);
      }
    }
    if ((has("emagrecimento") || has("condicionamento") || secondary === "definicao") &&
        !exercises.some((e) => e.muscle === "Cardio"))
      exercises.push({ name: "Esteira inclinada", muscle: "Cardio", equipment: "Máquina",
        movement: null, sets: 1, reps: "12 min", restSec: 0,
        tip: "Finalizador de cardio para gastar mais energia na semana.", guidedOptions: [] });
    days.push({ label: base.label, focus: base.focus, method, exercises,
      ...(emphasis ? { emphasisGoals: [emphasis] } : {}) });
  }
  return { method, goals, bodyFocus: G.effectiveBodyFocus(profile.bodyFocus, profile.sex),
           daysPerWeek, durationMin, experience, days };
}

function exerciseCountExplanation({ goals, experience, daysPerWeek, durationMin, exerciseCount, managed } = {}) {
  const { principal, secondary, emphasis } = G.goalRoles(goals || []);
  const session = durationMin === 60 ? "1h" : durationMin === 90 ? "1h30" : "2h";
  const goalText = principal ? G.goalLabel(principal).toLowerCase()
    : "fortalecimento com os outros grupos treinando normalmente";
  const who = managed ? "seu profissional montou este treino para você"
    : "este treino foi montado para você";
  let text = `São ${exerciseCount} exercícios porque ${who} pensando em ${goalText}, nível ${experience || "iniciante"}, ${daysPerWeek}x por semana e sessões de ${session}. ` +
    "Volume é exercícios × séries distribuídos na semana: encher um dia só derruba o rendimento e atrasa a recuperação; a quantidade muda com objetivo, nível, dias e tempo de sessão.";
  if (secondary) text += ` O objetivo secundário (${G.goalLabel(secondary).toLowerCase()}) já está incluído nessa conta.`;
  if (emphasis) text += ` A ênfase de fortalecimento entra dentro do treino, leve e controlada.`;
  return text;
}

const templateWeek = (key) => {
  const t = STANDARD_TEMPLATES.find((x) => x.key === key);
  return t ? buildWeek(t.profile) : null;
};
// 150 frases: uma a cada entrada, alternando.
const phraseForEntry = (entryCount) =>
  MOTIVATIONAL_PHRASES[Math.abs(Number(entryCount) || 0) % MOTIVATIONAL_PHRASES.length];

module.exports = {
  EXERCISES, MOVEMENT_GROUPS, EQUIPMENTS, MUSCLE_GROUPS, STANDARD_TEMPLATES,
  exerciseByName, movementOf, library, guidedOptions, mountedLabel,
  validateExerciseSwap, buildWeek, exerciseCountExplanation, templateWeek,
  phraseForEntry, MOTIVATIONAL_PHRASES,
};
