// FitMundi painel — base. Em produção: login pelo Supabase Auth (só chave
// publicável no navegador, nunca a secreta), chamadas à API (docs/api.md)
// e isolamento por organização em todas as telas (RLS como segunda trava).
// A modalidade do usuário define quais preços aparecem; aluno cadastrado
// não acessa o painel nem vê preços.
"use strict";
const API_BASE_URL = "http://localhost:3000/api/v1"; // trocar por ambiente
async function health() {
  try {
    const res = await fetch(API_BASE_URL.replace("/api/v1", "/health"));
    console.log("API:", await res.json());
  } catch { console.warn("API local não respondeu (suba backend/src/server.js)."); }
}
health();
