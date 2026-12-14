// Configuração/cliente Supabase e documentos — sem segredos reais.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { BUCKETS, supabaseConfig, validateSupabaseConfig } =
  require("../backend/src/config/supabase");
const { createSupabaseClient } = require("../backend/src/lib/supabase-rest");
const { parseEnvText } = require("../backend/src/lib/env");
const docs = require("../backend/src/lib/documents");

test("buckets privados e config via REST (sem exigir DATABASE_URL)", () => {
  assert.deepEqual(BUCKETS, { exerciseVideos: "exercise-videos",
    exercisePosters: "exercise-posters", userPhotos: "user-photos" });
  const empty = validateSupabaseConfig(supabaseConfig({}));
  assert.deepEqual(empty.missing,
    ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"]);
  const full = validateSupabaseConfig(supabaseConfig({
    SUPABASE_URL: "https://exemplo.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "publicavel-de-teste",
    SUPABASE_SECRET_KEY: "secreta-de-teste" }));
  assert.equal(full.ok, true);
  const wrongDomain = validateSupabaseConfig(supabaseConfig({
    SUPABASE_URL: "https://exemplo.supabase.com",
    SUPABASE_PUBLISHABLE_KEY: "p", SUPABASE_SECRET_KEY: "s" }));
  assert.match(wrongDomain.warnings[0], /supabase\.co/);
});

test("health check: 403 vira orientação de GRANT, sem vazar chave", async () => {
  const client = createSupabaseClient({
    env: { SUPABASE_URL: "https://exemplo.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "publicavel-de-teste",
      SUPABASE_SECRET_KEY: "secreta-de-teste" },
    fetchImpl: async (url, options) => {
      assert.match(url, /\/rest\/v1\/plans\?select=code&limit=1/);
      assert.equal(options.headers.apikey, "secreta-de-teste");
      return { ok: false, status: 403,
        text: async () => JSON.stringify({ code: "42501",
          message: "permission denied for table plans" }) };
    } });
  const health = await client.healthCheck();
  assert.equal(health.ok, false);
  assert.match(health.hint, /permissoes-service-role\.sql/);
  assert.equal(JSON.stringify(health).includes("secreta-de-teste"), false);
});

test(".env parser e CPF/CNPJ protegidos", () => {
  assert.deepEqual(parseEnvText("A=1\n# B=2\nC=\"x y\"\n"), { A: "1", C: "x y" });
  const env = { CPF_HASH_PEPPER: "pepper-de-teste-longo-123456",
    CPF_ENCRYPTION_KEY: "a".repeat(64) };
  assert.equal(docs.validCpf("529.982.247-25"), true); // CPF de teste
  assert.equal(docs.validCpf("111.111.111-11"), false);
  assert.equal(docs.maskCpf("52998224725"), "***.***.***-25");
  assert.equal(docs.validCnpj("11.222.333/0001-81"), true);
  const encrypted = docs.encryptDocument("52998224725", env);
  assert.equal(docs.decryptDocument(encrypted, env), "52998224725");
  assert.equal(docs.documentHash("529.982.247-25", env),
    docs.documentHash("52998224725", env));
  assert.throws(() => docs.documentHash("52998224725", {}), /CPF_HASH_PEPPER/);
});
