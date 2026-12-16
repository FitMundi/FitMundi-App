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
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  });
  res.end(JSON.stringify(body));
}
function readRaw(req, limit = 1e6) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > limit) req.destroy(); });
    req.on("end", () => resolve(data));
  });
}
async function readJson(req, limit = 1e6) {
  const data = await readRaw(req, limit);
  try { return data ? JSON.parse(data) : {}; } catch { return null; }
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
    // Esqueci minha senha: e-mail com link seguro (Supabase Auth).
    // Resposta sempre igual, exista ou não a conta.
    if (req.method === "POST" &&
        (path === "/api/v1/auth/forgot-password" ||
         path === "/api/v1/auth/password-reset/request")) {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: "JSON inválido." });
      return send(res, 200, await requireService().requestPasswordReset(body));
    }
    // Concluir redefinição: token de recovery do link (#access_token no
    // site) no Authorization ou no corpo + nova senha.
    if (req.method === "POST" &&
        (path === "/api/v1/auth/reset-password" ||
         path === "/api/v1/auth/password-reset/complete")) {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: "JSON inválido." });
      return send(res, 200, await requireService().completePasswordReset(
        { ...body, accessToken: body.accessToken || bearer(req) }));
    }
    // Renovação de sessão por refresh token (conta e aluno cadastrado)
    if (req.method === "POST" && path === "/api/v1/auth/refresh") {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: "JSON inválido." });
      return send(res, 200, await requireService().refreshSession(body));
    }

    // Webhooks de pagamento/venda: sem login, com assinatura HMAC.
    // Preparado; sem segredo no .env responde 501 (conta/link do dono).
    const webhookMatch = path.match(/^\/api\/v1\/webhooks\/([^/]+)$/);
    if (req.method === "POST" && webhookMatch) {
      const rawBody = await readRaw(req);
      let body = null;
      try { body = rawBody ? JSON.parse(rawBody) : {}; } catch { body = null; }
      if (body === null) return send(res, 400, { error: "JSON inválido." });
      return send(res, 200, await requireService().handleWebhook(
        webhookMatch[1], { headers: req.headers, rawBody, body }));
    }

    // Daqui em diante: autenticado
    const svc = requireService();
    const auth = await svc.authenticate(bearer(req));
    const body = ["POST", "PATCH", "PUT", "DELETE"].includes(req.method)
      ? await readJson(req, path === "/api/v1/share-cards/photo" ? 12e6 : 1e6)
      : {};
    if (body === null) return send(res, 400, { error: "JSON inválido." });

    if (req.method === "GET" && path === "/api/v1/me")
      return send(res, 200, auth.public
        ? { account: auth.public }
        : { student: await svc.publicStudent(auth.user) });
    if (req.method === "PATCH" && path === "/api/v1/me/profile")
      return send(res, 200, await svc.updateProfile(auth, body));
    // Perfil > Trocar senha (logado, com senha atual ou código por e-mail)
    if (req.method === "POST" && path === "/api/v1/me/change-password")
      return send(res, 200, await svc.changePassword(auth, body, bearer(req)));
    if (req.method === "POST" &&
        path === "/api/v1/me/password/reauthenticate")
      return send(res, 200,
        await svc.requestPasswordReauthentication(auth, bearer(req)));
    if (req.method === "POST" && path === "/api/v1/me/cref")
      return send(res, 200, await svc.updateCrefRequest(auth, body));
    if (req.method === "GET" && path === "/api/v1/me/week")
      return send(res, 200, await svc.myWeek(auth));
    if (req.method === "GET" && path === "/api/v1/me/calendar")
      return send(res, 200, await svc.calendar(auth, query));
    if (req.method === "POST" && path === "/api/v1/workouts/finish")
      return send(res, 201, await svc.finishWorkout(auth, body));
    // Treino em andamento salvo no banco (bloquear/recarregar não perde)
    if (["POST", "PUT", "PATCH"].includes(req.method) &&
        path === "/api/v1/workouts/progress")
      return send(res, 200, await svc.saveWorkoutProgress(auth, body));
    if (req.method === "GET" && path === "/api/v1/workouts/progress")
      return send(res, 200, await svc.getWorkoutProgress(auth));
    if (req.method === "DELETE" && path === "/api/v1/workouts/progress")
      return send(res, 200, await svc.discardWorkoutProgress(auth));
    if (req.method === "POST" && path === "/api/v1/workouts/progress/finish")
      return send(res, 201, await svc.finishWorkout(auth, body));
    // Histórico detalhado individual
    if (req.method === "GET" && path === "/api/v1/me/history")
      return send(res, 200, await svc.myHistory(auth, query));
    const historyMatch = path.match(/^\/api\/v1\/me\/history\/([^/]+)$/);
    if (historyMatch && req.method === "GET")
      return send(res, 200, await svc.mySession(auth, historyMatch[1]));
    // Cartão de compartilhamento + foto no Storage
    if (req.method === "POST" && path === "/api/v1/share-cards/photo")
      return send(res, 201, await svc.uploadSharePhoto(auth, body));
    if (req.method === "POST" && path === "/api/v1/share-cards")
      return send(res, 201, await svc.createShareCard(auth, body));
    if (req.method === "GET" && path === "/api/v1/share-cards")
      return send(res, 200, await svc.listShareCards(auth, query));
    const cardMatch = path.match(/^\/api\/v1\/share-cards\/([^/]+)$/);
    if (cardMatch && req.method === "GET")
      return send(res, 200, await svc.getShareCard(auth, cardMatch[1]));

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
    // Montagem/atribuição de treino do painel, salva no banco
    if (req.method === "GET" && path === "/api/v1/panel/templates")
      return send(res, 200, await svc.panelStandardTemplates(auth));
    if (req.method === "GET" && path === "/api/v1/panel/workouts")
      return send(res, 200, await svc.panelListWorkouts(auth, query));
    if (req.method === "POST" && path === "/api/v1/panel/workouts")
      return send(res, 201, await svc.panelCreateWorkout(auth, body));
    const assignMatch = path.match(
      /^\/api\/v1\/panel\/workouts\/([^/]+)\/assign$/);
    if (assignMatch && req.method === "POST")
      return send(res, 200,
        await svc.panelAssignWorkout(auth, assignMatch[1], body));
    const workoutMatch = path.match(/^\/api\/v1\/panel\/workouts\/([^/]+)$/);
    if (workoutMatch && req.method === "GET")
      return send(res, 200, await svc.panelGetWorkout(auth, workoutMatch[1]));
    if (workoutMatch && req.method === "PATCH")
      return send(res, 200,
        await svc.panelUpdateWorkout(auth, workoutMatch[1], body));
    if (workoutMatch && req.method === "DELETE")
      return send(res, 200,
        await svc.panelArchiveWorkout(auth, workoutMatch[1]));
    const studentWorkoutsMatch = path.match(
      /^\/api\/v1\/panel\/students\/([^/]+)\/workouts$/);
    if (studentWorkoutsMatch && req.method === "GET")
      return send(res, 200,
        await svc.panelStudentWorkouts(auth, studentWorkoutsMatch[1]));
    const studentHistoryMatch = path.match(
      /^\/api\/v1\/panel\/students\/([^/]+)\/history$/);
    if (studentHistoryMatch && req.method === "GET")
      return send(res, 200, await svc.panelStudentHistory(
        auth, studentHistoryMatch[1], query));
    const applyTemplateMatch = path.match(
      /^\/api\/v1\/panel\/students\/([^/]+)\/apply-template$/);
    if (applyTemplateMatch && req.method === "POST")
      return send(res, 201, await svc.panelApplyStandardTemplate(
        auth, applyTemplateMatch[1], body));
    const generateWeekMatch = path.match(
      /^\/api\/v1\/panel\/students\/([^/]+)\/generate-week$/);
    if (generateWeekMatch && req.method === "POST")
      return send(res, 201,
        await svc.panelGenerateStudentWeek(auth, generateWeekMatch[1]));
    if (req.method === "GET" && path === "/api/v1/panel/reports")
      return send(res, 200, await svc.panelReports(auth, {
        ...query, includeEvolution: query.includeEvolution !== "false" }));
    if (req.method === "POST" && path === "/api/v1/panel/reports")
      return send(res, 200, await svc.panelReports(auth, body));

    // Área do desenvolvedor (só proprietário)
    if (req.method === "GET" && path === "/api/v1/developer/registrations")
      return send(res, 200, await svc.developerRegistrations(auth, query));
    if (req.method === "POST" && path === "/api/v1/developer/registrations/review")
      return send(res, 200, await svc.developerReviewRegistration(auth, body));
    if (req.method === "GET" && path === "/api/v1/developer/users")
      return send(res, 200, await svc.developerUsers(auth, query));
    if (req.method === "POST" && path === "/api/v1/developer/grants")
      return send(res, 201, await svc.developerGrant(auth, body));
    const grantMatch = path.match(/^\/api\/v1\/developer\/grants\/([^/]+)\/revoke$/);
    if (grantMatch && req.method === "POST")
      return send(res, 200, await svc.developerRevokeGrant(auth, grantMatch[1]));
    if (req.method === "POST" && path === "/api/v1/developer/cref/review")
      return send(res, 200, await svc.developerReviewCref(auth, body));
    // Aviso de cadastro novo: push no celular do desenvolvedor + e-mail
    if (req.method === "GET" && path === "/api/v1/developer/push/public-key")
      return send(res, 200, svc.developerPushPublicKey(auth));
    if (req.method === "POST" && path === "/api/v1/developer/push/subscriptions")
      return send(res, 201, await svc.subscribeDeveloperPush(auth, body));
    if (req.method === "DELETE" && path === "/api/v1/developer/push/subscriptions")
      return send(res, 200, await svc.unsubscribeDeveloperPush(auth, body));
    if (req.method === "GET" && path === "/api/v1/developer/notifications/status")
      return send(res, 200, await svc.developerNotificationStatus(auth));
    if (req.method === "POST" && path === "/api/v1/developer/notifications/test")
      return send(res, 200, await svc.developerTestNotification(auth));

    // Webhooks POST são tratados antes da autenticação (assinatura HMAC
    // + idempotência). NUNCA armazenar número de cartão ou CVV.

    return send(res, 404, { error: "Rota não encontrada." });
  } catch (err) {
    // Rede de segurança: token vencido nunca vaza o erro cru do Supabase
    // ("invalid JWT: ... token is expired") p/ a tela. Vira o contrato
    // 401 session_expired: o site renova pelo refresh e repete a mesma
    // requisição uma vez (finalizar treino é idempotente, não duplica).
    const expiredJwt =
      /invalid JWT|token is expired|JWT expired/i.test(err.message || "");
    const status = expiredJwt ? 401
      : err.status || (err.name === "SupabaseError" ? 502 : 500);
    return send(res, status, {
      error: expiredJwt ? "Sessão expirada. Entre de novo."
        : err.message || "Erro inesperado.",
      ...(expiredJwt ? { code: "session_expired" }
        : err.code ? { code: err.code } : {}),
      ...(!expiredJwt && err.hint ? { hint: err.hint } : {}),
    });
  }
});

const port = Number(process.env.PORT || 3000);
if (require.main === module)
  server.listen(port, () => console.log(
    `FitMundi API em http://localhost:${port} ` +
    (configError ? `(banco não vinculado: ${configError})` : "(Supabase configurado)")));

module.exports = server;
