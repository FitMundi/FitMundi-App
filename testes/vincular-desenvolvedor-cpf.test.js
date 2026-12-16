// Vincular desenvolvedor pelo CPF (script local): CPF fictício de teste,
// nunca CPF real. Promove só a conta do cpf_hash, mostra só
// nome/máscara/status e orienta cadastrar primeiro se não encontrar.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const docs = require("../backend/src/lib/documents");
const { vincularDesenvolvedorPorCpf, localizarContaPorCpf,
  validarArgumentos } = require("../scripts/vincular-desenvolvedor-cpf");

const CPF_FICTICIO = "52998224725"; // exemplo público de teste, não é de ninguém
const env = { CPF_HASH_PEPPER: "pepper-de-teste-sem-valor-real-123456" };

function fakeDb() {
  const tables = {
    accounts: [{ id: "acc-1", kind: "individual", email: "dono@exemplo.test",
      is_platform_owner: false, registration_status: "pendente", status: "active" }],
    cpf_registry: [{ cpf_hash: docs.documentHash(CPF_FICTICIO, env),
      account_id: "acc-1", cpf_last2: "25" }],
    users: [{ id: "user-1", account_id: "acc-1", full_name: "Dono de Teste" }],
    audit_logs: [],
  };
  const matches = (row, params) => Object.entries(params || {}).every(([k, v]) =>
    ["select", "limit"].includes(k) || String(row[k]) === String(v).replace(/^eq\./, ""));
  return {
    tables,
    async selectOne(name, params = {}) {
      return tables[name].find((r) => matches(r, params)) || null;
    },
    async update(name, params, patch) {
      const rows = tables[name].filter((r) => matches(r, params));
      rows.forEach((r) => Object.assign(r, patch));
      return rows;
    },
    async insert(name, row) { tables[name].push(row); return row; },
  };
}

test("vincula desenvolvedor pelo CPF: promove, aprova e só mostra nome/máscara/status", async () => {
  const db = fakeDb();
  const r = await vincularDesenvolvedorPorCpf({ cpf: CPF_FICTICIO, env, db });
  assert.equal(db.tables.accounts[0].is_platform_owner, true);
  assert.equal(db.tables.accounts[0].registration_status, "aprovado");
  assert.equal(r.nome, "Dono de Teste");
  assert.equal(r.mascara, "***.***.***-25");
  assert.equal(r.statusCadastro, "aprovado");
  const shown = JSON.stringify(r);
  assert.ok(!shown.includes(CPF_FICTICIO), "não mostra o CPF");
  assert.ok(!shown.includes("dono@exemplo.test"), "não mostra o e-mail");
  assert.ok(!shown.includes(docs.documentHash(CPF_FICTICIO, env)), "não mostra o hash");
  assert.equal(db.tables.audit_logs[0].action, "developer_linked_by_cpf");
  assert.ok(!JSON.stringify(db.tables.audit_logs).includes(CPF_FICTICIO));
});

test("rodar de novo é seguro: já desenvolvedor continua aprovado", async () => {
  const db = fakeDb();
  await vincularDesenvolvedorPorCpf({ cpf: CPF_FICTICIO, env, db });
  const conta = await localizarContaPorCpf({ cpf: CPF_FICTICIO, env, db });
  assert.equal(conta.jaDesenvolvedor, true);
  const r = await vincularDesenvolvedorPorCpf({ cpf: CPF_FICTICIO, env, db });
  assert.equal(r.isPlatformOwner, true);
});

test("CPF sem conta orienta cadastrar primeiro, sem ecoar o CPF", async () => {
  const db = fakeDb();
  db.tables.cpf_registry = [];
  await assert.rejects(
    vincularDesenvolvedorPorCpf({ cpf: CPF_FICTICIO, env, db }),
    (err) => /Cadastre-se primeiro/.test(err.message) &&
      !err.message.includes(CPF_FICTICIO));
  assert.equal(db.tables.accounts[0].is_platform_owner, false);
});

test("CPF inválido e CPF como argumento são recusados sem ecoar", async () => {
  const db = fakeDb();
  await assert.rejects(
    vincularDesenvolvedorPorCpf({ cpf: "123", env, db }),
    (err) => /CPF inválido/.test(err.message));
  assert.throws(() => validarArgumentos([CPF_FICTICIO]),
    (err) => /histórico/.test(err.message) && !err.message.includes(CPF_FICTICIO));
  assert.doesNotThrow(() => validarArgumentos([]));
});
