// FitMundi — configuração do Supabase (PostgreSQL + Auth + Storage).
// Decisão do proprietário (2026-12-11): Supabase, plano Pro como referência
// de produção. Ver docs/supabase.md.
//
// Chaves (nomes podem variar no painel conforme a geração do projeto):
// - publicável/anon: pode ir no app/site/painel; a segurança vem do RLS.
// - secreta/service role: SOMENTE no backend. Ignora o RLS — se vazar p/ o
//   cliente, todas as políticas de isolamento deixam de valer.
"use strict";

const BUCKETS = {
  exerciseVideos: "exercise-videos",   // privado; URL assinada via backend
  exercisePosters: "exercise-posters", // privado; URL assinada via backend
  userPhotos: "user-photos",           // privado; pasta = auth.uid()
};

function supabaseConfig(env = process.env) {
  return {
    url: env.SUPABASE_URL || "",
    publishableKey:
      env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || "",
    // Só servidor: nunca expor em bundle do app/site/painel nem em logs.
    secretKey: env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || "",
    projectRef: env.SUPABASE_PROJECT_REF || "",
    // Runtime do backend: pooler em modo transação. Migrações/CLI: conexão
    // direta ou pooler em modo sessão (ver docs/supabase.md).
    databaseUrl: env.DATABASE_URL || "",
    directUrl: env.DIRECT_URL || "",
    buckets: BUCKETS,
  };
}

// Erros de configuração sem vazar valores (só nomes das variáveis).
function validateSupabaseConfig(config, { server = true } = {}) {
  const missing = [];
  if (!config.url) missing.push("SUPABASE_URL");
  if (!config.publishableKey) missing.push("SUPABASE_PUBLISHABLE_KEY");
  if (server && !config.secretKey) missing.push("SUPABASE_SECRET_KEY");
  if (server && !config.databaseUrl) missing.push("DATABASE_URL");
  return { ok: missing.length === 0, missing };
}

module.exports = { BUCKETS, supabaseConfig, validateSupabaseConfig };
