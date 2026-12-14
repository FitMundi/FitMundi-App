// Catálogo atual: biblioteca, opções guiadas, semana, frases, relatórios.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const w = require("../backend/src/domain/workout");
const reports = require("../backend/src/domain/reports");
const catalog = require("../backend/src/config/catalog-data");

test("biblioteca 157 exercícios, 47 movimentos, 150 frases", () => {
  assert.equal(w.EXERCISES.length, 157);
  assert.equal(w.MOVEMENT_GROUPS.length, 47);
  assert.equal(catalog.MOTIVATIONAL_PHRASES.length, 150);
  assert.equal(catalog.GOALS.length, 23);
  assert.equal(w.library({ muscle: "Peito", equipment: "Barra" })
    .some((e) => e.name === "Supino reto com barra"), true);
  assert.equal(w.phraseForEntry(150), catalog.MOTIVATIONAL_PHRASES[0]);
});

test("opções guiadas: mesmo movimento, outro equipamento", () => {
  const options = w.guidedOptions("Supino reto com barra");
  assert.deepEqual(options.map((o) => o.label),
    ["Fazer com halteres", "Fazer na polia", "Fazer na máquina"]);
  assert.equal(w.mountedLabel("Supino reto com barra"), "Como montado · barra");
  assert.equal(w.validateExerciseSwap({ accountKind: "individual",
    fromName: "Supino reto com barra", toName: "Supino reto na polia" }).ok, true);
  assert.equal(w.validateExerciseSwap({ accountKind: "individual",
    fromName: "Supino reto com barra", toName: "Rosca direta" }).ok, false);
  assert.equal(w.validateExerciseSwap({ accountKind: "academia",
    fromName: "Supino reto com barra", toName: "Rosca direta" }).ok, true);
});

test("semana: método, foco, ênfase em todos os dias, volume por sessão", () => {
  const week = w.buildWeek({ sex: "feminino",
    goals: ["hipertrofia", "mobilidade", "fortalecer-joelho"],
    bodyFocus: ["pernas", "gluteos"], daysPerWeek: 5,
    experience: "intermediario", durationMin: 90 });
  assert.equal(week.method, "ABCDE");
  assert.equal(week.days.length, 5);
  for (const day of week.days)
    assert.ok(day.exercises.some((e) => e.emphasisGoal === "fortalecer-joelho"),
      `ênfase presente em ${day.label}`);
  assert.ok(week.days.some((d) => d.exercises.some((e) => e.bodyFocus)));
  const short = w.buildWeek({ sex: "masculino", goals: ["emagrecimento"],
    daysPerWeek: 2, experience: "iniciante", durationMin: 60 });
  assert.equal(short.method, "Full Body + Cardio");
  assert.ok(short.days[0].exercises.length < week.days[0].exercises.length + 2);
  assert.match(w.exerciseCountExplanation({ goals: ["hipertrofia"],
    experience: "intermediario", daysPerWeek: 5, durationMin: 90,
    exerciseCount: 7 }), /São 7 exercícios/);
});

test("calendário verde/vermelho e relatório todos x um aluno", () => {
  const cal = reports.calendarMonth({ year: 2026, month: 12,
    doneDates: ["2026-12-01"], plannedWeekdays: [2, 4], today: "2026-12-14" });
  assert.equal(cal.cells[0].color, "verde-claro");
  assert.ok(cal.missedCount > 0);
  const students = [
    { id: 1, full_name: "Aluna Exemplo", plan_type: "mensal", plan_frequency: "3x" },
    { id: 2, full_name: "Aluno Exemplo", plan_type: "anual", plan_frequency: "5x_sabado" },
  ];
  const all = reports.panelReport({ students,
    attendanceByStudent: { 1: [{ attended_on: "2026-12-01", source: "automatic_app" }] },
    sessionsByStudent: { 1: [{ finished_at: "2026-12-01T10:00:00Z",
      workout_name: "Treino A", intensity: "forte", total_weight_kg: 740 }] },
    from: "2026-12-01", to: "2026-12-14", today: "2026-12-14" });
  assert.equal(all.filter, "all_students");
  assert.equal(all.rows[0].attendedDays, 1);
  assert.equal(all.rows[0].automaticAttendance, 1);
  assert.ok(all.rows[0].missedDays > 0);
  assert.equal(all.rows[0].evolution[0].totalWeightKg, 740);
  const one = reports.panelReport({ students, studentId: 2,
    from: "2026-12-01", to: "2026-12-14", today: "2026-12-14" });
  assert.equal(one.filter, "single_student");
  assert.equal(one.rows.length, 1);
  assert.match(reports.reportCsv(all), /Dias frequentou/);
});
