// FitMundi API — Node puro, sem dependências, ligada ao Supabase via REST.
// Chave secreta só aqui no servidor (.env). Rotas em docs/api.md.
// Sem .env preenchido, /health responde e /health/database explica o que falta.
"use strict";
const http = require("node:http");
const { loadEnv } = require("./lib/env");
loadEnv();
const { createSupabaseClient } = require("./lib/supabase-rest");
const { createFitMundiService, ServiceError } = require("./services/fitmundi-service");
const rules = require("./domain/rules");
const workout = require("./domain/workout");
const G = require("./config/goals");
const { GOALS, BODY_FOCUSES, METHODS, SHARE_MODELS, SHARE_LAYOUTS,
        SHARE_POSITIONS, SHARE_FONTS, PLAN_TYPES, PLAN_FREQUENCIES } =
  require("./config/catalog-data");

const VERSION = "1.0.0-supabase";
let db = null, service = null, configError = null;
try {
  db = createSupabaseClient();
  service = createFitMundiService({ db });
  if (!db.validation.ok)
    configError = `Faltam no .env: ${db.validation.missing.join(", ")}`;
} catch (err) { configError = err.message; }

function send(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": process.env.CORS_ORIGIN || "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  });
  res.end(JSON.stringify(body));
}
function readJson(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on("end", () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch { resolve(null); }
    });
  });
}
const bearer = (req) => {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : null;
};
function requireService() {
  if (!service || configError) {
    const err = new ServiceError(
      `Banco ainda não vinculado: ${configError || "configuração incompleta"}. ` +
      "Preencha o .env (ver .env.example) e rode npm run testar-supabase.", 503,
      "database_not_configured");
    throw err;
  }
  return service;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname;
  const query = Object.fromEntries(url.searchParams.entries());
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});
    if (req.method === "GET" && path === "/health")
      return send(res, 200, { ok: true, service: "fitmundi-api", version: VERSION,
        databaseConfigured: !configError,
        ...(configError ? { databaseHint: configError } : {}) });
    if (req.method === "GET" && (path === "/health/database" || path === "/api/v1/health/database")) {
      if (!db) return send(res, 503, { ok: false, error: configError });
      const health = await db.healthCheck();
      return send(res, health.ok ? 200 : 503, health);
    }

    // Catálogo público (objetivos/foco/biblioteca/frases/compartilhamento)
    if (req.method === "GET" && path === "/api/v1/catalog")
      return send(res, 200, { goals: GOALS, bodyFocuses: BODY_FOCUSES,
        methods: METHODS, equipments: workout.EQUIPMENTS,
        muscleGroups: workout.MUSCLE_GROUPS,
        share: { models: SHARE_MODELS, layouts: SHARE_LAYOUTS,
                 positions: SHARE_POSITIONS, fonts: SHARE_FONTS },
        planTypes: PLAN_TYPES, planFrequencies: PLAN_FREQUENCIES,
        intensities: G.INTENSITIES });
    if (req.method === "GET" && path === "/api/v1/exercises")
      return send(res, 200, { exercises: workout.library(query) });
    if (req.method === "GET" && path === "/api/v1/exercises/guided-options") {
      const name = query.name || "";
      return send(res, 200, { name, mountedLabel: workout.mountedLabel(name),
        options: workout.guidedOptions(name) });
    }
    if (req.method === "GET" && path === "/api/v1/phrase")
      return send(res, 200, { phrase: workout.phraseForEntry(query.entry || 0),
        totalPhrases: workout.MOTIVATIONAL_PHRASES.length });
    if (req.method === "POST" && path === "/api/v1/goals/validate") {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: "JSON inválido." });
      const result = rules.validateGoals(body.goals);
      const focus = rules.validateBodyFocus(body.bodyFocus, body.sex);
      if (!result.ok) return send(res, 422, { error: result.error });
      if (!focus.ok) return send(res, 422, { error: focus.error });
      return send(res, 200, { ok: true, goals: result.goals, roles: result.roles,
        bodyFocus: focus.bodyFocus, method: rules.methodForGoals(body.goals) });
    }
    if (req.method === "POST" && path === "/api/v1/workouts/week") {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: "JSON inválido." });
      return send(res, 200, workout.buildWeek(body));
    }

    // Preços: logado vê só a própria modalidade; aluno cadastrado, nenhum.
    // Sem login (página de vendas), a modalidade vem da página.
    if (req.method === "GET" && path === "/api/v1/plans") {
      const token = bearer(req);
      if (token) {
        const auth = await requireService().authenticate(token);
        return send(res, 200, requireService().visiblePlans(auth));
      }
      const allowed = rules.visiblePriceModalities(query.modality || "");
      const { PLANS } = require("./config/plans");
      return send(res, 200, { modality: query.modality || null,
        plans: PLANS.filter((p) => allowed.includes(p.modality)) });
    }

    // Cadastro / login
    if (req.method === "POST" && path === "/api/v1/auth/register") {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: "JSON inválido." });
      return send(res, 201, await requireService().register(body));
    }
    if (req.method === "POST" && path === "/api/v1/auth/login") {
      const body = await readJson(req);
      return send(res, 200, await requireService().login(body || {}));
    }
    if (req.method === "POST" && path === "/api/v1/auth/student-login") {
      const body = await readJson(req);
      return send(res, 200, await requireService().studentLogin(body || {}));
    }

    // Daqui em diante: autenticado
    const svc = requireService();
    const auth = await svc.authenticate(bearer(req));
    const body = ["POST", "PATCH", "PUT"].includes(req.method)
      ? await readJson(req) : {};
    if (body === null) return send(res, 400, { error: "JSON inválido." });

    if (req.method === "GET" && path === "/api/v1/me")
      return send(res, 200, auth.public
        ? { account: auth.public }
        : { student: await svc.publicStudent(auth.user) });
    if (req.method === "PATCH" && path === "/api/v1/me/profile")
      return send(res, 200, await svc.updateProfile(auth, body));
    if (req.method === "POST" && path === "/api/v1/me/cref")
      return send(res, 200, await svc.updateCrefRequest(auth, body));
    if (req.method === "GET" && path === "/api/v1/me/week")
      return send(res, 200, await svc.myWeek(auth));
    if (req.method === "GET" && path === "/api/v1/me/calendar")
      return send(res, 200, await svc.calendar(auth, query));
    if (req.method === "POST" && path === "/api/v1/workouts/finish")
      return send(res, 201, await svc.finishWorkout(auth, body));
    if (req.method === "POST" && path === "/api/v1/share-cards")
      return send(res, 201, await svc.createShareCard(auth, body));

    // Painel Personal/Academia
    if (req.method === "GET" && path === "/api/v1/panel/students")
      return send(res, 200, await svc.listStudents(auth, query));
    if (req.method === "POST" && path === "/api/v1/panel/students")
      return send(res, 201, await svc.createStudent(auth, body));
    const studentMatch = path.match(/^\/api\/v1\/panel\/students\/([^/]+)$/);
    if (studentMatch && req.method === "GET")
      return send(res, 200, await svc.studentProfile(auth, studentMatch[1]));
    if (studentMatch && req.method === "PATCH")
      return send(res, 200, await svc.updateStudent(auth, studentMatch[1], body));
    if (req.method === "POST" && path === "/api/v1/panel/attendance")
      return send(res, 201, await svc.markAttendance(auth, body));
    if (req.method === "GET" && path === "/api/v1/panel/reports")
      return send(res, 200, await svc.panelReports(auth, {
        ...query, includeEvolution: query.includeEvolution !== "false" }));
    if (req.method === "POST" && path === "/api/v1/panel/reports")
      return send(res, 200, await svc.panelReports(auth, body));

    // Área do desenvolvedor (só proprietário)
    if (req.method === "GET" && path === "/api/v1/developer/users")
      return send(res, 200, await svc.developerUsers(auth, query));
    if (req.method === "POST" && path === "/api/v1/developer/grants")
      return send(res, 201, await svc.developerGrant(auth, body));
    const grantMatch = path.match(/^\/api\/v1\/developer\/grants\/([^/]+)\/revoke$/);
    if (grantMatch && req.method === "POST")
      return send(res, 200, await svc.developerRevokeGrant(auth, grantMatch[1]));
    if (req.method === "POST" && path === "/api/v1/developer/cref/review")
      return send(res, 200, await svc.developerReviewCref(auth, body));

    // Webhooks: validar assinatura do provedor escolhido antes de ativar.
    // NUNCA armazenar número de cartão ou CVV.
    if (req.method === "POST" && path.startsWith("/api/v1/webhooks/"))
      return send(res, 501, { error: "Webhook a ligar com o gateway/plataforma escolhidos (assinatura + idempotência)." });

    return send(res, 404, { error: "Rota não encontrada." });
  } catch (err) {
    const status = err.status || (err.name === "SupabaseError" ? 502 : 500);
    return send(res, status, {
      error: err.message || "Erro inesperado.",
      ...(err.code ? { code: err.code } : {}),
      ...(err.hint ? { hint: err.hint } : {}),
    });
  }
});

const port = Number(process.env.PORT || 3000);
if (require.main === module)
  server.listen(port, () => console.log(
    `FitMundi API em http://localhost:${port} ` +
    (configError ? `(banco não vinculado: ${configError})` : "(Supabase configurado)")));

module.exports = server;
