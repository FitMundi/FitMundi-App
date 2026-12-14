// FitMundi — calendário da home e relatórios (aluno e painel).
// Calendário: verde claro = dia com treino feito; vermelho claro = dia
// previsto sem treino (passado); hoje/futuro neutro. Relatórios do painel:
// filtro todos os alunos OU um aluno pelo nome, período, dias previstos
// pela frequência do plano, frequentou/não foi, presença automática/manual,
// evolução (treinos, peso levantado, intensidade) e exportação CSV.
"use strict";
const { PLAN_FREQUENCIES, PLAN_TYPES } = require("../config/catalog-data");
const { totalWeightKg } = require("./rules");

const dayKey = (d) => new Date(d).toISOString().slice(0, 10);
function addDays(key, n) {
  const d = new Date(`${key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function calendarMonth({ year, month, doneDates = [], plannedWeekdays = [], today } = {}) {
  const done = new Set(doneDates.map(dayKey));
  const todayKey = today ? dayKey(today) : dayKey(new Date());
  const first = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = [];
  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(Date.UTC(year, month - 1, day));
    const key = date.toISOString().slice(0, 10);
    const planned = plannedWeekdays.includes(date.getUTCDay());
    const status = done.has(key) ? "done"
      : planned && key < todayKey ? "missed"
      : key === todayKey ? "today" : "neutral";
    cells.push({ date: key, day, weekday: date.getUTCDay(), planned, status,
      color: status === "done" ? "verde-claro"
        : status === "missed" ? "vermelho-claro" : "neutro" });
  }
  return { year, month, firstWeekday: first.getUTCDay(), cells,
    doneCount: cells.filter((c) => c.status === "done").length,
    missedCount: cells.filter((c) => c.status === "missed").length };
}

const planFrequency = (key) => PLAN_FREQUENCIES.find((p) => p.key === key) || null;
const planTypeLabel = (key) =>
  (PLAN_TYPES.find((p) => p.key === key) || {}).label || "Plano não informado";

// Dias previstos no período passado, pela frequência do plano do aluno.
function expectedDays({ from, to, perWeek, today } = {}) {
  const start = dayKey(from), end = dayKey(to);
  const todayKey = today ? dayKey(today) : dayKey(new Date());
  const last = end < todayKey ? end : todayKey;
  if (last < start || !perWeek) return 0;
  let count = 0;
  // Semana de referência seg–dom: distribui perWeek a partir de segunda.
  for (let key = start; key <= last; key = addDays(key, 1)) {
    const weekday = new Date(`${key}T12:00:00Z`).getUTCDay(); // 0 dom
    const mondayIndex = (weekday + 6) % 7; // 0 seg .. 6 dom
    const planned = perWeek >= 7 ? true
      : perWeek === 6 ? mondayIndex <= 5
      : perWeek === 5 ? mondayIndex <= 4
      : perWeek === 3 ? [0, 2, 4].includes(mondayIndex)
      : perWeek === 2 ? [0, 3].includes(mondayIndex)
      : mondayIndex < perWeek;
    if (planned) count++;
  }
  return count;
}

function studentReport({ student, attendance = [], sessions = [], from, to, today } = {}) {
  const fromKey = dayKey(from), toKey = dayKey(to);
  const inPeriod = (key) => key >= fromKey && key <= toKey;
  const att = attendance.filter((a) => inPeriod(dayKey(a.attended_on || a.date)));
  const doneDates = [...new Set(att.map((a) => dayKey(a.attended_on || a.date)))];
  const freq = planFrequency(student.plan_frequency || student.planFrequency);
  const perWeek = (freq && freq.perWeek) || student.training_days_per_week ||
    student.daysPerWeek || 3;
  const expected = expectedDays({ from, to, perWeek, today });
  const attended = doneDates.length;
  const missed = Math.max(0, expected - attended);
  const finished = sessions.filter((s) =>
    (s.finished_at || s.finishedAt) && inPeriod(dayKey(s.finished_at || s.finishedAt)));
  const weight = finished.reduce((sum, s) =>
    sum + (s.total_weight_kg ?? totalWeightKg(s.setLogs) ?? 0), 0);
  return {
    studentId: student.id, studentName: student.full_name || student.name,
    planType: planTypeLabel(student.plan_type || student.planType),
    planFrequency: freq ? freq.label : `${perWeek}x por semana`,
    period: { from: fromKey, to: toKey },
    expectedDays: expected, attendedDays: attended, missedDays: missed,
    attendanceRate: expected ? Math.round((attended / expected) * 100) : null,
    automaticAttendance: att.filter((a) => (a.source || "") === "automatic_app").length,
    manualAttendance: att.filter((a) => (a.source || "") !== "automatic_app").length,
    completedWorkouts: finished.length,
    totalWeightKg: Math.round(weight * 100) / 100,
    evolution: finished.map((s) => ({
      date: dayKey(s.finished_at || s.finishedAt),
      workoutName: s.workout_name || s.workoutName,
      durationSeconds: s.duration_seconds ?? s.durationSec ?? null,
      intensity: s.intensity || null,
      totalWeightKg: s.total_weight_kg ?? totalWeightKg(s.setLogs),
    })).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

// Filtro do painel: todos ou um aluno (busca por nome feita na API).
function panelReport({ students = [], attendanceByStudent = {}, sessionsByStudent = {},
                       studentId = null, from, to, today, includeEvolution = true } = {}) {
  const selected = studentId
    ? students.filter((s) => String(s.id) === String(studentId)) : students;
  const rows = selected.map((student) => {
    const report = studentReport({ student,
      attendance: attendanceByStudent[student.id] || [],
      sessions: sessionsByStudent[student.id] || [], from, to, today });
    if (!includeEvolution) delete report.evolution;
    return report;
  });
  const totals = rows.reduce((acc, r) => ({
    expectedDays: acc.expectedDays + r.expectedDays,
    attendedDays: acc.attendedDays + r.attendedDays,
    missedDays: acc.missedDays + r.missedDays,
    automaticAttendance: acc.automaticAttendance + r.automaticAttendance,
    manualAttendance: acc.manualAttendance + r.manualAttendance,
    completedWorkouts: acc.completedWorkouts + r.completedWorkouts,
    totalWeightKg: Math.round((acc.totalWeightKg + r.totalWeightKg) * 100) / 100,
  }), { expectedDays: 0, attendedDays: 0, missedDays: 0, automaticAttendance: 0,
        manualAttendance: 0, completedWorkouts: 0, totalWeightKg: 0 });
  return { filter: studentId ? "single_student" : "all_students",
           period: { from: dayKey(from), to: dayKey(to) }, rows, totals };
}

function reportCsv(report) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const header = ["Aluno", "Plano", "Frequência do plano", "Período",
    "Dias previstos", "Dias frequentou", "Dias não foi (faltas)",
    "Presença automática pelo app", "Presença manual", "Frequência %",
    "Treinos concluídos", "Peso levantado (kg)"];
  const lines = [header.map(esc).join(";")];
  for (const r of report.rows)
    lines.push([r.studentName, r.planType, r.planFrequency,
      `${r.period.from} a ${r.period.to}`, r.expectedDays, r.attendedDays,
      r.missedDays, r.automaticAttendance, r.manualAttendance,
      r.attendanceRate ?? "", r.completedWorkouts, r.totalWeightKg]
      .map(esc).join(";"));
  return lines.join("\n");
}

module.exports = { calendarMonth, expectedDays, studentReport, panelReport,
                   reportCsv, planFrequency, planTypeLabel, dayKey, addDays };
