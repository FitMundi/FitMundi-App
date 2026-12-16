// FitMundi — vincular o DESENVOLVEDOR pelo CPF, rodando SÓ no seu
// computador. O CPF é digitado aqui no terminal, sem aparecer na tela,
// sem ir para chat, arquivo, histórico de comandos ou log: o script
// transforma o CPF no mesmo cpf_hash do cadastro (HMAC com o
// CPF_HASH_PEPPER do seu .env local), localiza a conta em cpf_registry
// no Supabase (chave secreta do .env local) e marca essa conta como
// desenvolvedor/proprietário e aprovada.
//
// Uso (na raiz da pasta fitmundi):  node scripts/vincular-desenvolvedor-cpf.js
// NUNCA passe o CPF como argumento do comando (ficaria no histórico).
"use strict";
const path = require("node:path");
const docs = require(path.join(__dirname, "..", "backend", "src", "lib", "documents"));

const eq = (v) => `eq.${v}`;

class VinculoError extends Error {}

// Localiza a conta pelo CPF sem expor o CPF: devolve só o necessário
// para conferir (nome, máscara, status) + o id interno da conta.
async function localizarContaPorCpf({ cpf, env = process.env, db }) {
  if (!docs.validCpf(cpf))
    throw new VinculoError("CPF inválido. Confira os números e rode de novo.");
  const cpfHash = docs.documentHash(cpf, env);
  const registry = await db.selectOne("cpf_registry", {
    select: "account_id,cpf_last2", cpf_hash: eq(cpfHash) });
  if (!registry || !registry.account_id)
    throw new VinculoError(
      "Nenhuma conta encontrada para esse CPF. Cadastre-se primeiro no " +
      "aplicativo com esse CPF, seu e-mail e uma senha criada por você; " +
      "depois rode este script de novo. Se você já se cadastrou, confira " +
      "se o CPF_HASH_PEPPER do .env local é o mesmo do backend (Render): " +
      "com pepper diferente o CPF não é encontrado.");
  const account = await db.selectOne("accounts", {
    select: "id,kind,is_platform_owner,registration_status,status",
    id: eq(registry.account_id) });
  if (!account)
    throw new VinculoError(
      "O CPF está registrado, mas a conta não foi encontrada. Confira " +
      "se as migrações foram aplicadas e rode de novo.");
  const user = await db.selectOne("users", {
    select: "full_name", account_id: eq(account.id) });
  return {
    accountId: account.id,
    nome: (user && user.full_name) || "(nome não encontrado)",
    mascara: `***.***.***-${registry.cpf_last2 || docs.onlyDigits(cpf).slice(-2)}`,
    modalidade: account.kind,
    jaDesenvolvedor: Boolean(account.is_platform_owner),
    statusCadastro: account.registration_status || null,
  };
}

// Promove a conta localizada e confere no banco. Retorno só com
// nome/máscara/status — nunca CPF, hash, e-mail ou chave.
async function promoverDesenvolvedor({ accountId, db }) {
  const rows = await db.update("accounts", { id: eq(accountId) }, {
    is_platform_owner: true,
    registration_status: "aprovado",
    status: "active",
  });
  const updated = Array.isArray(rows) ? rows[0] : rows;
  const check = updated && updated.is_platform_owner === true
    ? updated
    : await db.selectOne("accounts", {
        select: "id,is_platform_owner,registration_status,status",
        id: eq(accountId) });
  if (!check || check.is_platform_owner !== true ||
      check.registration_status !== "aprovado")
    throw new VinculoError(
      "A promoção não foi confirmada no banco. Confira a chave secreta " +
      "do .env e as permissões (supabase/permissoes-service-role.sql).");
  try {
    await db.insert("audit_logs", {
      actor_account_id: accountId, organization_id: null,
      action: "developer_linked_by_cpf", entity: "accounts",
      entity_id: String(accountId), metadata: { via: "script_local_cpf" },
    }, { returning: false });
  } catch { /* auditoria nunca derruba o vínculo */ }
  return {
    isPlatformOwner: true,
    statusCadastro: check.registration_status,
    status: check.status,
  };
}

async function vincularDesenvolvedorPorCpf({ cpf, env = process.env, db }) {
  const conta = await localizarContaPorCpf({ cpf, env, db });
  const resultado = await promoverDesenvolvedor({ accountId: conta.accountId, db });
  return { nome: conta.nome, mascara: conta.mascara,
    modalidade: conta.modalidade, ...resultado };
}

// Pergunta sem ecoar o que é digitado (nem CPF, nem confirmação aparece
// além do necessário). Em terminal de verdade usa modo raw; sem TTY,
// lê uma linha do stdin sem imprimir nada.
function perguntarOculto(pergunta, { input = process.stdin, output = process.stdout } = {}) {
  return new Promise((resolve, reject) => {
    output.write(pergunta);
    if (!input.isTTY || typeof input.setRawMode !== "function") {
      let buf = "";
      input.setEncoding("utf8");
      const onData = (chunk) => {
        buf += chunk;
        const idx = buf.search(/[\r\n]/);
        if (idx >= 0) { cleanup(); output.write("\n"); resolve(buf.slice(0, idx)); }
      };
      const onEnd = () => { cleanup(); output.write("\n"); resolve(buf); };
      const cleanup = () => {
        input.removeListener("data", onData);
        input.removeListener("end", onEnd);
        input.pause();
      };
      input.on("data", onData);
      input.on("end", onEnd);
      input.resume();
      return;
    }
    let value = "";
    const wasRaw = input.isRaw;
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    const cleanup = () => {
      input.removeListener("data", onData);
      input.setRawMode(Boolean(wasRaw));
      input.pause();
    };
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === "\r" || ch === "\n") {
          cleanup(); output.write("\n"); resolve(value); return;
        }
        if (ch === "\u0003") { // Ctrl+C
          cleanup(); output.write("\n");
          reject(new VinculoError("Cancelado. Nada foi alterado.")); return;
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else if (ch >= " ") value += ch;
      }
    };
    input.on("data", onData);
  });
}

function validarArgumentos(argv = []) {
  if (argv.length)
    throw new VinculoError(
      "Não passe o CPF (nem nada) como argumento: ficaria no histórico " +
      "do terminal. Rode só: node scripts/vincular-desenvolvedor-cpf.js");
}

async function main() {
  validarArgumentos(process.argv.slice(2));
  const { loadEnv } = require(path.join(__dirname, "..", "backend", "src", "lib", "env"));
  loadEnv({ cwd: path.join(__dirname, "..") });
  const { createSupabaseClient } =
    require(path.join(__dirname, "..", "backend", "src", "lib", "supabase-rest"));
  const db = createSupabaseClient();
  if (!db.validation.ok)
    throw new VinculoError(
      `Faltam no .env local: ${db.validation.missing.join(", ")}. ` +
      "Preencha no seu computador, sem enviar os valores para ninguém.");
  console.log("Vincular desenvolvedor pelo CPF (só neste computador).");
  console.log("O CPF não aparece na tela, não é salvo e não vai para log nenhum.");
  let cpf = await perguntarOculto("Digite o seu CPF (só números) e aperte Enter: ");
  let conta;
  try {
    conta = await localizarContaPorCpf({ cpf, env: process.env, db });
  } finally { cpf = ""; }
  console.log(`Conta encontrada: ${conta.nome} · CPF ${conta.mascara} · ` +
    `modalidade ${conta.modalidade} · cadastro ${conta.statusCadastro || "-"}` +
    (conta.jaDesenvolvedor ? " · já é desenvolvedor" : ""));
  const confirmacao = await perguntarOculto(
    "É a sua conta? Digite SIM e aperte Enter para virar desenvolvedor: ");
  if (String(confirmacao).trim().toUpperCase() !== "SIM") {
    console.log("Cancelado. Nada foi alterado.");
    return;
  }
  const resultado = await promoverDesenvolvedor({ accountId: conta.accountId, db });
  console.log(`Pronto: ${conta.nome} · CPF ${conta.mascara} · ` +
    `desenvolvedor = sim · cadastro ${resultado.statusCadastro} · conta ${resultado.status}.`);
  console.log("Agora entre no aplicativo com o seu e-mail e a sua senha: " +
    "a área do desenvolvedor (aprovar/negar cadastros) é sua.");
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Não deu certo:", err && err.message ? err.message : err);
    if (err && err.hint) console.error("Como resolver:", err.hint);
    process.exitCode = 1;
  });
}

module.exports = { localizarContaPorCpf, promoverDesenvolvedor,
  vincularDesenvolvedorPorCpf, perguntarOculto, validarArgumentos, VinculoError };
