// FitMundi — CPF/CNPJ: validação, unicidade protegida e máscara.
// CPF/CNPJ NUNCA em texto puro no banco: cpf_hash (HMAC) p/ unicidade e
// busca, cpf_encrypted (AES-256-GCM) p/ recuperação controlada, máscara
// p/ exibição. Segredos só no .env: CPF_HASH_PEPPER e CPF_ENCRYPTION_KEY.
"use strict";
const crypto = require("node:crypto");

const onlyDigits = (s) => String(s || "").replace(/\D/g, "");

function validCpf(input) {
  const d = onlyDigits(input);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const t of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < t; i++) sum += Number(d[i]) * (t + 1 - i);
    const r = (sum * 10) % 11;
    if ((r === 10 ? 0 : r) !== Number(d[t])) return false;
  }
  return true;
}

function validCnpj(input) {
  const d = onlyDigits(input);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const check = (len) => {
    let sum = 0, weight = len - 7;
    for (let i = 0; i < len; i++) {
      sum += Number(d[i]) * weight;
      weight = weight === 2 ? 9 : weight - 1;
    }
    const r = sum % 11;
    return (r < 2 ? 0 : 11 - r) === Number(d[len]);
  };
  return check(12) && check(13);
}

function maskCpf(input) {
  const d = onlyDigits(input);
  return d.length >= 2 ? `***.***.***-${d.slice(-2)}` : "***.***.***-**";
}
function maskCnpj(input) {
  const d = onlyDigits(input);
  return d.length >= 2 ? `**.***.***/****-${d.slice(-2)}` : "**.***.***/****-**";
}
function formatCpf(input) {
  const d = onlyDigits(input).slice(0, 11);
  return d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}
function formatCnpj(input) {
  const d = onlyDigits(input).slice(0, 14);
  return d.replace(/(\d{2})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1/$2").replace(/(\d{4})(\d{1,2})$/, "$1-$2");
}

function requireSecret(env, name) {
  const value = env && env[name];
  if (!value || String(value).length < 16)
    throw new Error(`${name} não preenchida no .env (gere um segredo forte, fora do código).`);
  return String(value);
}

// Hash com pepper: mesmo CPF = mesmo hash (unicidade), sem revelar o CPF.
function documentHash(document, env = process.env) {
  const pepper = requireSecret(env, "CPF_HASH_PEPPER");
  return crypto.createHmac("sha256", pepper)
    .update(onlyDigits(document)).digest("hex");
}

function encryptionKey(env = process.env) {
  const raw = requireSecret(env, "CPF_ENCRYPTION_KEY");
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  const b64 = Buffer.from(raw, "base64");
  if (b64.length === 32) return b64;
  // Frase longa também funciona (derivada com SHA-256); prefira 32 bytes
  // aleatórios em hex/base64 e guarde cópia no cofre do proprietário.
  return crypto.createHash("sha256").update(raw).digest();
}

// Retorna base64 p/ gravar em coluna BYTEA via PostgREST como \x... :
// usamos o formato hex do PostgreSQL na escrita (ver toByteaHex).
function encryptDocument(document, env = process.env) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(env), iv);
  const encrypted = Buffer.concat([
    cipher.update(onlyDigits(document), "utf8"), cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]); // iv(12) + tag(16) + dados
}
function decryptDocument(buffer, env = process.env) {
  const buf = Buffer.isBuffer(buffer) ? buffer : fromBytea(buffer);
  const iv = buf.subarray(0, 12), tag = buf.subarray(12, 28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(env), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}
const toByteaHex = (buffer) => "\\x" + Buffer.from(buffer).toString("hex");
function fromBytea(value) {
  if (Buffer.isBuffer(value)) return value;
  const s = String(value || "");
  if (s.startsWith("\\x")) return Buffer.from(s.slice(2), "hex");
  return Buffer.from(s, "base64");
}

module.exports = {
  onlyDigits, validCpf, validCnpj, maskCpf, maskCnpj, formatCpf, formatCnpj,
  documentHash, encryptDocument, decryptDocument, toByteaHex, fromBytea,
};
