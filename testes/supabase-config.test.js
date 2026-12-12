// Testes da configuração do Supabase — sem segredos reais, só nomes/formato.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { BUCKETS, supabaseConfig, validateSupabaseConfig } =
  require("../backend/src/config/supabase");

test("buckets privados oficiais do FitMundi", () => {
  assert.deepEqual(BUCKETS, {
    exerciseVideos: "exercise-videos",
    exercisePosters: "exercise-posters",
    userPhotos: "user-photos",
  });
});

test("configuração do servidor exige chave secreta e DATABASE_URL", () => {
  const empty = validateSupabaseConfig(supabaseConfig({}));
  assert.equal(empty.ok, false);
  assert.deepEqual(empty.missing, [
    "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_SECRET_KEY", "DATABASE_URL",
  ]);
  const full = validateSupabaseConfig(supabaseConfig({
    SUPABASE_URL: "https://exemplo.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "publicavel-de-teste",
    SUPABASE_SECRET_KEY: "secreta-de-teste",
    DATABASE_URL: "postgresql://exemplo",
  }));
  assert.equal(full.ok, true);
});

test("cliente não precisa (nem deve ter) a chave secreta", () => {
  const client = validateSupabaseConfig(supabaseConfig({
    SUPABASE_URL: "https://exemplo.supabase.co",
    SUPABASE_ANON_KEY: "anon-de-teste", // nome antigo aceito
  }), { server: false });
  assert.equal(client.ok, true);
});
