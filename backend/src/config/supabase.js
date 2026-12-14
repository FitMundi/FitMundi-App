// FitMundi — configuração do Supabase (PostgreSQL + Auth + Storage).
// Chave publicável/anon: pode ir no app/site/painel (segurança = RLS).
// Chave secreta/service_role: SOMENTE no backend. Ignora o RLS, mas ainda
// precisa de GRANT nas tabelas quando a exposição automática está desligada
// (ver supabase/permissoes-service-role.sql).
"use strict";

const BUCKETS = {
  exerciseVideos: "exercise-videos",
  exercisePosters: "exercise-posters",
  userPhotos: "user-photos",
};

function supabaseConfig(env = process.env) {
  const url = String(env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  return {
    url,
    publishableKey: env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || "",
    secretKey: env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || "",
    projectRef: env.SUPABASE_PROJECT_REF || "",
    databaseUrl: env.DATABASE_URL || "",
    directUrl: env.DIRECT_URL || "",
    buckets: BUCKETS,
  };
}

// Erros sem vazar valores (só nomes). Para o backend via REST, o essencial
// é SUPABASE_URL + SUPABASE_SECRET_KEY; DATABASE_URL é só p/ migrações/CLI.
function validateSupabaseConfig(config, { server = true } = {}) {
  const missing = [];
  const warnings = [];
  if (!config.url) missing.push("SUPABASE_URL");
  else if (/\.supabase\.com\b/.test(config.url))
    warnings.push("SUPABASE_URL termina em supabase.com; o correto é supabase.co.");
  else if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(config.url))
    warnings.push("SUPABASE_URL fora do formato https://<projeto>.supabase.co.");
  if (!config.publishableKey) missing.push("SUPABASE_PUBLISHABLE_KEY");
  if (server && !config.secretKey) missing.push("SUPABASE_SECRET_KEY");
  return { ok: missing.length === 0, missing, warnings };
}

module.exports = { BUCKETS, supabaseConfig, validateSupabaseConfig };
