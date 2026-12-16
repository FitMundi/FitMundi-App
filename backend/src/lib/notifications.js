// FitMundi — aviso ao desenvolvedor a cada cadastro novo pendente:
// 1) Web Push no celular (VAPID, RFC 8291/8292, Node puro, sem deps);
// 2) e-mail de reserva via SMTP configurável no .env.
// Nenhuma credencial é inventada: sem VAPID/SMTP no .env, o canal é
// pulado e registrado em log — e o cadastro NUNCA quebra por causa
// do aviso (quem chama também protege com try/catch).
// Chaves/senhas ficam só no .env local e no Render, nunca em chat/Git.
"use strict";
const crypto = require("node:crypto");
const net = require("node:net");
const tls = require("node:tls");

const b64url = (buf) => Buffer.from(buf).toString("base64url");
function b64urlDecode(value) {
  const s = String(value || "").trim();
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(s)) return null;
  try { return Buffer.from(s, "base64url"); } catch { return null; }
}
const clean = (v) => String(v || "").trim();
const isEmail = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean(v));

// ---------- VAPID: geração e configuração ----------
function generateVapidKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec",
    { namedCurve: "prime256v1" });
  const pub = publicKey.export({ format: "jwk" });
  const priv = privateKey.export({ format: "jwk" });
  const x = Buffer.from(pub.x, "base64url");
  const y = Buffer.from(pub.y, "base64url");
  const rawPublic = Buffer.concat([Buffer.from([0x04]), x, y]); // 65 bytes
  return { publicKey: b64url(rawPublic), privateKey: priv.d };
}

function vapidConfig(env = process.env) {
  const publicKey = clean(env.VAPID_PUBLIC_KEY);
  const privateKey = clean(env.VAPID_PRIVATE_KEY);
  const subject = clean(env.VAPID_SUBJECT);
  const missing = [];
  if (!publicKey) missing.push("VAPID_PUBLIC_KEY");
  if (!privateKey) missing.push("VAPID_PRIVATE_KEY");
  if (!subject) missing.push("VAPID_SUBJECT");
  const pubBuf = b64urlDecode(publicKey);
  const privBuf = b64urlDecode(privateKey);
  const invalid = [];
  if (publicKey && (!pubBuf || pubBuf.length !== 65 || pubBuf[0] !== 0x04))
    invalid.push("VAPID_PUBLIC_KEY (gere com scripts/gerar-chaves-vapid.js)");
  if (privateKey && (!privBuf || privBuf.length !== 32))
    invalid.push("VAPID_PRIVATE_KEY (gere com scripts/gerar-chaves-vapid.js)");
  if (subject && !/^(mailto:[^@\s]+@[^@\s]+|https:\/\/\S+)$/.test(subject))
    invalid.push("VAPID_SUBJECT (use mailto:seu-email ou https://...)");
  return { publicKey, privateKey, subject, missing, invalid,
    configured: !missing.length && !invalid.length };
}

function smtpConfig(env = process.env) {
  const host = clean(env.SMTP_HOST);
  const user = clean(env.SMTP_USER);
  const pass = String(env.SMTP_PASS || "");
  const from = clean(env.SMTP_FROM) || clean(env.EMAIL_FROM) || user;
  const to = clean(env.NOTIFY_EMAIL_TO) ||
    clean(env.DEVELOPER_NOTIFY_EMAIL) || clean(env.SUPPORT_EMAIL);
  const secureRaw = clean(env.SMTP_SECURE).toLowerCase();
  const port = Number(env.SMTP_PORT) || 0;
  const secure = secureRaw ? ["true", "1", "sim", "yes"].includes(secureRaw)
    : port === 465;
  const finalPort = port || (secure ? 465 : 587);
  const missing = [];
  if (!host) missing.push("SMTP_HOST");
  if (!from) missing.push("SMTP_FROM (ou SMTP_USER)");
  if (!to) missing.push("NOTIFY_EMAIL_TO");
  const invalid = [];
  if (from && !isEmail(from)) invalid.push("SMTP_FROM");
  if (to && !isEmail(to)) invalid.push("NOTIFY_EMAIL_TO");
  if (Boolean(user) !== Boolean(pass))
    invalid.push("SMTP_USER/SMTP_PASS (preencha os dois ou nenhum)");
  if (port && (port < 1 || port > 65535)) invalid.push("SMTP_PORT");
  return { host, port: finalPort, secure, user, pass, from, to,
    starttls: clean(env.SMTP_STARTTLS).toLowerCase() !== "false",
    missing, invalid, configured: !missing.length && !invalid.length };
}

function notificationConfigStatus(env = process.env) {
  const push = vapidConfig(env);
  const email = smtpConfig(env);
  return {
    push: { configured: push.configured,
      publicKey: push.configured ? push.publicKey : null,
      missing: push.missing, invalid: push.invalid },
    email: { configured: email.configured, to: email.to || null,
      missing: email.missing, invalid: email.invalid },
  };
}

// ---------- Inscrição push vinda do navegador ----------
function validatePushSubscription(input = {}) {
  const sub = input.subscription || input;
  const endpoint = clean(sub && sub.endpoint);
  const keys = (sub && sub.keys) || {};
  const p256dh = clean(keys.p256dh);
  const auth = clean(keys.auth);
  let url = null;
  try { url = new URL(endpoint); } catch { /* inválido abaixo */ }
  if (!url || url.protocol !== "https:" || endpoint.length > 2048)
    return { ok: false, error: "Inscrição de notificação inválida (endpoint)." };
  const p = b64urlDecode(p256dh);
  const a = b64urlDecode(auth);
  if (!p || p.length !== 65 || p[0] !== 0x04)
    return { ok: false, error: "Inscrição de notificação inválida (chave p256dh)." };
  if (!a || a.length < 16)
    return { ok: false, error: "Inscrição de notificação inválida (auth)." };
  return { ok: true, endpoint, p256dh, auth,
    userAgent: clean(input.userAgent || sub.userAgent).slice(0, 300) || null };
}

// HKDF-Expand (RFC 5869) com HMAC-SHA256, como pede a RFC 8291.
function hkdfExpand(prk, info, length) {
  const out = [];
  let t = Buffer.alloc(0);
  for (let i = 1; Buffer.concat(out).length < length; i++) {
    t = crypto.createHmac("sha256", prk)
      .update(Buffer.concat([t, info, Buffer.from([i])])).digest();
    out.push(t);
  }
  return Buffer.concat(out).subarray(0, length);
}
const hmac = (key, data) =>
  crypto.createHmac("sha256", key).update(data).digest();

// Criptografa o payload p/ o aparelho (aes128gcm, RFC 8291).
function encryptPushPayload(subscription, payload) {
  const uaPublic = b64urlDecode(subscription.p256dh);
  const authSecret = b64urlDecode(subscription.auth);
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(); // 65 bytes, não comprimida
  const shared = ecdh.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"), uaPublic, asPublic]);
  const ikm = hkdfExpand(hmac(authSecret, shared), keyInfo, 32);
  const salt = crypto.randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hkdfExpand(prk,
    Buffer.from("Content-Encoding: aes128gcm\0", "utf8"), 16);
  const nonce = hkdfExpand(prk,
    Buffer.from("Content-Encoding: nonce\0", "utf8"), 12);
  const plaintext = Buffer.concat(
    [Buffer.from(String(payload), "utf8"), Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat(
    [cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16); // record size
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, ciphertext]);
}

function createVapidJwt(endpoint, config, nowSec = Math.floor(Date.now() / 1000)) {
  const aud = new URL(endpoint).origin;
  const header = b64url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = b64url(JSON.stringify(
    { aud, exp: nowSec + 12 * 3600, sub: config.subject }));
  const signingInput = `${header}.${claims}`;
  const pub = b64urlDecode(config.publicKey);
  const key = crypto.createPrivateKey({ format: "jwk", key: {
    kty: "EC", crv: "P-256",
    x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33, 65)),
    d: config.privateKey } });
  const signature = crypto.sign("sha256", Buffer.from(signingInput),
    { key, dsaEncoding: "ieee-p1363" });
  return `${signingInput}.${b64url(signature)}`;
}

async function sendWebPush(subscription, payload, config,
  { fetchImpl = globalThis.fetch, timeoutMs = 10000, ttlSeconds = 86400 } = {}) {
  if (!config.configured)
    throw new Error("Web Push não configurado (VAPID).");
  if (typeof fetchImpl !== "function")
    throw new Error("Node 20+ é necessário (fetch nativo).");
  const body = encryptPushPayload(subscription, payload);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(subscription.endpoint, {
      method: "POST", signal: controller.signal, body,
      headers: {
        Authorization: `vapid t=${createVapidJwt(subscription.endpoint, config)}, k=${config.publicKey}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(ttlSeconds), Urgency: "high",
      },
    });
    if (res && typeof res.text === "function") { try { await res.text(); } catch {} }
    return { status: res.status, ok: res.status >= 200 && res.status < 300,
      gone: res.status === 404 || res.status === 410 };
  } finally { clearTimeout(timer); }
}

// ---------- E-mail de reserva via SMTP (Node puro) ----------
const headerSafe = (v) => clean(v).replace(/[\r\n]+/g, " ");
function buildEmailMessage({ from, to, subject, text, date = new Date() }) {
  const encodedSubject = `=?UTF-8?B?${Buffer.from(headerSafe(subject), "utf8").toString("base64")}?=`;
  const body = Buffer.from(String(text || ""), "utf8").toString("base64")
    .replace(/.{1,76}/g, "$&\r\n").trimEnd();
  return [
    `From: FitMundi <${headerSafe(from)}>`,
    `To: <${headerSafe(to)}>`,
    `Subject: ${encodedSubject}`,
    `Date: ${date.toUTCString()}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "", body, "",
  ].join("\r\n");
}

// Sessão SMTP linha a linha (respostas multilinha 250-.../250 ).
class SmtpSession {
  constructor(socket, timeoutMs) {
    this.socket = socket; this.buffer = ""; this.waiters = [];
    this.lines = []; this.timeoutMs = timeoutMs; this.failed = null;
    socket.on("data", (chunk) => {
      this.buffer += chunk.toString("utf8");
      let idx;
      while ((idx = this.buffer.indexOf("\r\n")) >= 0) {
        this.lines.push(this.buffer.slice(0, idx));
        this.buffer = this.buffer.slice(idx + 2);
      }
      this.pump();
    });
    socket.on("error", (err) => { this.failed = err; this.pump(); });
    socket.on("close", () => {
      if (!this.failed) this.failed = new Error("SMTP fechou a conexão.");
      this.pump();
    });
    if (socket.setTimeout) socket.setTimeout(timeoutMs, () => {
      this.failed = new Error("Tempo esgotado no SMTP.");
      if (socket.destroy) socket.destroy();
      this.pump();
    });
  }
  pump() {
    while (this.waiters.length) {
      const reply = this.takeReply();
      if (reply) { this.waiters.shift().resolve(reply); continue; }
      if (this.failed) { this.waiters.shift().reject(this.failed); continue; }
      break;
    }
  }
  takeReply() {
    if (!this.lines.length) return null;
    const first = this.lines[0];
    const code = Number(first.slice(0, 3));
    if (!code) { this.lines.shift(); return this.takeReply(); }
    if (first[3] === "-") { // multilinha: espera a linha final "250 "
      const end = this.lines.findIndex(
        (l, i) => i > 0 && l.startsWith(`${first.slice(0, 3)} `));
      if (end < 0) return null;
      const lines = this.lines.splice(0, end + 1);
      return { code, text: lines.join("\n") };
    }
    this.lines.shift();
    return { code, text: first };
  }
  readReply() {
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject };
      this.waiters.push(waiter);
      const timer = setTimeout(() => {
        const i = this.waiters.indexOf(waiter);
        if (i >= 0) { this.waiters.splice(i, 1);
          reject(new Error("Tempo esgotado esperando o SMTP.")); }
      }, this.timeoutMs);
      const done = waiter.resolve;
      waiter.resolve = (v) => { clearTimeout(timer); done(v); };
      this.pump();
    });
  }
  async command(line, expected) {
    this.socket.write(`${line}\r\n`);
    const reply = await this.readReply();
    if (!expected.includes(reply.code))
      throw new Error(`SMTP recusou (${reply.code}): ${reply.text.slice(0, 200)}`);
    return reply;
  }
}

function defaultConnect({ host, port, secure, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const socket = secure
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("Tempo esgotado conectando no SMTP."));
    }, timeoutMs);
    socket.once("error", (err) => { clearTimeout(timer); reject(err); });
    socket.once(secure ? "secureConnect" : "connect", () => {
      clearTimeout(timer); resolve(socket);
    });
  });
}
function upgradeTls(socket, host) {
  return new Promise((resolve, reject) => {
    const secureSocket = tls.connect({ socket, servername: host });
    secureSocket.once("error", reject);
    secureSocket.once("secureConnect", () => resolve(secureSocket));
  });
}

// Envia 1 e-mail. connect/upgrade injetáveis p/ teste sem rede.
async function sendSmtpEmail(config, message,
  { connectImpl = defaultConnect, upgradeImpl = upgradeTls,
    timeoutMs = 10000 } = {}) {
  if (!config.configured) throw new Error("SMTP não configurado.");
  let socket = await connectImpl(
    { host: config.host, port: config.port, secure: config.secure, timeoutMs });
  try {
    let session = new SmtpSession(socket, timeoutMs);
    const greeting = await session.readReply();
    if (greeting.code !== 220)
      throw new Error(`SMTP recusou a conexão (${greeting.code}).`);
    let ehlo = await session.command("EHLO usefitmundi.com.br", [250]);
    if (!config.secure && config.starttls && /STARTTLS/i.test(ehlo.text)) {
      await session.command("STARTTLS", [220]);
      socket = await upgradeImpl(socket, config.host);
      session = new SmtpSession(socket, timeoutMs);
      ehlo = await session.command("EHLO usefitmundi.com.br", [250]);
    }
    if (config.user) {
      if (/AUTH[^\n]*PLAIN/i.test(ehlo.text)) {
        const token = Buffer.from(
          `\0${config.user}\0${config.pass}`, "utf8").toString("base64");
        await session.command(`AUTH PLAIN ${token}`, [235]);
      } else {
        await session.command("AUTH LOGIN", [334]);
        await session.command(
          Buffer.from(config.user, "utf8").toString("base64"), [334]);
        await session.command(
          Buffer.from(config.pass, "utf8").toString("base64"), [235]);
      }
    }
    await session.command(`MAIL FROM:<${config.from}>`, [250]);
    await session.command(`RCPT TO:<${config.to}>`, [250, 251]);
    await session.command("DATA", [354]);
    const raw = buildEmailMessage({ from: config.from, to: config.to,
      subject: message.subject, text: message.text });
    socket.write(`${raw.replace(/^\./gm, "..")}\r\n.\r\n`);
    const sent = await session.readReply();
    if (sent.code !== 250)
      throw new Error(`SMTP não aceitou o e-mail (${sent.code}).`);
    try { await session.command("QUIT", [221]); } catch { /* já enviou */ }
    return { ok: true, to: config.to };
  } finally {
    if (socket && socket.end) try { socket.end(); } catch {}
    if (socket && socket.destroy) try { socket.destroy(); } catch {}
  }
}

// ---------- Conteúdo do aviso (sem CPF, sem senha) ----------
const MODALITY_LABELS = { individual: "Individual",
  personal: "Personal", academia: "Academia" };
function newRegistrationNotice(info = {}, env = process.env) {
  const modality = MODALITY_LABELS[info.modality] || clean(info.modality) || "—";
  const name = clean(info.name) || "Nova pessoa";
  const base = clean(env.APP_BASE_URL) || "https://usefitmundi.com.br";
  const url = info.url || base;
  const test = Boolean(info.test);
  const title = test ? "FitMundi — teste de notificação"
    : "FitMundi — novo cadastro aguardando aprovação";
  const body = test
    ? "Funcionou: este é o aviso que chega quando alguém se cadastrar."
    : `${name} (${modality}) se cadastrou e está aguardando sua aprovação.`;
  const lines = test
    ? ["Este é um teste do aviso ao desenvolvedor do FitMundi.", "",
       "Quando uma pessoa se cadastrar, você recebe este aviso com o",
       "nome e a modalidade, para aprovar ou negar na área do",
       "desenvolvedor.", "", `Abrir: ${url}`]
    : ["Uma nova pessoa se cadastrou no FitMundi e o cadastro está",
       "pendente, aguardando sua aprovação.", "",
       `Nome: ${name}`,
       `Modalidade: ${modality}`,
       ...(info.businessName ? [`Empresa/academia: ${clean(info.businessName)}`] : []),
       ...(info.email ? [`E-mail da pessoa: ${clean(info.email)}`] : []),
       `Status: pendente (a pessoa só usa após você aprovar)`,
       "", "Para aprovar ou negar, entre com seu login de desenvolvedor:",
       url, "",
       "Este aviso não traz CPF nem senha."];
  return {
    pushPayload: JSON.stringify({ title, body, url,
      tag: test ? "fitmundi-teste" : `fitmundi-cadastro-${info.accountId || "novo"}` }),
    emailSubject: title, emailText: lines.join("\n"),
  };
}

function normalizeLogger(logger) {
  if (typeof logger === "function") return { info: logger, warn: logger };
  return { info: (logger && logger.info) || console.log,
    warn: (logger && logger.warn) || console.warn };
}

// Avisa o(s) desenvolvedor(es). NUNCA lança: devolve o resumo e registra
// em log/auditoria. Push e e-mail são independentes: um falhar não
// impede o outro, e nenhum dos dois impede o cadastro.
async function notifyDeveloperNewRegistration(
  { db, env = process.env, fetchImpl, smtpSend, logger } = {}, info = {}) {
  const log = normalizeLogger(logger);
  const notice = newRegistrationNotice(info, env);
  const pushCfg = vapidConfig(env);
  const emailCfg = smtpConfig(env);
  const summary = {
    push: { configured: pushCfg.configured, attempted: 0, sent: 0,
      failed: 0, skipped: null },
    email: { configured: emailCfg.configured, sent: false, skipped: null },
  };
  // --- Push p/ os aparelhos inscritos da conta desenvolvedor ---
  try {
    if (!pushCfg.configured) {
      summary.push.skipped =
        `VAPID não configurado (falta/inválido: ${[...pushCfg.missing, ...pushCfg.invalid].join(", ") || "—"})`;
    } else if (!db) {
      summary.push.skipped = "banco não disponível p/ buscar inscrições";
    } else {
      const owners = await db.select("accounts", {
        select: "id", is_platform_owner: "eq.true" });
      const ownerIds = (owners || []).map((o) => o.id);
      const rows = ownerIds.length
        ? await db.select("developer_push_subscriptions", {
            select: "*", account_id: `in.(${ownerIds.join(",")})` })
        : [];
      const active = (rows || []).filter((r) => !r.revoked_at);
      if (!active.length)
        summary.push.skipped = "nenhum aparelho do desenvolvedor inscrito ainda";
      for (const sub of active) {
        summary.push.attempted++;
        try {
          const result = await sendWebPush(
            { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
            notice.pushPayload, pushCfg, { fetchImpl });
          if (result.ok) {
            summary.push.sent++;
            await db.update("developer_push_subscriptions",
              { id: `eq.${sub.id}` },
              { last_success_at: new Date().toISOString(),
                failure_count: 0 }).catch(() => {});
          } else {
            summary.push.failed++;
            await db.update("developer_push_subscriptions",
              { id: `eq.${sub.id}` },
              { last_failure_at: new Date().toISOString(),
                failure_count: (sub.failure_count || 0) + 1,
                ...(result.gone
                  ? { revoked_at: new Date().toISOString() } : {}) })
              .catch(() => {});
          }
        } catch (err) {
          summary.push.failed++;
          log.warn(`[FitMundi aviso] push falhou: ${err.message}`);
        }
      }
    }
  } catch (err) {
    summary.push.skipped = `erro buscando inscrições: ${err.message}`;
  }
  if (summary.push.skipped)
    log.info(`[FitMundi aviso] push não enviado: ${summary.push.skipped}.`);
  // --- E-mail de reserva ---
  try {
    if (!emailCfg.configured) {
      summary.email.skipped =
        `SMTP não configurado (falta/inválido: ${[...emailCfg.missing, ...emailCfg.invalid].join(", ") || "—"})`;
    } else {
      const send = smtpSend || ((cfg, msg) => sendSmtpEmail(cfg, msg));
      await send(emailCfg,
        { subject: notice.emailSubject, text: notice.emailText });
      summary.email.sent = true;
    }
  } catch (err) {
    summary.email.skipped = `erro no SMTP: ${err.message}`;
  }
  if (summary.email.skipped)
    log.info(`[FitMundi aviso] e-mail não enviado: ${summary.email.skipped}.`);
  log.info("[FitMundi aviso] novo cadastro pendente: " +
    `push ${summary.push.sent}/${summary.push.attempted} enviado(s), ` +
    `e-mail ${summary.email.sent ? "enviado" : "não enviado"}.`);
  if (db && info.accountId) {
    try {
      await db.insert("audit_logs", {
        actor_account_id: null, organization_id: null,
        action: "developer_notified_new_registration", entity: "accounts",
        entity_id: String(info.accountId),
        metadata: { modality: info.modality || null,
          pushSent: summary.push.sent, pushAttempted: summary.push.attempted,
          pushSkipped: summary.push.skipped,
          emailSent: summary.email.sent, emailSkipped: summary.email.skipped },
      }, { returning: false });
    } catch { /* auditoria nunca derruba o aviso nem o cadastro */ }
  }
  return summary;
}

module.exports = { generateVapidKeys, vapidConfig, smtpConfig,
  notificationConfigStatus, validatePushSubscription, encryptPushPayload,
  createVapidJwt, sendWebPush, buildEmailMessage, sendSmtpEmail,
  newRegistrationNotice, notifyDeveloperNewRegistration, b64urlDecode };
