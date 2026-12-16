// FitMundi — cliente Supabase via REST (PostgREST + Auth), sem dependências.
// Usa SUPABASE_URL + SUPABASE_SECRET_KEY do .env (só no servidor).
// A chave secreta ignora o RLS: TODA consulta aqui precisa filtrar por
// conta/organização no código do serviço (isolamento entre academias).
"use strict";
const { supabaseConfig, validateSupabaseConfig } = require("../config/supabase");

class SupabaseError extends Error {
  constructor(message, { status = 0, code = null, hint = null, details = null } = {}) {
    super(message);
    this.name = "SupabaseError";
    this.status = status; this.code = code; this.hint = hint; this.details = details;
  }
}

function hintFor(status, body) {
  const msg = String((body && body.message) || "");
  if (status === 403 && /permission denied/i.test(msg))
    return "Falta permissão da chave secreta nas tabelas. Rode supabase/permissoes-service-role.sql no SQL Editor do Supabase.";
  if (status === 400 && /column .* does not exist/i.test(msg))
    return "Coluna inexistente: confira se as migrações mais novas foram aplicadas (supabase/migrations/).";
  if (status === 404)
    return "Tabela/rota não encontrada: confira SUPABASE_URL (supabase.co) e se as migrações foram aplicadas.";
  if (status === 401)
    return "Chave recusada: confira SUPABASE_SECRET_KEY no .env (sem mostrar a chave para ninguém).";
  return (body && body.hint) || null;
}

function createSupabaseClient({ env = process.env, fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  const config = supabaseConfig(env);
  const validation = validateSupabaseConfig(config);
  if (typeof fetchImpl !== "function")
    throw new Error("Node 20+ é necessário (fetch nativo).");

  async function request(pathname, { method = "GET", key = config.secretKey, token = null, body = null, rawBody = null, contentType = "application/json", headers = {} } = {}) {
    if (!config.url) throw new SupabaseError("SUPABASE_URL não preenchida no .env.", { status: 0 });
    if (!key) throw new SupabaseError("Chave do Supabase não preenchida no .env.", { status: 0 });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(config.url + pathname, {
        method,
        signal: controller.signal,
        headers: {
          apikey: key,
          Authorization: `Bearer ${token || key}`,
          "Content-Type": contentType,
          ...headers,
        },
        body: rawBody != null ? rawBody
          : body == null ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      if (!res.ok) {
        const message = (data && (data.message || data.msg || data.error_description || data.error)) ||
          `Supabase respondeu ${res.status}.`;
        throw new SupabaseError(String(message), {
          status: res.status,
          code: data && data.code ? String(data.code) : null,
          hint: hintFor(res.status, data),
          details: data && data.details ? data.details : null,
        });
      }
      return data;
    } catch (err) {
      if (err instanceof SupabaseError) throw err;
      if (err && err.name === "AbortError")
        throw new SupabaseError("Tempo esgotado falando com o Supabase. Confira internet e SUPABASE_URL.", { status: 0 });
      throw new SupabaseError(`Falha de rede com o Supabase: ${err && err.message ? err.message : err}. Confira SUPABASE_URL (termina em supabase.co).`, { status: 0 });
    } finally { clearTimeout(timer); }
  }

  const qs = (params) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(params || {}))
      if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
    const s = p.toString();
    return s ? `?${s}` : "";
  };

  return {
    config,
    validation,
    request,
    // --- PostgREST (tabelas) ---
    select(table, params = {}) {
      return request(`/rest/v1/${table}${qs(params)}`);
    },
    async selectOne(table, params = {}) {
      const rows = await this.select(table, { ...params, limit: 1 });
      return Array.isArray(rows) && rows.length ? rows[0] : null;
    },
    insert(table, row, { returning = true } = {}) {
      return request(`/rest/v1/${table}`, {
        method: "POST", body: row,
        headers: { Prefer: returning ? "return=representation" : "return=minimal" },
      }).then((rows) => (Array.isArray(rows) ? rows[0] ?? null : rows));
    },
    upsert(table, row, { onConflict } = {}) {
      return request(`/rest/v1/${table}${qs({ on_conflict: onConflict })}`, {
        method: "POST", body: row,
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      }).then((rows) => (Array.isArray(rows) ? rows[0] ?? null : rows));
    },
    update(table, params, patch) {
      return request(`/rest/v1/${table}${qs(params)}`, {
        method: "PATCH", body: patch,
        headers: { Prefer: "return=representation" },
      });
    },
    // Sem delete genérico de dados do usuário: retenção total do FitMundi.
    // Exclusões pontuais (ex.: linha de objetivo trocada) usam removeWhere
    // de forma explícita e auditada no serviço.
    removeWhere(table, params) {
      return request(`/rest/v1/${table}${qs(params)}`, {
        method: "DELETE", headers: { Prefer: "return=minimal" },
      });
    },
    rpc(fn, args = {}) {
      return request(`/rest/v1/rpc/${fn}`, { method: "POST", body: args });
    },
    // --- Auth ---
    // Cadastro: cria usuário no Supabase Auth com a chave secreta.
    // email_confirm true = já entra; em produção com confirmação por e-mail,
    // usar false + SMTP próprio (docs/supabase.md).
    authCreateUser({ email, password, userMetadata = {}, emailConfirm = true }) {
      return request("/auth/v1/admin/users", {
        method: "POST",
        body: { email, password, email_confirm: emailConfirm, user_metadata: userMetadata },
      });
    },
    authDeleteUser(authUserId) {
      return request(`/auth/v1/admin/users/${authUserId}`, { method: "DELETE" });
    },
    // Login: e-mail + senha com a chave publicável.
    authSignIn({ email, password }) {
      return request("/auth/v1/token?grant_type=password", {
        method: "POST", key: config.publishableKey, body: { email, password },
      });
    },
    authRefresh(refreshToken) {
      return request("/auth/v1/token?grant_type=refresh_token", {
        method: "POST", key: config.publishableKey, body: { refresh_token: refreshToken },
      });
    },
    // Quem é o dono do token (JWT) enviado pelo app/painel.
    authGetUser(accessToken) {
      return request("/auth/v1/user", { key: config.publishableKey, token: accessToken });
    },
    // Esqueci minha senha: Supabase Auth envia e-mail com link seguro de
    // redefinição. redirectTo precisa estar na allowlist do painel
    // (Authentication > URL Configuration); ver docs/supabase.md.
    authRecoverPassword({ email, redirectTo }) {
      const qs = redirectTo
        ? `?redirect_to=${encodeURIComponent(redirectTo)}` : "";
      return request(`/auth/v1/recover${qs}`, {
        method: "POST", key: config.publishableKey, body: { email },
      });
    },
    // Troca/redefinição de senha com o token da sessão (recovery ou
    // logado). current_password/nonce são a prova exigida pelo Supabase
    // quando "secure password change" está ligado.
    authUpdatePassword(accessToken, { password, currentPassword, nonce } = {}) {
      const body = { password };
      if (currentPassword) body.current_password = currentPassword;
      if (nonce) body.nonce = nonce;
      return request("/auth/v1/user", {
        method: "PUT", key: config.publishableKey, token: accessToken, body,
      });
    },
    // Envia código (nonce) por e-mail p/ confirmar troca de senha logado.
    authReauthenticate(accessToken) {
      return request("/auth/v1/reauthenticate", {
        key: config.publishableKey, token: accessToken,
      });
    },
    // --- Storage (buckets privados; chave secreta só no servidor) ---
    // Upload da foto do cartão: caminho <dono>/<sessão>/<arquivo>.
    storageUpload(bucket, objectPath, buffer, contentType) {
      const encoded = String(objectPath).split("/").map(encodeURIComponent).join("/");
      return request(`/storage/v1/object/${bucket}/${encoded}`, {
        method: "POST", rawBody: buffer, contentType,
        headers: { "x-upsert": "false", "cache-control": "3600" },
      });
    },
    // URL assinada de curta duração p/ o dono ver a própria foto.
    async storageSignedUrl(bucket, objectPath, expiresInSeconds = 3600) {
      const encoded = String(objectPath).split("/").map(encodeURIComponent).join("/");
      const data = await request(`/storage/v1/object/sign/${bucket}/${encoded}`, {
        method: "POST", body: { expiresIn: expiresInSeconds },
      });
      const signed = data && (data.signedURL || data.signedUrl);
      if (!signed) return null;
      return signed.startsWith("http") ? signed
        : `${config.url}/storage/v1${signed.startsWith("/") ? "" : "/"}${signed}`;
    },
    // Health check do banco: lê 1 plano com a chave secreta.
    async healthCheck() {
      const started = Date.now();
      try {
        const rows = await this.select("plans", { select: "code", limit: 1 });
        return {
          ok: true, database: "connected", latencyMs: Date.now() - started,
          plansReadable: Array.isArray(rows), samplePlans: Array.isArray(rows) ? rows.length : 0,
          warnings: validation.warnings,
        };
      } catch (err) {
        return {
          ok: false, database: "error", latencyMs: Date.now() - started,
          status: err.status || 0, code: err.code || null,
          error: err.message, hint: err.hint || null, warnings: validation.warnings,
        };
      }
    },
  };
}

module.exports = { createSupabaseClient, SupabaseError };
