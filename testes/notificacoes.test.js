// Aviso ao desenvolvedor a cada cadastro novo pendente: Web Push
// (VAPID) no celular + e-mail de reserva via SMTP. Sem configuração,
// pula e registra; falha do aviso nunca quebra o cadastro; inscrição
// push só da conta desenvolvedor.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const N = require("../backend/src/lib/notifications");
const { createFitMundiService } =
  require("../backend/src/services/fitmundi-service");

const baseEnv = { CPF_HASH_PEPPER: "pepper-de-teste-longo-123456",
  CPF_ENCRYPTION_KEY: "b".repeat(64) };
const silent = { info() {}, warn() {} };

function fakeDb() {
  const tables = {};
  let seq = 0;
  const table = (name) => (tables[name] ||= []);
  const matches = (row, params) => Object.entries(params || {})
    .every(([key, value]) => {
      if (["select", "order", "limit"].includes(key)) return true;
      const v = String(value);
      if (key === "or")
        return v.replace(/^\(|\)$/g, "").split(",").some((part) => {
          const [field, op, ...rest] = part.split(".");
          return op === "eq" && String(row[field]) === rest.join(".");
        });
      if (v.startsWith("eq.")) return String(row[key]) === v.slice(3);
      if (v.startsWith("in.("))
        return v.slice(4, -1).split(",").includes(String(row[key]));
      return true;
    });
  return {
    tables,
    async select(name, params = {}) {
      let rows = table(name).filter((r) => matches(r, params));
      if (params.limit) rows = rows.slice(0, Number(params.limit));
      return rows;
    },
    async selectOne(name, params = {}) {
      return (await this.select(name, params))[0] || null;
    },
    async insert(name, row) {
      const saved = { id: row.id || `id-${++seq}`,
        created_at: new Date().toISOString(), ...row };
      table(name).push(saved);
      return saved;
    },
    async update(name, params, patch) {
      const rows = table(name).filter((r) => matches(r, params));
      rows.forEach((r) => Object.assign(r, patch));
      return rows;
    },
    async removeWhere(name, params) {
      tables[name] = table(name).filter((r) => !matches(r, params));
    },
    async authCreateUser({ email }) { return { id: `auth-${++seq}`, email }; },
    async authDeleteUser() {},
    async authSignIn() { throw new Error("não usado"); },
    async authGetUser() { throw new Error("não usado"); },
  };
}

function deviceSubscription(endpoint = "https://push.exemplo.com/abc") {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  return { ecdh, subscription: { endpoint, keys: {
    p256dh: ecdh.getPublicKey().toString("base64url"),
    auth: crypto.randomBytes(16).toString("base64url") } } };
}
function vapidEnv() {
  const keys = N.generateVapidKeys();
  return { ...baseEnv, VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey,
    VAPID_SUBJECT: "mailto:dono@exemplo.com" };
}

test("VAPID: chaves geradas têm o formato e a config valida", () => {
  const keys = N.generateVapidKeys();
  assert.equal(Buffer.from(keys.publicKey, "base64url").length, 65);
  assert.equal(Buffer.from(keys.privateKey, "base64url").length, 32);
  assert.equal(N.vapidConfig(vapidEnv()).configured, true);
  const empty = N.vapidConfig({});
  assert.equal(empty.configured, false);
  assert.deepEqual(empty.missing,
    ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"]);
  assert.equal(N.vapidConfig({ ...vapidEnv(),
    VAPID_SUBJECT: "sem-formato" }).configured, false);
});

test("inscrição push: valida endpoint https e chaves do aparelho", () => {
  const { subscription } = deviceSubscription();
  const ok = N.validatePushSubscription({ subscription, userAgent: "iPhone" });
  assert.equal(ok.ok, true);
  assert.equal(ok.endpoint, subscription.endpoint);
  assert.equal(N.validatePushSubscription(
    { endpoint: "http://inseguro.exemplo.com", keys: subscription.keys }).ok,
    false);
  assert.equal(N.validatePushSubscription(
    { endpoint: subscription.endpoint,
      keys: { p256dh: "curta", auth: subscription.keys.auth } }).ok, false);
});

test("payload push criptografa (RFC 8291) e o aparelho descriptografa", () => {
  const { ecdh, subscription } = deviceSubscription();
  const valid = N.validatePushSubscription(subscription);
  const payload = JSON.stringify({ title: "Novo cadastro" });
  const body = N.encryptPushPayload(valid, payload);
  const salt = body.subarray(0, 16);
  assert.equal(body.readUInt32BE(16), 4096);
  assert.equal(body[20], 65);
  const asPublic = body.subarray(21, 86);
  const ciphertext = body.subarray(86);
  const hmac = (k, d) => crypto.createHmac("sha256", k).update(d).digest();
  const expand = (prk, info, len) => {
    const out = []; let t = Buffer.alloc(0);
    for (let i = 1; Buffer.concat(out).length < len; i++) {
      t = hmac(prk, Buffer.concat([t, info, Buffer.from([i])]));
      out.push(t);
    }
    return Buffer.concat(out).subarray(0, len);
  };
  const ikm = expand(
    hmac(Buffer.from(valid.auth, "base64url"),
      ecdh.computeSecret(asPublic)),
    Buffer.concat([Buffer.from("WebPush: info\0"),
      ecdh.getPublicKey(), asPublic]), 32);
  const prk = hmac(salt, ikm);
  const decipher = crypto.createDecipheriv("aes-128-gcm",
    expand(prk, Buffer.from("Content-Encoding: aes128gcm\0"), 16),
    expand(prk, Buffer.from("Content-Encoding: nonce\0"), 12));
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([decipher.update(
    ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()]);
  assert.equal(plain.subarray(0, -1).toString(), payload);
  assert.equal(plain[plain.length - 1], 0x02);
});

test("envio push: cabeçalho VAPID com JWT válido p/ a origem", async () => {
  const env = vapidEnv();
  const config = N.vapidConfig(env);
  const { subscription } = deviceSubscription(
    "https://fcm.googleapis.com/fcm/send/xyz");
  const valid = N.validatePushSubscription(subscription);
  let captured = null;
  const result = await N.sendWebPush(valid, "{}", config, {
    fetchImpl: async (url, opts) => {
      captured = { url, opts };
      return { status: 201, text: async () => "" };
    } });
  assert.equal(result.ok, true);
  assert.equal(captured.opts.headers["Content-Encoding"], "aes128gcm");
  const auth = captured.opts.headers.Authorization;
  const jwt = auth.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.ok(jwt);
  assert.equal(jwt[2], config.publicKey);
  const [head, claims, signature] = jwt[1].split(".");
  const payload = JSON.parse(Buffer.from(claims, "base64url").toString());
  assert.equal(payload.aud, "https://fcm.googleapis.com");
  assert.equal(payload.sub, "mailto:dono@exemplo.com");
  assert.ok(payload.exp > Math.floor(Date.now() / 1000));
  const pub = Buffer.from(config.publicKey, "base64url");
  const publicKey = crypto.createPublicKey({ format: "jwk", key: {
    kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"),
    y: pub.subarray(33, 65).toString("base64url") } });
  assert.equal(crypto.verify("sha256", Buffer.from(`${head}.${claims}`),
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(signature, "base64url")), true);
});

test("SMTP: config incompleta não inventa credencial", () => {
  const empty = N.smtpConfig({});
  assert.equal(empty.configured, false);
  assert.ok(empty.missing.includes("SMTP_HOST"));
  assert.ok(empty.missing.includes("NOTIFY_EMAIL_TO"));
  const full = N.smtpConfig({ SMTP_HOST: "smtp.exemplo.com",
    SMTP_PORT: "465", SMTP_USER: "envia@exemplo.com",
    SMTP_PASS: "segredo-de-teste", NOTIFY_EMAIL_TO: "dono@exemplo.com" });
  assert.equal(full.configured, true);
  assert.equal(full.secure, true); // 465 = TLS direto
  assert.equal(full.from, "envia@exemplo.com");
  assert.equal(N.smtpConfig({ SMTP_HOST: "smtp.exemplo.com",
    SMTP_USER: "envia@exemplo.com", // sem senha: inválido
    NOTIFY_EMAIL_TO: "dono@exemplo.com" }).configured, false);
});

// Servidor SMTP falso, em memória: conversa o protocolo de verdade.
function fakeSmtpSocket() {
  const socket = new EventEmitter();
  const received = [];
  let dataMode = false;
  socket.received = received;
  socket.setTimeout = () => {};
  socket.end = () => {};
  socket.destroy = () => {};
  const reply = (line) =>
    process.nextTick(() => socket.emit("data", Buffer.from(`${line}\r\n`)));
  process.nextTick(() => reply("220 smtp.exemplo.com pronto"));
  socket.write = (chunk) => {
    const text = String(chunk);
    received.push(text);
    if (dataMode) {
      if (text.includes("\r\n.\r\n")) { dataMode = false; reply("250 aceito"); }
      return;
    }
    const line = text.trim();
    if (line.startsWith("EHLO"))
      reply("250-smtp.exemplo.com\r\n250 AUTH PLAIN LOGIN");
    else if (line.startsWith("AUTH PLAIN")) reply("235 autenticado");
    else if (line.startsWith("MAIL FROM")) reply("250 ok");
    else if (line.startsWith("RCPT TO")) reply("250 ok");
    else if (line === "DATA") { dataMode = true; reply("354 pode mandar"); }
    else if (line === "QUIT") reply("221 tchau");
    else reply("502 nao entendi");
  };
  return socket;
}

test("SMTP: envia o e-mail de reserva pelo protocolo", async () => {
  const config = N.smtpConfig({ SMTP_HOST: "smtp.exemplo.com",
    SMTP_PORT: "465", SMTP_USER: "envia@exemplo.com",
    SMTP_PASS: "segredo-de-teste", NOTIFY_EMAIL_TO: "dono@exemplo.com" });
  const socket = fakeSmtpSocket();
  const result = await N.sendSmtpEmail(config,
    { subject: "FitMundi — novo cadastro", text: "Nome: Maria Exemplo" },
    { connectImpl: async () => socket });
  assert.equal(result.ok, true);
  const all = socket.received.join("");
  assert.match(all, /MAIL FROM:<envia@exemplo\.com>/);
  assert.match(all, /RCPT TO:<dono@exemplo\.com>/);
  assert.match(all, /Subject: =\?UTF-8\?B\?/);
  // A senha só vai no AUTH (base64), nunca no corpo do e-mail
  assert.ok(!all.split("DATA")[1].includes("segredo-de-teste"));
});

test("aviso sem configuração: pula, registra em log e não lança", async () => {
  const logs = [];
  const logger = { info: (m) => logs.push(m), warn: (m) => logs.push(m) };
  const summary = await N.notifyDeveloperNewRegistration(
    { db: fakeDb(), env: { ...baseEnv }, logger },
    { accountId: "acc-1", name: "Maria Exemplo", modality: "individual",
      email: "maria@exemplo.com" });
  assert.equal(summary.push.sent, 0);
  assert.match(summary.push.skipped, /VAPID não configurado/);
  assert.equal(summary.email.sent, false);
  assert.match(summary.email.skipped, /SMTP não configurado/);
  assert.ok(logs.some((l) => l.includes("push não enviado")));
  assert.ok(logs.some((l) => l.includes("e-mail não enviado")));
});

test("aviso completo: push p/ aparelho do dono + e-mail, 410 revoga", async () => {
  const db = fakeDb();
  const owner = await db.insert("accounts", { kind: "individual",
    email: "dono@exemplo.com", is_platform_owner: true,
    registration_status: "aprovado" });
  const good = deviceSubscription("https://push.exemplo.com/bom");
  const gone = deviceSubscription("https://push.exemplo.com/morto");
  for (const d of [good, gone]) {
    const v = N.validatePushSubscription(d.subscription);
    await db.insert("developer_push_subscriptions",
      { account_id: owner.id, endpoint: v.endpoint, p256dh: v.p256dh,
        auth: v.auth, revoked_at: null, failure_count: 0 });
  }
  // Inscrição de outra conta NÃO recebe aviso de cadastro
  const other = await db.insert("accounts", { kind: "individual",
    email: "outra@exemplo.com", registration_status: "aprovado" });
  const vOther = N.validatePushSubscription(
    deviceSubscription("https://push.exemplo.com/outra").subscription);
  await db.insert("developer_push_subscriptions",
    { account_id: other.id, endpoint: vOther.endpoint,
      p256dh: vOther.p256dh, auth: vOther.auth, revoked_at: null });
  const env = { ...vapidEnv(), SMTP_HOST: "smtp.exemplo.com",
    SMTP_USER: "envia@exemplo.com", SMTP_PASS: "segredo-de-teste",
    NOTIFY_EMAIL_TO: "dono@exemplo.com" };
  const pushedTo = [];
  let emailSent = null;
  const summary = await N.notifyDeveloperNewRegistration(
    { db, env, logger: silent,
      fetchImpl: async (url) => { pushedTo.push(url);
        return { status: url.endsWith("morto") ? 410 : 201,
          text: async () => "" }; },
      smtpSend: async (cfg, msg) => { emailSent = { cfg, msg }; } },
    { accountId: "acc-9", name: "Maria Exemplo", modality: "academia",
      email: "maria@exemplo.com", businessName: "Academia Exemplo" });
  assert.equal(summary.push.attempted, 2);
  assert.equal(summary.push.sent, 1);
  assert.equal(summary.push.failed, 1);
  assert.ok(!pushedTo.some((u) => u.endsWith("outra")));
  const revoked = db.tables.developer_push_subscriptions
    .find((r) => r.endpoint.endsWith("morto"));
  assert.ok(revoked.revoked_at); // expirada: marcada, não apagada
  assert.equal(summary.email.sent, true);
  assert.match(emailSent.msg.text, /Maria Exemplo/);
  assert.match(emailSent.msg.text, /Modalidade: Academia/);
  assert.ok(!/cpf/i.test(emailSent.msg.text.replace("não traz CPF", "")));
  assert.ok(db.tables.audit_logs.some(
    (a) => a.action === "developer_notified_new_registration"));
});

test("cadastro dispara o aviso e falha do aviso não quebra o cadastro", async () => {
  const db = fakeDb();
  const notices = [];
  const svc = createFitMundiService({ db, env: { ...baseEnv },
    logger: silent,
    notifyDeveloper: async (info) => { notices.push(info);
      throw new Error("push fora do ar"); } });
  const created = await svc.register({ modality: "individual",
    name: "Maria Exemplo", email: "maria@exemplo.com",
    password: "senha-forte-teste", cpf: "529.982.247-25" });
  assert.equal(created.registrationStatus, "pendente");
  assert.equal(notices.length, 1);
  assert.equal(notices[0].name, "Maria Exemplo");
  assert.equal(notices[0].modality, "individual");
  assert.ok(!("cpf" in notices[0])); // aviso nunca carrega CPF
});

test("inscrição push só da conta desenvolvedor", async () => {
  const db = fakeDb();
  const env = vapidEnv();
  const svc = createFitMundiService({ db, env, logger: silent });
  const owner = await db.insert("accounts", { kind: "individual",
    email: "dono@exemplo.com", is_platform_owner: true,
    registration_status: "aprovado" });
  const common = await db.insert("accounts", { kind: "individual",
    email: "comum@exemplo.com", registration_status: "aprovado" });
  const ownerAuth = { account: owner, kind: "individual" };
  const commonAuth = { account: common, kind: "individual" };
  const { subscription } = deviceSubscription();
  await assert.rejects(
    () => svc.subscribeDeveloperPush(commonAuth, { subscription }),
    /desenvolvedor/);
  assert.throws(() => svc.developerPushPublicKey(commonAuth), /desenvolvedor/);
  const key = svc.developerPushPublicKey(ownerAuth);
  assert.equal(key.configured, true);
  assert.equal(key.publicKey, env.VAPID_PUBLIC_KEY);
  const sub = await svc.subscribeDeveloperPush(ownerAuth,
    { subscription, userAgent: "iPhone" });
  assert.equal(sub.subscribed, true);
  // Inscrever de novo o mesmo aparelho atualiza, não duplica
  await svc.subscribeDeveloperPush(ownerAuth, { subscription });
  assert.equal(db.tables.developer_push_subscriptions.length, 1);
  const status = await svc.developerNotificationStatus(ownerAuth);
  assert.equal(status.push.activeSubscriptions, 1);
  const off = await svc.unsubscribeDeveloperPush(ownerAuth,
    { endpoint: subscription.endpoint });
  assert.equal(off.unsubscribed, true);
  assert.ok(db.tables.developer_push_subscriptions[0].revoked_at);
  // Sem VAPID no servidor: chave pública responde não configurado
  const svcSem = createFitMundiService(
    { db, env: { ...baseEnv }, logger: silent });
  assert.equal(svcSem.developerPushPublicKey(ownerAuth).configured, false);
});
