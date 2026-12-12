// FitMundi API — ESQUELETO inicial (Node puro, sem dependências).
// Objetivo: rodar localmente e mostrar o contrato. Produção: validar token
// do Supabase Auth, persistir no PostgreSQL do Supabase (chave secreta só
// aqui no servidor; config em src/config/supabase.js, guia em
// docs/supabase.md), validação, rate-limit, logs e HTTPS.
// Rotas completas e permissões: docs/api.md
"use strict";

const http = require("node:http");
const { PLANS } = require("./config/plans");
const rules = require("./domain/rules");

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}
function readJson(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on("end", () => { try { resolve(JSON.parse(data || "{}")); }
                          catch { resolve(null); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");

  if (req.method === "GET" && url.pathname === "/health")
    return send(res, 200, { ok: true, service: "fitmundi-api", version: "0.1.0-base" });

  // Preços SÓ da modalidade pedida. Aluno cadastrado: lista vazia.
  // TODO produção: derivar a modalidade do token, nunca do cliente.
  if (req.method === "GET" && url.pathname === "/api/v1/plans") {
    const kind = url.searchParams.get("modality") || "";
    const allowed = rules.visiblePriceModalities(kind);
    return send(res, 200, { plans: PLANS.filter((p) => allowed.includes(p.modality)) });
  }

  if (req.method === "POST" && url.pathname === "/api/v1/goals/validate") {
    const body = await readJson(req);
    if (!body) return send(res, 400, { error: "JSON inválido." });
    const result = rules.validateGoals(body.goals);
    if (!result.ok) return send(res, 422, { error: result.error });
    return send(res, 200, { ok: true, method: rules.methodForGoals(body.goals) });
  }

  // Webhook do gateway: TODO validar assinatura do provedor, idempotência
  // por event id e só então ativar/renovar/cancelar assinatura.
  // NUNCA armazenar número de cartão ou CVV.
  if (req.method === "POST" && url.pathname === "/api/v1/webhooks/gateway")
    return send(res, 501, { error: "Webhook a implementar com o gateway escolhido." });

  return send(res, 404, { error: "Rota não encontrada." });
});

const port = Number(process.env.PORT || 3000);
if (require.main === module)
  server.listen(port, () => console.log(`FitMundi API (base) em http://localhost:${port}`));

module.exports = server;
