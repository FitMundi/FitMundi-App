// FitMundi — serviço de aplicação sobre o Supabase (REST + Auth).
// A chave secreta ignora o RLS: este serviço é a autoridade de isolamento
// (toda consulta filtra por account_id/organization_id), CPF único, teste
// de 7 dias, CREF, limites de plano e retenção total (nunca apagar dados
// por falta de renovação/fim de teste/liberação).
"use strict";
const crypto = require("node:crypto");
const docs = require("../lib/documents");
const rules = require("../domain/rules");
const workoutDomain = require("../domain/workout");
const reportsDomain = require("../domain/reports");
const G = require("../config/goals");
const { PLANS, TRIAL, planByCode } = require("../config/plans");
const notifications = require("../lib/notifications");

class ServiceError extends Error {
  constructor(message, status = 400, code = null) {
    super(message); this.name = "ServiceError"; this.status = status; this.code = code;
  }
}
const fail = (message, status, code) => { throw new ServiceError(message, status, code); };
// Contrato com o site: 401 + code "session_expired" = access token vencido/
// revogado. O site renova UMA vez via POST /auth/refresh (refresh token
// guardado) e repete a MESMA requisição uma vez; se o refresh também
// responder session_expired, volta p/ o login sem apagar treino/dados.
// Erro de rede/5xx do Supabase NUNCA vira session_expired (não desloga).
const failSessionExpired = () =>
  fail("Sessão expirada. Entre de novo.", 401, "session_expired");
const isAuthRejected = (err) =>
  Boolean(err) && [400, 401, 403].includes(Number(err.status));
const isUniqueViolation = (err) => Boolean(err) &&
  (String(err.code) === "23505" || Number(err.status) === 409);
const isMissingColumn = (err) => Boolean(err) &&
  /column .* does not exist/i.test(String(err.message || ""));
// expires_at do Supabase (segundos) ou expires_in -> ISO p/ o site renovar
// antes de vencer, sem depender de relógio/conta própria.
function accessExpiresAt(session) {
  if (session && session.expires_at)
    return new Date(Number(session.expires_at) * 1000).toISOString();
  if (session && session.expires_in)
    return new Date(Date.now() + Number(session.expires_in) * 1000)
      .toISOString();
  return null;
}
const eq = (v) => `eq.${v}`;
const inList = (values) => `in.(${values.join(",")})`;
const nowIso = () => new Date().toISOString();
const addDaysIso = (from, days) =>
  new Date(new Date(from).getTime() + days * 86400000).toISOString();
const sexToDb = (sex) => sex === "feminino" || sex === "female" ? "female"
  : sex === "masculino" || sex === "male" ? "male" : null;
const sexFromDb = (sex) => sex === "female" ? "feminino" : sex === "male" ? "masculino" : sex;
const hashToken = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");
function hashAccessCode(code) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(code), salt, 32).toString("hex");
  return `scrypt:${salt}:${hash}`;
}
function verifyAccessCode(code, stored) {
  const parts = String(stored || "").split(":");
  if (parts.length !== 3) return false;
  const hash = crypto.scryptSync(String(code), parts[1], 32);
  return crypto.timingSafeEqual(hash, Buffer.from(parts[2], "hex"));
}

const EQUIPMENT_NAMES = ["Barra", "Halter", "Polia/cabo", "Máquina",
  "Peso corporal", "Elástico", "Kettlebell"];
function validateEquipmentPreference(input) {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input))
    throw new ServiceError("Preferência de equipamento inválida.", 422);
  const clean = [...new Set(input.map((v) => String(v).trim()))];
  const invalid = clean.filter((v) => !EQUIPMENT_NAMES.includes(v));
  if (invalid.length)
    throw new ServiceError(
      `Equipamento inválido: ${invalid.join(", ")}. Opções: ${EQUIPMENT_NAMES.join(", ")}.`, 422);
  return clean;
}

function createFitMundiService({ db, env = process.env, notifyDeveloper,
  fetchImpl, smtpSend, logger } = {}) {
  if (!db) throw new Error("createFitMundiService precisa do cliente Supabase.");

  async function audit(actorAccountId, organizationId, action, entity, entityId, metadata = {}) {
    try {
      await db.insert("audit_logs", {
        actor_account_id: actorAccountId || null,
        organization_id: organizationId || null,
        action, entity, entity_id: entityId ? String(entityId) : null, metadata,
      }, { returning: false });
    } catch { /* auditoria nunca derruba a operação principal */ }
  }

  async function organizationOf(account) {
    if (!account || (account.kind !== "personal" && account.kind !== "academia"))
      return null;
    return db.selectOne("organizations", {
      select: "*", owner_account_id: eq(account.id), order: "created_at.asc",
    });
  }
  async function selfUser(accountId) {
    return db.selectOne("users", {
      select: "*", account_id: eq(accountId), order: "created_at.asc",
    });
  }
  async function goalsOf(userId) {
    if (!userId) return [];
    const rows = await db.select("user_goals", {
      select: "goal_code,position,role", user_id: eq(userId), order: "position.asc",
    });
    return (rows || []).map((r) => r.goal_code);
  }
  async function saveGoals(userId, goals) {
    const valid = rules.validateGoals(goals);
    if (!valid.ok) fail(valid.error, 422, "invalid_goals");
    await db.removeWhere("user_goals", { user_id: eq(userId) });
    const roles = ["principal", "secundario", "fortalecimento"];
    // Posição/role pela função de cada objetivo, não só pela ordem.
    const { principal, secondary, emphasis } = valid.roles;
    const ordered = [
      principal && { goal_code: principal, role: "principal" },
      secondary && { goal_code: secondary, role: "secundario" },
      emphasis && { goal_code: emphasis, role: "fortalecimento" },
    ].filter(Boolean);
    for (let i = 0; i < ordered.length; i++)
      await db.insert("user_goals", {
        user_id: userId, goal_code: ordered[i].goal_code,
        position: i + 1, role: ordered[i].role || roles[i],
      }, { returning: false });
    return valid.goals;
  }

  async function accessFor(account, organization) {
    const accountId = account.id;
    const orgId = organization && organization.id;
    const [subscriptions, trials, grants] = await Promise.all([
      db.select("subscriptions", { select: "*",
        or: orgId ? `(account_id.eq.${accountId},organization_id.eq.${orgId})`
                  : `(account_id.eq.${accountId})`,
        order: "created_at.desc" }),
      // trials nasceu sem created_at (só starts_at/ends_at): ordenar por
      // starts_at, coluna que sempre existiu. A migração
      // 20261214000400 adiciona created_at/updated_at ao banco, mas o
      // cadastro não pode depender dela para funcionar.
      db.select("trials", { select: "*",
        or: orgId ? `(account_id.eq.${accountId},organization_id.eq.${orgId})`
                  : `(account_id.eq.${accountId})`,
        order: "starts_at.desc" }),
      db.select("developer_access_grants", { select: "*",
        or: orgId ? `(account_id.eq.${accountId},organization_id.eq.${orgId})`
                  : `(account_id.eq.${accountId})`,
        order: "created_at.desc" }),
    ]);
    const now = Date.now();
    const activeSub = (subscriptions || []).find((s) =>
      s.status === "active" && (!s.current_period_end ||
        new Date(s.current_period_end).getTime() > now));
    const activeTrial = (trials || []).find((t) =>
      new Date(t.ends_at).getTime() > now);
    const activeGrant = (grants || []).find((g) =>
      !g.revoked_at && new Date(g.ends_at).getTime() > now);
    const status = rules.accessStatus({
      subscriptionActive: Boolean(activeSub),
      trialEndsAt: activeTrial && activeTrial.ends_at,
      grantEndsAt: activeGrant && activeGrant.ends_at,
      grantRevokedAt: activeGrant && activeGrant.revoked_at,
    });
    const cref = rules.personalCpfAccess(account);
    const registration = rules.registrationAccess(account);
    return {
      ...status,
      registrationStatus: registration.status,
      registrationApproved: registration.approved,
      registrationMessage: registration.message,
      panelReleased: cref.panelReleased && registration.approved,
      crefStatus: account.cref_status || null,
      subscription: activeSub || null,
      plan: activeSub ? planByCode(activeSub.plan_code) : null,
      trial: activeTrial || null,
      trialEndsAt: activeTrial ? activeTrial.ends_at : null,
      grant: activeGrant || null,
      grantEndsAt: activeGrant ? activeGrant.ends_at : null,
      // Uso só com cadastro aprovado (+ CREF aprovado no Personal CPF).
      usable: registration.approved && status.active && cref.panelReleased,
    };
  }

  function publicAccount(account, user, organization, access, goals) {
    return {
      id: account.id, kind: account.kind, modality: account.kind,
      email: account.email, name: user ? user.full_name : null,
      businessName: organization ? organization.legal_name : account.business_name || null,
      isPlatformOwner: Boolean(account.is_platform_owner),
      registrationStatus: rules.registrationAccess(account).status,
      registrationReviewedAt: account.registration_reviewed_at || null,
      registrationNote: account.registration_review_note || null,
      cref: account.cref || null, crefState: account.cref_state || null,
      crefStatus: account.cref_status || null,
      crefReviewNote: account.cref_review_note || null,
      organizationId: organization ? organization.id : null,
      userId: user ? user.id : null,
      sex: user ? sexFromDb(user.sex) : null,
      goals: goals || [],
      bodyFocus: user ? user.body_focus || [] : [],
      daysPerWeek: user ? user.training_days_per_week : null,
      experience: user ? user.experience_level : null,
      durationMin: user ? user.session_minutes : null,
      heightCm: user ? user.height_cm : null,
      weightKg: user ? user.current_weight_kg : null,
      equipmentPreference: user ? user.equipment_preference || [] : [],
      access,
    };
  }

  async function accountBundle(account) {
    const [organization, user] = await Promise.all([
      organizationOf(account), selfUser(account.id)]);
    const [access, goals] = await Promise.all([
      accessFor(account, organization), user ? goalsOf(user.id) : []]);
    return { account, organization, user, access, goals,
             public: publicAccount(account, user, organization, access, goals) };
  }

  // ---------- Cadastro / login ----------
  async function register(input = {}) {
    const modality = input.modality || input.kind;
    if (!["individual", "personal", "academia"].includes(modality))
      fail("Modalidade deve ser Individual, Personal ou Academia.", 422);
    const name = String(input.name || "").trim();
    const email = String(input.email || "").trim().toLowerCase();
    const password = String(input.password || "");
    if (name.split(/\s+/).length < 2) fail("Informe seu nome completo.", 422);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail("E-mail inválido.", 422);
    if (password.length < 8) fail("Crie uma senha com pelo menos 8 caracteres.", 422);
    if (!docs.validCpf(input.cpf)) fail("CPF inválido. Confira os números.", 422);
    const cpfHash = docs.documentHash(input.cpf, env);
    const existingCpf = await db.selectOne("cpf_registry", {
      select: "account_id", cpf_hash: eq(cpfHash) });
    if (existingCpf)
      fail("Este CPF já tem conta no FitMundi. Entre com seu e-mail e senha.", 409, "cpf_already_registered");
    const existingEmail = await db.selectOne("accounts", {
      select: "id", email: eq(email) });
    if (existingEmail) fail("Este e-mail já tem conta. Faça login.", 409, "email_already_registered");

    const isOrg = modality === "personal" || modality === "academia";
    const hasCnpj = Boolean(input.cnpj && docs.onlyDigits(input.cnpj));
    let crefData = null;
    if (modality === "academia" && !hasCnpj)
      fail("Academia/empresa cadastra com CNPJ.", 422);
    if (isOrg && hasCnpj && !docs.validCnpj(input.cnpj))
      fail("CNPJ inválido. Confira os números.", 422);
    if (modality === "personal" && !hasCnpj) {
      const valid = rules.validateCrefRequest({
        name, cref: input.cref, crefState: input.crefState });
      if (!valid.ok) fail(valid.error, 422, "cref_required");
      crefData = valid;
    }
    if (isOrg && hasCnpj && !String(input.businessName || "").trim())
      fail("Informe o nome da academia/empresa ou do personal.", 422);
    let cnpjHash = null;
    if (hasCnpj) {
      cnpjHash = docs.documentHash(input.cnpj, env);
      const existingOrg = await db.selectOne("organizations", {
        select: "id", cnpj_hash: eq(cnpjHash) });
      if (existingOrg) fail("Este CNPJ já tem conta no FitMundi.", 409, "cnpj_already_registered");
    }
    const goalsInput = input.goals && input.goals.length ? input.goals : null;
    if (goalsInput) {
      const valid = rules.validateGoals(goalsInput);
      if (!valid.ok) fail(valid.error, 422, "invalid_goals");
    }
    const focus = rules.validateBodyFocus(input.bodyFocus, input.sex);
    if (!focus.ok) fail(focus.error, 422);
    const hw = rules.validateHeightWeight(input);
    if (!hw.ok) fail(hw.error, 422);

    const authUser = await db.authCreateUser({
      email, password,
      userMetadata: { name, modality },
      emailConfirm: input.emailConfirm !== false,
    });
    let account = null;
    try {
      account = await db.insert("accounts", {
        auth_user_id: authUser.id, kind: modality, email,
        business_name: input.businessName || null,
        phone: input.phone || input.whatsapp || null,
        cref: crefData ? crefData.cref : (input.cref || null),
        cref_state: crefData ? crefData.crefState : (input.crefState || null),
        cref_status: crefData ? "pendente" : null,
        // Toda modalidade nasce pendente: só usa após o desenvolvedor aprovar.
        registration_status: "pendente",
        status: "active",
      });
      await db.insert("cpf_registry", {
        cpf_hash: cpfHash, account_id: account.id,
        cpf_encrypted: docs.toByteaHex(docs.encryptDocument(input.cpf, env)),
        cpf_last2: docs.onlyDigits(input.cpf).slice(-2),
        ebook_purchase_ref: input.ebookPurchaseRef ||
          (input.ebookPurchased ? "ebook_purchased" : null),
      }, { returning: false });

      let organization = null;
      if (isOrg && hasCnpj) {
        organization = await db.insert("organizations", {
          owner_account_id: account.id, kind: modality,
          legal_name: String(input.businessName).trim(),
          document_type: "cnpj", cnpj_hash: cnpjHash,
          cnpj_encrypted: docs.toByteaHex(docs.encryptDocument(input.cnpj, env)),
          cnpj_last2: docs.onlyDigits(input.cnpj).slice(-2),
        });
      }
      const user = await db.insert("users", {
        account_id: account.id,
        organization_id: organization ? organization.id : null,
        full_name: name, sex: sexToDb(input.sex),
        birth_date: input.birthDate || null,
        phone: input.phone || null, whatsapp: input.whatsapp || input.phone || null,
        training_days_per_week: input.daysPerWeek || null,
        experience_level: input.experience || null,
        session_minutes: input.durationMin || null,
        height_cm: hw.heightCm, current_weight_kg: hw.weightKg,
        body_focus: focus.bodyFocus,
        equipment_preference: validateEquipmentPreference(input.equipmentPreference),
      });
      if (goalsInput) await saveGoals(user.id, goalsInput);

      // Teste grátis de 7 dias NÃO começa no cadastro: começa quando o
      // desenvolvedor aprovar (developerReviewRegistration), para o tempo
      // de análise não comer o teste. Personal por CPF: painel/teste só
      // depois também da aprovação do CREF.
      await audit(account.id, organization && organization.id,
        "account_registered", "accounts", account.id, { modality });
      // Aviso ao desenvolvedor (push no celular + e-mail de reserva).
      // Sem VAPID/SMTP configurados, só registra em log. Falha do aviso
      // NUNCA quebra nem atrasa além dos timeouts o cadastro.
      try {
        const notify = notifyDeveloper ||
          ((info) => notifications.notifyDeveloperNewRegistration(
            { db, env, fetchImpl, smtpSend, logger }, info));
        await notify({ accountId: account.id, name, email, modality,
          businessName: input.businessName || null });
      } catch (err) {
        const log = logger && logger.warn ? logger.warn : console.warn;
        log(`[FitMundi aviso] falha inesperada no aviso: ${err.message}`);
      }
      const bundle = await accountBundle(account);
      return { account: bundle.public, registrationStatus: "pendente",
        message: "Cadastro recebido e em análise. O desenvolvedor precisa aprovar seu cadastro para você utilizar o aplicativo; o teste grátis da sua modalidade começa na aprovação."
          + (crefData ? " Seu CREF também entrou em verificação." : "") };
    } catch (err) {
      if (!account) { try { await db.authDeleteUser(authUser.id); } catch {} }
      throw err;
    }
  }

  async function login({ email, password } = {}) {
    let session;
    try {
      session = await db.authSignIn({
        email: String(email || "").trim().toLowerCase(),
        password: String(password || "") });
    } catch (err) {
      if (isAuthRejected(err))
        fail("E-mail ou senha incorretos.", 401, "invalid_credentials");
      throw err;
    }
    const authUserId = session.user && session.user.id;
    const account = await db.selectOne("accounts", {
      select: "*", auth_user_id: eq(authUserId) });
    if (!account) fail("Conta não encontrada para este login.", 404);
    const bundle = await accountBundle(account);
    const registration = rules.registrationAccess(account);
    return {
      accessToken: session.access_token, refreshToken: session.refresh_token,
      expiresIn: session.expires_in, expiresAt: accessExpiresAt(session),
      account: bundle.public,
      registrationStatus: registration.status,
      // Pendente/negado: login reconhece, mas o uso não é liberado
      // (rotas de uso respondem 403 até o desenvolvedor aprovar).
      usable: bundle.access.usable, message: registration.message,
    };
  }

  // Aluno cadastrado: CPF + código de acesso (sessão própria do backend).
  async function studentLogin({ cpf, accessCode } = {}) {
    if (!docs.validCpf(cpf)) fail("CPF inválido.", 422);
    const cpfHash = docs.documentHash(cpf, env);
    const user = await db.selectOne("users", {
      select: "*", cpf_hash: eq(cpfHash) });
    if (!user || !verifyAccessCode(accessCode, user.access_code_hash))
      fail("CPF ou código de acesso incorreto.", 401, "invalid_credentials");
    await requireOrganizationApproved(user.organization_id);
    const token = `fm_${crypto.randomBytes(32).toString("base64url")}`;
    const refreshToken = `fmr_${crypto.randomBytes(32).toString("base64url")}`;
    const expiresAt = addDaysIso(nowIso(), 30);
    const refreshExpiresAt = addDaysIso(nowIso(), 90);
    await db.insert("app_sessions", {
      token_hash: hashToken(token), user_id: user.id,
      organization_id: user.organization_id,
      expires_at: expiresAt,
      refresh_token_hash: hashToken(refreshToken),
      refresh_expires_at: refreshExpiresAt,
    }, { returning: false });
    return { accessToken: token, refreshToken, expiresIn: 30 * 86400,
      expiresAt, refreshExpiresAt, student: await publicStudent(user) };
  }

  // Renovação de sessão: conta usa o refresh do Supabase Auth; aluno
  // cadastrado usa o refresh próprio (rotação: o antigo deixa de valer).
  async function refreshSession({ refreshToken } = {}) {
    const token = String(refreshToken || "");
    if (!token) failSessionExpired();
    if (token.startsWith("fmr_")) {
      const session = await db.selectOne("app_sessions", {
        select: "*", refresh_token_hash: eq(hashToken(token)) });
      if (!session || session.revoked_at || !session.refresh_expires_at ||
          new Date(session.refresh_expires_at).getTime() <= Date.now())
        failSessionExpired();
      const user = await db.selectOne("users",
        { select: "*", id: eq(session.user_id) });
      if (!user) fail("Aluno não encontrado.", 404);
      await requireOrganizationApproved(user.organization_id);
      const accessToken = `fm_${crypto.randomBytes(32).toString("base64url")}`;
      const newRefresh = `fmr_${crypto.randomBytes(32).toString("base64url")}`;
      const expiresAt = addDaysIso(nowIso(), 30);
      const refreshExpiresAt = addDaysIso(nowIso(), 90);
      // Rotação condicional: só troca se o refresh guardado ainda for o
      // apresentado. Dois refreshes ao mesmo tempo com o mesmo token: um
      // vence; o outro recebe session_expired em vez de invalidar o novo
      // token do vencedor (o site deve fazer UM refresh por vez e sempre
      // guardar o refreshToken mais novo).
      const rotated = await db.update("app_sessions",
        { id: eq(session.id), refresh_token_hash: eq(hashToken(token)) }, {
          token_hash: hashToken(accessToken),
          expires_at: expiresAt,
          refresh_token_hash: hashToken(newRefresh),
          refresh_expires_at: refreshExpiresAt,
        });
      if (!Array.isArray(rotated) || rotated.length === 0)
        failSessionExpired();
      return { accessToken, refreshToken: newRefresh,
        expiresIn: 30 * 86400, expiresAt, refreshExpiresAt,
        student: await publicStudent(user) };
    }
    let session;
    try { session = await db.authRefresh(token); }
    catch (err) {
      // Refresh recusado (vencido/revogado/já rotacionado): login de novo.
      // Rede/5xx: propaga (502) p/ o site tentar depois sem deslogar.
      if (isAuthRejected(err)) failSessionExpired();
      throw err;
    }
    if (!session || !session.access_token || !session.refresh_token)
      failSessionExpired();
    const authUserId = session.user && session.user.id;
    const account = await db.selectOne("accounts", {
      select: "*", auth_user_id: eq(authUserId) });
    if (!account) fail("Conta não encontrada para este login.", 404);
    const bundle = await accountBundle(account);
    const registration = rules.registrationAccess(account);
    return { accessToken: session.access_token,
      refreshToken: session.refresh_token, expiresIn: session.expires_in,
      expiresAt: accessExpiresAt(session),
      account: bundle.public, registrationStatus: registration.status,
      usable: bundle.access.usable, message: registration.message };
  }

  // ---------- Senha: esqueci / redefinir pelo link / trocar logado ----------
  // Link do e-mail volta p/ o site com #access_token=...&type=recovery;
  // a tela lê o token do hash e chama POST /auth/reset-password.
  const DEFAULT_RESET_REDIRECT =
    "https://usefitmundi.com.br/?auth=recovery";
  function passwordResetRedirectUrl() {
    const configured = String(env.PASSWORD_RESET_REDIRECT_URL || "").trim();
    if (!configured) return DEFAULT_RESET_REDIRECT;
    try {
      const url = new URL(configured);
      const okHost = ["usefitmundi.com.br", "www.usefitmundi.com.br"]
        .includes(url.hostname);
      const okLocal = ["localhost", "127.0.0.1"].includes(url.hostname);
      if ((okHost && url.protocol === "https:") ||
          (okLocal && url.protocol === "http:")) return url.toString();
    } catch { /* cai no padrão */ }
    return DEFAULT_RESET_REDIRECT;
  }
  function validateNewPassword(newPassword, confirmPassword) {
    const password = String(newPassword || "");
    if (password.length < 8)
      fail("Crie uma senha com pelo menos 8 caracteres.", 422, "weak_password");
    if (confirmPassword !== undefined && confirmPassword !== null &&
        String(confirmPassword) !== password)
      fail("A confirmação não bate com a nova senha.", 422,
        "password_confirmation_mismatch");
    return password;
  }
  // Claims do JWT (o token já é validado no Supabase via authGetUser):
  // sessão de recovery traz amr com método "recovery".
  function tokenClaims(accessToken) {
    try {
      const payload = String(accessToken).split(".")[1];
      if (!payload) return null;
      return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    } catch { return null; }
  }
  function tokenAuthMethods(accessToken) {
    const claims = tokenClaims(accessToken);
    if (!claims || !Array.isArray(claims.amr)) return null;
    return claims.amr.map((a) => (a && a.method) || a);
  }

  // Esqueci minha senha: resposta SEMPRE igual, exista ou não a conta
  // (não revela e-mail cadastrado). Quem envia é o Supabase Auth.
  async function requestPasswordReset({ email } = {}) {
    const clean = String(email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean))
      fail("Informe um e-mail válido.", 422, "invalid_email");
    try {
      await db.authRecoverPassword({
        email: clean, redirectTo: passwordResetRedirectUrl() });
    } catch { /* genérico de propósito: não revelar existência/erro */ }
    return { ok: true,
      message: "Se este e-mail tiver conta no FitMundi, você vai receber " +
        "um link para redefinir a senha. Confira também o spam." };
  }

  // Conclui a redefinição com o token de recovery do link do e-mail.
  async function completePasswordReset(input = {}) {
    const accessToken = String(input.accessToken || input.token || "");
    const password = validateNewPassword(
      input.newPassword || input.password, input.confirmPassword);
    if (!accessToken || accessToken.startsWith("fm_"))
      fail("Link de redefinição inválido ou expirado. Peça um novo em " +
        "\"Esqueci minha senha\".", 401, "password_reset_link_invalid");
    const methods = tokenAuthMethods(accessToken);
    if (methods && !methods.includes("recovery"))
      fail("Este link não é de redefinição de senha. Para trocar a senha " +
        "logado, use Perfil > Trocar senha.", 401,
        "password_reset_link_invalid");
    let authUser;
    try { authUser = await db.authGetUser(accessToken); }
    catch {
      fail("Link de redefinição inválido ou expirado. Peça um novo em " +
        "\"Esqueci minha senha\".", 401, "password_reset_link_invalid");
    }
    const account = await db.selectOne("accounts", {
      select: "*", auth_user_id: eq(authUser.id) });
    if (!account)
      fail("Link de redefinição inválido ou expirado. Peça um novo em " +
        "\"Esqueci minha senha\".", 401, "password_reset_link_invalid");
    try {
      await db.authUpdatePassword(accessToken, { password });
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403))
        fail("Link de redefinição inválido ou expirado. Peça um novo em " +
          "\"Esqueci minha senha\".", 401, "password_reset_link_invalid");
      if (err && err.status === 422)
        fail("Senha recusada: use pelo menos 8 caracteres e diferente " +
          "da anterior.", 422, "weak_password");
      throw err;
    }
    await audit(account.id, null, "password_reset_completed",
      "accounts", account.id, {});
    return { ok: true,
      message: "Senha redefinida. Entre com seu e-mail e a nova senha." };
  }

  // Trocar senha logado (Perfil): exige a senha atual (ou o código nonce
  // enviado por e-mail) além da sessão válida — token roubado não basta.
  async function changePassword(auth, input = {}, accessToken) {
    if (!auth || !auth.account)
      fail("Aluno cadastrado entra com CPF e código de acesso: peça um " +
        "código novo ao seu personal/academia.", 403,
        "student_access_code_only");
    const password = validateNewPassword(
      input.newPassword || input.password, input.confirmPassword);
    const currentPassword = String(input.currentPassword || "");
    const nonce = String(input.nonce || "").trim();
    if (!currentPassword && !nonce)
      fail("Informe sua senha atual para trocar a senha.", 422,
        "current_password_required");
    if (currentPassword && currentPassword === password)
      fail("A nova senha precisa ser diferente da atual.", 422,
        "password_unchanged");
    if (!accessToken || String(accessToken).startsWith("fm_"))
      failSessionExpired();
    if (currentPassword) {
      try {
        await db.authSignIn({ email: auth.account.email,
          password: currentPassword });
      } catch {
        fail("Senha atual incorreta.", 401, "current_password_incorrect");
      }
    }
    try {
      await db.authUpdatePassword(accessToken, {
        password, currentPassword: currentPassword || undefined,
        nonce: nonce || undefined });
    } catch (err) {
      if (err && err.status === 422)
        fail("Não foi possível trocar: confira a senha atual/código e " +
          "use uma nova senha com pelo menos 8 caracteres.", 422,
          "password_change_rejected");
      if (err && (err.status === 401 || err.status === 403))
        failSessionExpired();
      throw err;
    }
    await audit(auth.account.id, null, "password_changed",
      "accounts", auth.account.id, {});
    return { ok: true,
      message: "Senha alterada. As outras sessões foram encerradas." };
  }

  // Código por e-mail p/ confirmar a troca quando o Supabase exigir
  // reautenticação (secure password change / sessão antiga).
  async function requestPasswordReauthentication(auth, accessToken) {
    if (!auth || !auth.account)
      fail("Aluno cadastrado entra com CPF e código de acesso.", 403,
        "student_access_code_only");
    if (!accessToken || String(accessToken).startsWith("fm_"))
      failSessionExpired();
    await db.authReauthenticate(accessToken);
    return { ok: true,
      message: "Enviamos um código de confirmação para o seu e-mail." };
  }

  async function authenticate(token) {
    if (!token) failSessionExpired();
    if (String(token).startsWith("fm_")) {
      const session = await db.selectOne("app_sessions", {
        select: "*", token_hash: eq(hashToken(token)) });
      if (!session || session.revoked_at || !session.expires_at ||
          new Date(session.expires_at).getTime() <= Date.now())
        failSessionExpired();
      const user = await db.selectOne("users", { select: "*", id: eq(session.user_id) });
      if (!user) fail("Aluno não encontrado.", 404);
      await requireOrganizationApproved(user.organization_id);
      return { kind: "enrolled_student", user,
               organizationId: user.organization_id, account: null };
    }
    // JWT de conta vence rápido (~1h no Supabase): treino longo, celular
    // bloqueado ou app reaberto no dia seguinte chegam aqui vencidos.
    // exp vencido ou recusa do Supabase = 401 session_expired (o site
    // renova pelo refresh e repete), nunca o erro cru "invalid JWT".
    const claims = tokenClaims(token);
    if (claims && Number(claims.exp) &&
        Number(claims.exp) * 1000 <= Date.now())
      failSessionExpired();
    let authUser;
    try { authUser = await db.authGetUser(token); }
    catch (err) {
      if (err && [401, 403].includes(Number(err.status)))
        failSessionExpired();
      throw err; // rede/5xx não desloga ninguém
    }
    if (!authUser || !authUser.id) failSessionExpired();
    const account = await db.selectOne("accounts", {
      select: "*", auth_user_id: eq(authUser.id) });
    if (!account) fail("Conta não encontrada para este login.", 404);
    const bundle = await accountBundle(account);
    return { kind: account.kind, account, organization: bundle.organization,
             user: bundle.user, access: bundle.access, goals: bundle.goals,
             public: bundle.public };
  }

  async function publicStudent(user) {
    const goals = await goalsOf(user.id);
    return {
      id: user.id, name: user.full_name, sex: sexFromDb(user.sex),
      email: user.email || null, phone: user.phone || null,
      whatsapp: user.whatsapp || user.phone || null,
      cpfMasked: user.cpf_last2 ? `***.***.***-${user.cpf_last2}` : null,
      organizationId: user.organization_id,
      goals, bodyFocus: user.body_focus || [],
      daysPerWeek: user.training_days_per_week,
      experience: user.experience_level, durationMin: user.session_minutes,
      heightCm: user.height_cm, weightKg: user.current_weight_kg,
      equipmentPreference: user.equipment_preference || [],
      // Perfil total do aluno (painel Personal/Academia)
      trainingHistory: user.training_history || null,
      trainingTime: user.training_time || null,
      planType: user.plan_type || null,
      planFrequency: user.plan_frequency || null,
      otherActivity: user.other_activity, otherActivityText: user.other_activity_text || null,
      bodyProblem: user.body_problem, bodyProblemText: user.body_problem_text || null,
      objectiveNote: user.objective_note || null,
      active: user.active !== false,
    };
  }

  function requireApproved(auth) {
    if (!auth.account) return; // aluno cadastrado: checado pela organização
    const registration = rules.registrationAccess(auth.account);
    if (!registration.approved)
      fail(registration.message, 403,
        registration.denied ? "registration_denied" : "registration_pending");
  }
  async function requireOrganizationApproved(organizationId) {
    if (!organizationId) return;
    const org = await db.selectOne("organizations", {
      select: "*", id: eq(organizationId) });
    if (!org) return;
    const owner = await db.selectOne("accounts", {
      select: "*", id: eq(org.owner_account_id) });
    const registration = rules.registrationAccess(owner);
    if (owner && !registration.approved)
      fail(registration.message, 403,
        registration.denied ? "registration_denied" : "registration_pending");
  }
  function requirePanel(auth) {
    requireApproved(auth);
    if (!auth.account || !["personal", "academia"].includes(auth.account.kind))
      fail("Área do painel é só para Personal/Academia.", 403);
    const cref = rules.personalCpfAccess(auth.account);
    if (!cref.panelReleased) fail(cref.message, 403, "cref_not_approved");
    if (!auth.organization) fail("Organização não encontrada para esta conta.", 404);
    return auth.organization;
  }
  function requireOwner(auth) {
    if (!auth.account || !auth.account.is_platform_owner)
      fail("Apenas o proprietário acessa a área do desenvolvedor.", 403);
  }

  // ---------- Perfil do aluno/individual ----------
  async function updateProfile(auth, input = {}) {
    const user = auth.user;
    if (!user) fail("Perfil não encontrado.", 404);
    if (auth.kind === "enrolled_student")
      fail("Seu perfil e treino são definidos pelo seu profissional.", 403);
    const patch = {};
    if (input.name) patch.full_name = String(input.name).trim();
    if (input.sex) patch.sex = sexToDb(input.sex);
    if (input.phone !== undefined) patch.phone = input.phone || null;
    if (input.whatsapp !== undefined) patch.whatsapp = input.whatsapp || null;
    if (input.daysPerWeek !== undefined) patch.training_days_per_week = input.daysPerWeek;
    if (input.experience !== undefined) patch.experience_level = input.experience;
    if (input.durationMin !== undefined) patch.session_minutes = input.durationMin;
    if (input.equipmentPreference !== undefined)
      patch.equipment_preference =
        validateEquipmentPreference(input.equipmentPreference);
    if (input.bodyFocus !== undefined) {
      const focus = rules.validateBodyFocus(input.bodyFocus, input.sex || sexFromDb(user.sex));
      if (!focus.ok) fail(focus.error, 422);
      patch.body_focus = focus.bodyFocus;
    }
    // Altura e peso: únicos campos corporais do perfil (opcionais).
    if (input.heightCm !== undefined || input.weightKg !== undefined) {
      const hw = rules.validateHeightWeight({
        heightCm: input.heightCm !== undefined ? input.heightCm : user.height_cm,
        weightKg: input.weightKg !== undefined ? input.weightKg : user.current_weight_kg,
      });
      if (!hw.ok) fail(hw.error, 422);
      patch.height_cm = hw.heightCm; patch.current_weight_kg = hw.weightKg;
    }
    let updated = user;
    if (Object.keys(patch).length) {
      const rows = await db.update("users", { id: eq(user.id) }, patch);
      updated = rows[0] || { ...user, ...patch };
      if (patch.height_cm !== undefined || patch.current_weight_kg !== undefined)
        await db.insert("body_measurements", {
          user_id: user.id, organization_id: user.organization_id,
          weight_kg: updated.current_weight_kg, height_cm: updated.height_cm,
          measurements: {}, // medidas antigas preservadas; perfil só altura/peso
        }, { returning: false });
    }
    let goals = await goalsOf(user.id);
    if (input.goals !== undefined) goals = await saveGoals(user.id, input.goals);
    const north = rules.northTips({
      heightCm: updated.height_cm, weightKg: updated.current_weight_kg, goals });
    return { profile: await publicStudent(updated), goals, north };
  }

  async function updateCrefRequest(auth, input = {}) {
    if (!auth.account || auth.account.kind !== "personal")
      fail("Só Personal por CPF envia CREF.", 403);
    const valid = rules.validateCrefRequest({
      name: input.name || (auth.user && auth.user.full_name),
      cref: input.cref, crefState: input.crefState });
    if (!valid.ok) fail(valid.error, 422);
    const rows = await db.update("accounts", { id: eq(auth.account.id) }, {
      cref: valid.cref, cref_state: valid.crefState, cref_status: "pendente",
      cref_reviewed_at: null, cref_review_note: null,
    });
    if (input.name && auth.user)
      await db.update("users", { id: eq(auth.user.id) },
        { full_name: String(input.name).trim() });
    return { account: rows[0], message:
      "Dados enviados para verificação. Assim que o proprietário conferir nome, número e situação ativa na consulta oficial CONFEF/CREF e aprovar, o painel Personal libera." };
  }

  // ---------- Painel: alunos (perfil total) ----------
  async function listStudents(auth, { search } = {}) {
    const org = requirePanel(auth);
    const enrollments = await db.select("enrollments", {
      select: "*", organization_id: eq(org.id), order: "enrolled_at.asc" });
    const ids = (enrollments || []).map((e) => e.student_user_id);
    if (!ids.length) return { students: [] };
    const users = await db.select("users", {
      select: "*", id: inList(ids), order: "full_name.asc" });
    let students = [];
    for (const user of users || []) students.push(await publicStudent(user));
    const q = String(search || "").trim().toLowerCase();
    if (q) students = students.filter((s) =>
      s.name.toLowerCase().includes(q) ||
      s.goals.some((g) => G.goalLabel(g).toLowerCase().includes(q)));
    return { students };
  }

  function studentPatch(input, { creating = false } = {}) {
    const patch = {};
    const map = {
      name: "full_name", email: "email", phone: "phone", whatsapp: "whatsapp",
      birthDate: "birth_date", daysPerWeek: "training_days_per_week",
      experience: "experience_level", durationMin: "session_minutes",
      trainingHistory: "training_history", trainingTime: "training_time",
      planType: "plan_type", planFrequency: "plan_frequency",
      otherActivity: "other_activity", otherActivityText: "other_activity_text",
      bodyProblem: "body_problem", bodyProblemText: "body_problem_text",
      objectiveNote: "objective_note", active: "active",
    };
    for (const [from, to] of Object.entries(map))
      if (input[from] !== undefined) patch[to] = input[from];
    if (input.sex !== undefined) patch.sex = sexToDb(input.sex);
    if (input.equipmentPreference !== undefined)
      patch.equipment_preference =
        validateEquipmentPreference(input.equipmentPreference);
    if (input.bodyFocus !== undefined) {
      const focus = rules.validateBodyFocus(input.bodyFocus, input.sex);
      if (!focus.ok) fail(focus.error, 422);
      patch.body_focus = focus.bodyFocus;
    }
    if (input.heightCm !== undefined || input.weightKg !== undefined) {
      const hw = rules.validateHeightWeight(input);
      if (!hw.ok) fail(hw.error, 422);
      patch.height_cm = hw.heightCm; patch.current_weight_kg = hw.weightKg;
    }
    if (input.otherActivity === true && !String(input.otherActivityText || "").trim())
      fail("Conte qual é a outra atividade física do aluno, ou marque Não.", 422);
    if (input.bodyProblem === true && !String(input.bodyProblemText || "").trim())
      fail("Se tem problema em alguma parte do corpo, conte pra nós onde é.", 422);
    if (creating && !String(input.name || "").trim())
      fail("Informe o nome do aluno.", 422);
    return patch;
  }

  async function createStudent(auth, input = {}) {
    const org = requirePanel(auth);
    const access = auth.access;
    const enrollments = await db.select("enrollments", {
      select: "id", organization_id: eq(org.id), status: eq("active") });
    const inTrial = Boolean(access.trial) && !access.subscription;
    const limit = access.plan ? access.plan.studentLimit
      : inTrial ? TRIAL.panelStudentLimit : null;
    // Liberação do desenvolvedor também libera o painel no teste.
    const can = rules.canAddStudent({
      inTrial: inTrial || Boolean(access.grant),
      currentStudents: (enrollments || []).length,
      planStudentLimit: limit, panelReleased: access.panelReleased });
    if (!can.ok && !access.subscription && !access.trial && !access.grant)
      fail("Teste encerrado. Assine um plano para cadastrar alunos. Nenhum dado foi apagado.", 403, "subscription_required");
    if (!can.ok) fail(can.error, 403, "student_limit");
    let cpfFields = {};
    if (input.cpf) {
      if (!docs.validCpf(input.cpf)) fail("CPF do aluno inválido.", 422);
      const cpfHash = docs.documentHash(input.cpf, env);
      const existing = await db.selectOne("users", { select: "id", cpf_hash: eq(cpfHash) });
      if (existing) fail("Este CPF já está cadastrado como aluno.", 409);
      cpfFields = { cpf_hash: cpfHash,
        cpf_encrypted: docs.toByteaHex(docs.encryptDocument(input.cpf, env)),
        cpf_last2: docs.onlyDigits(input.cpf).slice(-2) };
    }
    const accessCode = input.accessCode ||
      String(crypto.randomInt(100000, 999999));
    const user = await db.insert("users", {
      organization_id: org.id, ...studentPatch(input, { creating: true }),
      ...cpfFields, access_code_hash: hashAccessCode(accessCode),
    });
    await db.insert("enrollments", {
      organization_id: org.id, student_user_id: user.id, status: "active",
    }, { returning: false });
    if (input.goals && input.goals.length) await saveGoals(user.id, input.goals);
    await audit(auth.account.id, org.id, "student_created", "users", user.id);
    return { student: await publicStudent(user),
      accessCode, // mostrar uma vez ao profissional p/ entregar ao aluno
      message: "Aluno cadastrado. Ele entra com CPF + código de acesso, vê o treino pronto e não vê preços." };
  }

  async function updateStudent(auth, studentId, input = {}) {
    const org = requirePanel(auth);
    const enrollment = await db.selectOne("enrollments", {
      select: "*", organization_id: eq(org.id), student_user_id: eq(studentId) });
    if (!enrollment) fail("Aluno não encontrado nesta conta.", 404);
    const rows = await db.update("users", { id: eq(studentId) }, studentPatch(input));
    if (input.goals !== undefined) await saveGoals(studentId, input.goals);
    return { student: await publicStudent(rows[0]) };
  }

  async function studentProfile(auth, studentId) {
    const org = requirePanel(auth);
    const enrollment = await db.selectOne("enrollments", {
      select: "*", organization_id: eq(org.id), student_user_id: eq(studentId) });
    if (!enrollment) fail("Aluno não encontrado nesta conta.", 404);
    const user = await db.selectOne("users", { select: "*", id: eq(studentId) });
    return { student: await publicStudent(user) };
  }

  // ---------- Treino: semana, finalizar, presença, calendário ----------
  async function myWeek(auth) {
    return myWeekFromDatabase(auth);
  }

  // Presença automática do dia, sem duplicar: se já existe presença do
  // dia (automática ou manual do profissional), devolve a existente.
  async function ensureAutomaticAttendance(auth, user, session, input,
      startedAt, finishedAt) {
    const attendance = rules.automaticAttendance({
      startedAt, finishedAt, intensity: input.intensity || session.intensity });
    if (!attendance.ok) return null;
    const findExisting = () => db.selectOne("attendance", {
      select: "*", student_user_id: eq(user.id),
      attended_on: eq(attendance.attendedOn) });
    const existing = await findExisting();
    if (existing) return existing;
    try {
      return await db.insert("attendance", {
        organization_id: user.organization_id || null,
        account_id: auth.account ? auth.account.id : null,
        student_user_id: user.id,
        workout_id: input.workoutId || session.workout_id || null,
        workout_name: input.workoutName || session.workout_name || "Treino",
        session_id: session.id, attended_on: attendance.attendedOn,
        source: "automatic_app",
      });
    } catch (err) {
      // Corrida/dupla finalização: índice único barrou a segunda presença.
      if (isUniqueViolation(err)) {
        const row = await findExisting();
        if (row) return row;
      }
      throw err;
    }
  }

  // Finalizar é idempotente: repetir a MESMA finalização (site renovou a
  // sessão após 401 session_expired e repetiu, resposta se perdeu, toque
  // duplo) devolve a sessão já gravada com alreadyFinished: true, sem
  // duplicar histórico, séries nem presença. Chaves de reconhecimento, em
  // ordem: progressId já finalizado, progress_id/idempotency_key gravados
  // na sessão (migração 20261215000200, índices únicos) e, como reserva,
  // mesmo usuário + mesmo startedAt (+ nome) reenviado pelo site. O site
  // deve gerar um idempotencyKey (UUID) por finalização e reusar o MESMO
  // corpo/chave ao repetir.
  async function finishWorkout(auth, input = {}) {
    requireApproved(auth);
    const user = auth.user;
    if (!user) fail("Perfil não encontrado.", 404);
    const idempotencyKey = String(
      input.idempotencyKey || input.clientFinishId || "").trim() || null;
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{8,200}$/.test(idempotencyKey))
      fail("Chave de idempotência inválida.", 422, "invalid_idempotency_key");
    let progress = null;
    if (input.progressId) {
      progress = await db.selectOne("workout_progress", {
        select: "*", id: eq(input.progressId) });
      if (!progress || progress.user_id !== user.id)
        fail("Treino em andamento não encontrado.", 404);
    }
    const merged = progress ? {
      workoutId: progress.workout_id, workoutName: progress.workout_name,
      startedAt: progress.started_at, setLogs: progress.set_logs || [],
      exercisesSnapshot: progress.exercises_snapshot || [], ...input,
    } : { ...input };

    async function findFinishedSession() {
      if (progress && progress.finished_session_id) {
        const row = await db.selectOne("workout_sessions", {
          select: "*", id: eq(progress.finished_session_id) });
        if (row && row.user_id === user.id) return row;
      }
      // Colunas novas: antes da migração, a consulta falha e cai p/ a
      // reserva por startedAt (finalizar continua funcionando).
      for (const params of [
        progress && { progress_id: eq(progress.id) },
        idempotencyKey && { user_id: eq(user.id),
          idempotency_key: eq(idempotencyKey) },
      ]) {
        if (!params) continue;
        try {
          const row = await db.selectOne("workout_sessions",
            { select: "*", ...params });
          if (row && row.user_id === user.id) return row;
        } catch (err) { if (!isMissingColumn(err)) throw err; }
      }
      if (merged.startedAt) {
        const row = await db.selectOne("workout_sessions", {
          select: "*", user_id: eq(user.id),
          started_at: eq(merged.startedAt),
          workout_name: eq(merged.workoutName || "Treino") });
        if (row) return row;
      }
      return null;
    }

    async function alreadyFinishedResult(existing, { healSetLogs }) {
      // Completa o que uma falha no meio pode ter deixado faltando
      // (séries/presença/vínculo), sem criar nada duplicado.
      const setLogs = merged.setLogs || [];
      if (healSetLogs && setLogs.length) {
        const saved = await db.select("set_logs", {
          select: "id", session_id: eq(existing.id), limit: 1 });
        if (!saved || saved.length === 0)
          for (const log of setLogs)
            await db.insert("set_logs", {
              session_id: existing.id, exercise_name: log.exerciseName || null,
              set_number: log.setNumber || 1, reps: log.reps ?? null,
              load_kg: log.loadKg ?? null,
              observation: log.observation || null,
              muscle_group: log.muscle || log.muscleGroup || null,
              equipment: log.equipment || null,
            }, { returning: false });
      }
      const attendanceRow = await ensureAutomaticAttendance(
        auth, user, existing, merged,
        existing.started_at, existing.finished_at || nowIso());
      if (progress && progress.finished_session_id !== existing.id)
        await db.update("workout_progress", { id: eq(progress.id) }, {
          status: "finalizado", finished_session_id: existing.id,
          rest_ends_at: null, rest_seconds_remaining: null,
          updated_at: nowIso(), last_saved_at: nowIso(),
        });
      return { session: existing,
        totalWeightKg: existing.total_weight_kg ?? null,
        attendance: attendanceRow, alreadyFinished: true,
        message: "Este treino já tinha sido finalizado; nada foi duplicado." };
    }

    const previous = await findFinishedSession();
    if (previous) return alreadyFinishedResult(previous, { healSetLogs: true });

    const finish = rules.validateWorkoutFinish(merged);
    if (!finish.ok) fail(finish.error, 422, "intensity_required");
    const startedAt = merged.startedAt || nowIso();
    const finishedAt = merged.finishedAt || nowIso();
    const setLogs = merged.setLogs || [];
    const total = rules.totalWeightKg(setLogs);
    const sessionRow = {
      user_id: user.id, organization_id: user.organization_id || null,
      account_id: auth.account ? auth.account.id : null,
      workout_id: merged.workoutId || null,
      workout_name: merged.workoutName || "Treino",
      started_at: startedAt, finished_at: finishedAt,
      duration_seconds: merged.durationSeconds ??
        Math.max(0, Math.round((new Date(finishedAt) - new Date(startedAt)) / 1000)),
      intensity: finish.intensity, comment: finish.comment,
      total_weight_kg: total,
      exercises_snapshot: merged.exercisesSnapshot || merged.exercises || [],
      ...(progress ? { progress_id: progress.id } : {}),
      ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
    };
    let session;
    try {
      session = await db.insert("workout_sessions", sessionRow);
    } catch (err) {
      if (isMissingColumn(err) &&
          (sessionRow.progress_id || sessionRow.idempotency_key)) {
        // Migração 20261215000200 ainda não aplicada: grava sem as
        // colunas novas (a reserva por startedAt continua valendo).
        const { progress_id, idempotency_key, ...legacyRow } = sessionRow;
        session = await db.insert("workout_sessions", legacyRow);
      } else if (isUniqueViolation(err)) {
        // Outra finalização igual gravou primeiro (corrida/toque duplo).
        const existing = await findFinishedSession();
        if (existing)
          return alreadyFinishedResult(existing, { healSetLogs: false });
        throw err;
      } else throw err;
    }
    for (const log of setLogs) {
      await db.insert("set_logs", {
        session_id: session.id, exercise_name: log.exerciseName || null,
        set_number: log.setNumber || 1, reps: log.reps ?? null,
        load_kg: log.loadKg ?? null, observation: log.observation || null,
        muscle_group: log.muscle || log.muscleGroup || null,
        equipment: log.equipment || null,
      }, { returning: false });
    }
    // Presença automática: iniciou + finalizou no app = presença do dia.
    const attendanceRow = await ensureAutomaticAttendance(
      auth, user, session, { ...merged, intensity: finish.intensity },
      startedAt, finishedAt);
    if (progress)
      await db.update("workout_progress", { id: eq(progress.id) }, {
        status: "finalizado", finished_session_id: session.id,
        rest_ends_at: null, rest_seconds_remaining: null,
        updated_at: nowIso(), last_saved_at: nowIso(),
      });
    return { session, totalWeightKg: total, attendance: attendanceRow,
      alreadyFinished: false,
      message: "Treino finalizado, salvo no histórico e presença do dia marcada automaticamente." };
  }

  async function markAttendance(auth, input = {}) {
    const org = requirePanel(auth);
    const enrollment = await db.selectOne("enrollments", {
      select: "*", organization_id: eq(org.id),
      student_user_id: eq(input.studentId) });
    if (!enrollment) fail("Aluno não encontrado nesta conta.", 404);
    const row = await db.insert("attendance", {
      organization_id: org.id, student_user_id: input.studentId,
      professional_id: input.professionalId || null,
      workout_id: input.workoutId || null,
      workout_name: input.workoutName || null,
      attended_on: input.date || reportsDomain.dayKey(new Date()),
      source: "manual_professional",
    });
    return { attendance: row };
  }

  async function calendar(auth, { year, month } = {}) {
    requireApproved(auth);
    const user = auth.user;
    if (!user) fail("Perfil não encontrado.", 404);
    const y = Number(year) || new Date().getUTCFullYear();
    const m = Number(month) || new Date().getUTCMonth() + 1;
    const from = `${y}-${String(m).padStart(2, "0")}-01`;
    const to = reportsDomain.addDays(
      `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`, -1);
    const rows = await db.select("attendance", {
      select: "attended_on,source", student_user_id: eq(user.id),
      attended_on: `gte.${from}`, order: "attended_on.asc" });
    const done = (rows || []).filter((r) => r.attended_on <= to)
      .map((r) => r.attended_on);
    // Dias previstos: frequência semanal a partir de segunda (aproximação
    // visual da home; relatório usa a frequência do plano).
    const perWeek = user.training_days_per_week || 3;
    const plannedWeekdays = perWeek >= 6 ? [1, 2, 3, 4, 5, 6]
      : perWeek === 5 ? [1, 2, 3, 4, 5]
      : perWeek === 4 ? [1, 2, 4, 5]
      : perWeek === 3 ? [1, 3, 5] : [1, 4];
    return reportsDomain.calendarMonth({
      year: y, month: m, doneDates: done, plannedWeekdays });
  }

  async function createShareCard(auth, input = {}) {
    requireApproved(auth);
    const valid = rules.validateShareCard(input);
    if (!valid.ok) fail(valid.error, 422);
    if (!input.sessionId && !input.photoPath)
      return { card: valid.card, saved: false };
    if (!input.sessionId)
      fail("Crie o cartão a partir de um treino finalizado (sessionId).", 422);
    const session = await db.selectOne("workout_sessions", {
      select: "*", id: eq(input.sessionId) });
    if (!session || (auth.user && session.user_id !== auth.user.id))
      fail("Treino não encontrado.", 404);
    // Isolamento: só aceita foto da própria pasta no Storage.
    if (input.photoPath &&
        !String(input.photoPath).startsWith(`${photoOwnerKey(auth)}/`))
      fail("Foto não pertence a esta conta.", 403);
    const row = await db.insert("share_cards", {
      session_id: input.sessionId, template: valid.card.model,
      model: valid.card.model, layout: valid.card.layout,
      position: valid.card.position, font: valid.card.font,
      custom_text: valid.card.customText || null,
      user_id: auth.user ? auth.user.id : null,
      account_id: auth.account ? auth.account.id : null,
      organization_id: auth.user ? auth.user.organization_id || null : null,
      photo_path: input.photoPath || null,
      photo_bucket: input.photoBucket || "user-photos",
      photo_content_type: input.photoContentType || input.contentType || null,
      photo_size_bytes: input.photoSizeBytes ?? input.sizeBytes ?? null,
      photo_transform: input.photoTransform || {},
      workout_name: session.workout_name,
      duration_seconds: session.duration_seconds,
      total_weight_kg: session.total_weight_kg ?? null,
      card_date: reportsDomain.dayKey(session.finished_at || new Date()),
    });
    const photoUrl = await signedPhotoUrl(row);
    return { card: publicShareCard(row, photoUrl), saved: true };
  }
  async function listShareCards(auth, { sessionId, limit = 30 } = {}) {
    requireApproved(auth);
    if (!auth.user) fail("Perfil não encontrado.", 404);
    let rows = await db.select("share_cards", {
      select: "*", user_id: eq(auth.user.id), order: "created_at.desc" });
    rows = (rows || []).sort((a, b) =>
      String(b.created_at).localeCompare(String(a.created_at)));
    if (sessionId) rows = rows.filter((r) => r.session_id === sessionId);
    rows = rows.slice(0, Math.min(100, Number(limit) || 30));
    const cards = [];
    for (const row of rows)
      cards.push(publicShareCard(row, await signedPhotoUrl(row)));
    return { cards };
  }
  async function getShareCard(auth, cardId) {
    requireApproved(auth);
    const row = await db.selectOne("share_cards", {
      select: "*", id: eq(cardId) });
    if (!row || !auth.user || row.user_id !== auth.user.id)
      fail("Cartão não encontrado.", 404);
    return { card: publicShareCard(row, await signedPhotoUrl(row)) };
  }

  // ---------- Relatórios do painel ----------
  async function panelReports(auth, input = {}) {
    const org = requirePanel(auth);
    const to = input.to || reportsDomain.dayKey(new Date());
    const from = input.from || reportsDomain.addDays(to, -(Number(input.days || 30) - 1));
    const { students } = await listStudents(auth, { search: input.search });
    let selected = students;
    if (input.studentId)
      selected = students.filter((s) => String(s.id) === String(input.studentId));
    else if (input.studentName) {
      const q = String(input.studentName).trim().toLowerCase();
      selected = students.filter((s) => s.name.toLowerCase().includes(q));
    }
    const ids = selected.map((s) => s.id);
    const attendanceByStudent = {}, sessionsByStudent = {};
    if (ids.length) {
      const [attendance, sessions] = await Promise.all([
        db.select("attendance", { select: "*",
          organization_id: eq(org.id), student_user_id: inList(ids),
          attended_on: `gte.${from}`, order: "attended_on.asc" }),
        db.select("workout_sessions", { select: "*",
          organization_id: eq(org.id), user_id: inList(ids),
          finished_at: `gte.${from}T00:00:00Z`, order: "finished_at.asc" }),
      ]);
      for (const row of attendance || [])
        (attendanceByStudent[row.student_user_id] ||= []).push(row);
      for (const row of sessions || [])
        if (row.finished_at && reportsDomain.dayKey(row.finished_at) <= to)
          (sessionsByStudent[row.user_id] ||= []).push(row);
    }
    const report = reportsDomain.panelReport({
      students: selected.map((s) => ({
        id: s.id, full_name: s.name, plan_type: s.planType,
        plan_frequency: s.planFrequency, training_days_per_week: s.daysPerWeek })),
      attendanceByStudent, sessionsByStudent,
      studentId: selected.length === 1 && (input.studentId || input.studentName)
        ? selected[0].id : null,
      from, to, includeEvolution: input.includeEvolution !== false,
    });
    return { ...report, csv: reportsDomain.reportCsv(report) };
  }

  // ---------- Desenvolvedor: notificação no celular + e-mail ----------
  // Inscrição push SÓ da conta desenvolvedor (requireOwner). A chave
  // pública VAPID pode ir ao navegador; a privada fica só no .env/Render.
  function developerPushPublicKey(auth) {
    requireOwner(auth);
    const status = notifications.notificationConfigStatus(env);
    return { configured: status.push.configured,
      publicKey: status.push.publicKey,
      missing: status.push.missing, invalid: status.push.invalid,
      message: status.push.configured
        ? "Chave pública pronta para inscrever este aparelho."
        : "Notificação ainda não configurada no servidor (VAPID no .env/Render). Veja o README." };
  }

  async function developerNotificationStatus(auth) {
    requireOwner(auth);
    const status = notifications.notificationConfigStatus(env);
    let subscriptions = [];
    try {
      subscriptions = await db.select("developer_push_subscriptions", {
        select: "id,endpoint,user_agent,created_at,last_success_at,revoked_at",
        account_id: eq(auth.account.id) });
    } catch { subscriptions = []; }
    const active = (subscriptions || []).filter((r) => !r.revoked_at);
    return { push: { ...status.push, activeSubscriptions: active.length,
        subscriptions: active.map((r) => ({ id: r.id,
          userAgent: r.user_agent || null, createdAt: r.created_at,
          lastSuccessAt: r.last_success_at || null })) },
      email: status.email };
  }

  async function subscribeDeveloperPush(auth, input = {}) {
    requireOwner(auth);
    const valid = notifications.validatePushSubscription(input);
    if (!valid.ok) fail(valid.error, 422, "invalid_push_subscription");
    const existing = await db.selectOne("developer_push_subscriptions", {
      select: "*", endpoint: eq(valid.endpoint) });
    const row = { account_id: auth.account.id, endpoint: valid.endpoint,
      p256dh: valid.p256dh, auth: valid.auth,
      user_agent: valid.userAgent, revoked_at: null, failure_count: 0,
      updated_at: nowIso() };
    let saved;
    if (existing) {
      const rows = await db.update("developer_push_subscriptions",
        { id: eq(existing.id) }, row);
      saved = rows[0] || { ...existing, ...row };
    } else {
      saved = await db.insert("developer_push_subscriptions", row);
    }
    await audit(auth.account.id, null, "developer_push_subscribed",
      "developer_push_subscriptions", saved.id, {});
    return { subscribed: true, subscriptionId: saved.id,
      message: "Notificações ativadas neste aparelho. Você será avisado a cada cadastro novo." };
  }

  async function unsubscribeDeveloperPush(auth, input = {}) {
    requireOwner(auth);
    const endpoint = String(input.endpoint || "").trim();
    if (!endpoint) fail("Informe o aparelho a desativar.", 422);
    const rows = await db.update("developer_push_subscriptions",
      { endpoint: eq(endpoint), account_id: eq(auth.account.id) },
      { revoked_at: nowIso(), updated_at: nowIso() });
    return { unsubscribed: Boolean(rows && rows.length),
      message: "Notificações desativadas neste aparelho." };
  }

  // Botão "testar aviso": push + e-mail de teste p/ o próprio dono.
  async function developerTestNotification(auth) {
    requireOwner(auth);
    const notify = notifyDeveloper ||
      ((info) => notifications.notifyDeveloperNewRegistration(
        { db, env, fetchImpl, smtpSend, logger }, info));
    const summary = await notify({ accountId: auth.account.id, test: true,
      name: auth.user ? auth.user.full_name : null,
      modality: auth.account.kind });
    return { summary,
      message: "Teste disparado. Confira a notificação no celular e o e-mail de reserva." };
  }

  // ---------- Desenvolvedor: usuários, tempo de teste, CREF ----------
  async function developerUsers(auth, { search, modality, crefStatus, limit = 200 } = {}) {
    requireOwner(auth);
    const accounts = await db.select("accounts", {
      select: "*", order: "created_at.desc", limit: Math.min(500, Number(limit) || 200) });
    const ids = (accounts || []).map((a) => a.id);
    const [users, orgs, registry] = ids.length ? await Promise.all([
      db.select("users", { select: "*", account_id: inList(ids) }),
      db.select("organizations", { select: "*", owner_account_id: inList(ids) }),
      db.select("cpf_registry", { select: "account_id,cpf_last2,trial_used_at",
        account_id: inList(ids) }),
    ]) : [[], [], []];
    const userByAccount = Object.fromEntries((users || []).map((u) => [u.account_id, u]));
    const orgByAccount = Object.fromEntries((orgs || []).map((o) => [o.owner_account_id, o]));
    const regByAccount = Object.fromEntries((registry || []).map((r) => [r.account_id, r]));
    let rows = [];
    for (const account of accounts || []) {
      const organization = orgByAccount[account.id] || null;
      const access = await accessFor(account, organization);
      const user = userByAccount[account.id] || null;
      rows.push({
        id: account.id, name: user ? user.full_name : null,
        email: account.email, modality: account.kind,
        businessName: organization ? organization.legal_name : account.business_name || null,
        cpfMasked: regByAccount[account.id]
          ? `***.***.***-${regByAccount[account.id].cpf_last2}` : null,
        cref: account.cref || null, crefState: account.cref_state || null,
        crefStatus: account.cref_status || null,
        registrationStatus: rules.registrationAccess(account).status,
        registrationReviewedAt: account.registration_reviewed_at || null,
        registrationNote: account.registration_review_note || null,
        isPlatformOwner: Boolean(account.is_platform_owner),
        createdAt: account.created_at,
        access: { active: access.active, suspended: access.suspended,
          dataRetained: true, trialEndsAt: access.trialEndsAt,
          grantEndsAt: access.grantEndsAt,
          planCode: access.plan ? access.plan.code : null },
      });
    }
    const q = String(search || "").trim().toLowerCase();
    if (q) rows = rows.filter((r) =>
      [r.name, r.email, r.businessName].filter(Boolean)
        .some((v) => v.toLowerCase().includes(q)));
    if (modality) rows = rows.filter((r) => r.modality === modality);
    if (crefStatus) rows = rows.filter((r) => r.crefStatus === crefStatus);
    return { users: rows,
      registrationQueue: rows.filter((r) => r.registrationStatus === "pendente"),
      crefQueue: rows.filter((r) => r.modality === "personal" && r.crefStatus) };
  }

  async function developerGrant(auth, input = {}) {
    requireOwner(auth);
    const valid = rules.validateDeveloperGrant({
      isPlatformOwner: true, days: input.days, reason: input.reason });
    if (!valid.ok) fail(valid.error, 422);
    const account = await db.selectOne("accounts", {
      select: "*", id: eq(input.accountId) });
    if (!account) fail("Usuário não encontrado. Busque uma pessoa já cadastrada.", 404);
    const organization = await organizationOf(account);
    const access = await accessFor(account, organization);
    // Adicionar tempo: estende do fim vigente (teste/liberação/assinatura)
    // ou de agora, o que for maior. Nenhum dado é apagado.
    const candidates = [Date.now(),
      access.trialEndsAt && new Date(access.trialEndsAt).getTime(),
      access.grantEndsAt && new Date(access.grantEndsAt).getTime(),
      access.subscription && access.subscription.current_period_end &&
        new Date(access.subscription.current_period_end).getTime(),
    ].filter(Boolean);
    const startsAt = new Date(Math.max(...candidates)).toISOString();
    const grant = await db.insert("developer_access_grants", {
      account_id: account.id,
      organization_id: organization ? organization.id : null,
      granted_by_account_id: auth.account.id,
      days: valid.days, reason: valid.reason,
      starts_at: startsAt, ends_at: addDaysIso(startsAt, valid.days),
    });
    await audit(auth.account.id, organization && organization.id,
      "developer_grant_created", "developer_access_grants", grant.id,
      { accountId: account.id, days: valid.days });
    return { grant, message:
      `Acesso liberado por mais ${valid.days} dias, sem cobrança. Ao fim, o acesso suspende e nenhum dado é apagado.` };
  }

  async function developerRevokeGrant(auth, grantId) {
    requireOwner(auth);
    const rows = await db.update("developer_access_grants",
      { id: eq(grantId) }, { revoked_at: nowIso() });
    if (!rows.length) fail("Liberação não encontrada.", 404);
    return { grant: rows[0], message: "Liberação revogada. Nenhum dado foi apagado." };
  }

  async function developerReviewCref(auth, input = {}) {
    requireOwner(auth);
    const valid = rules.validateCrefReview({
      isPlatformOwner: true, decision: input.decision, checks: input.checks });
    if (!valid.ok) fail(valid.error, 422);
    const account = await db.selectOne("accounts", {
      select: "*", id: eq(input.accountId) });
    if (!account || account.kind !== "personal" || !account.cref_status)
      fail("Personal por CPF não encontrado na fila de verificação.", 404);
    const rows = await db.update("accounts", { id: eq(account.id) }, {
      cref_status: valid.decision, cref_reviewed_at: nowIso(),
      cref_reviewed_by: auth.account.id,
      cref_review_note: input.note || null,
    });
    let organization = await organizationOf(account);
    if (valid.decision === "aprovado") {
      if (!organization) {
        const user = await selfUser(account.id);
        organization = await db.insert("organizations", {
          owner_account_id: account.id, kind: "personal",
          legal_name: user ? user.full_name : account.email,
          document_type: "cpf", cnpj_hash: null, cnpj_encrypted: null,
        });
        if (user) await db.update("users", { id: eq(user.id) },
          { organization_id: organization.id });
      }
      const access = await accessFor(rows[0], organization);
      if (rules.registrationAccess(rows[0]).approved &&
          !access.trial && !access.subscription && !access.grant)
        await db.insert("trials", {
          account_id: account.id, organization_id: organization.id,
          student_limit: TRIAL.panelStudentLimit,
          starts_at: nowIso(), ends_at: addDaysIso(nowIso(), TRIAL.days),
        }, { returning: false });
    }
    await audit(auth.account.id, organization && organization.id,
      "cref_reviewed", "accounts", account.id, { decision: valid.decision });
    return { account: rows[0], organization,
      message: valid.decision === "aprovado"
        ? "CREF aprovado: painel Personal liberado com 7 dias grátis (até 10 alunos no teste) e planos Personal disponíveis."
        : "CREF recusado: a conta continua como usuário comum, sem cadastrar alunos e sem apagar nenhum dado." };
  }

  // Fila de cadastros aguardando decisão (todas as modalidades).
  async function developerRegistrations(auth, { status = "pendente" } = {}) {
    requireOwner(auth);
    const { users } = await developerUsers(auth, {});
    const wanted = ["pendente", "aprovado", "negado", "todos"].includes(status)
      ? status : "pendente";
    return { status: wanted,
      registrations: wanted === "todos" ? users
        : users.filter((u) => u.registrationStatus === wanted) };
  }

  // Aprovar/ negar cadastro, independente da modalidade. Aprovado usa o
  // aplicativo normalmente e o teste da modalidade começa aqui. Negado
  // fica sem uso, nenhum dado é apagado e pode ser reaprovado depois.
  async function developerReviewRegistration(auth, input = {}) {
    requireOwner(auth);
    const valid = rules.validateRegistrationReview({
      isPlatformOwner: true, decision: input.decision });
    if (!valid.ok) fail(valid.error, 422);
    const account = await db.selectOne("accounts", {
      select: "*", id: eq(input.accountId) });
    if (!account) fail("Cadastro não encontrado.", 404);
    if (account.is_platform_owner && valid.decision === "negado")
      fail("O cadastro do desenvolvedor/proprietário não pode ser negado.", 422);
    const rows = await db.update("accounts", { id: eq(account.id) }, {
      registration_status: valid.decision,
      registration_reviewed_at: nowIso(),
      registration_reviewed_by: auth.account.id,
      registration_review_note: input.note || null,
    });
    const updated = rows[0] || { ...account, registration_status: valid.decision };
    const organization = await organizationOf(updated);
    let trialStarted = false;
    if (valid.decision === "aprovado") {
      const existingTrials = await db.select("trials", {
        select: "*", account_id: eq(account.id) });
      const neverHadTrial = !(existingTrials || []).length;
      if (neverHadTrial && updated.kind === "individual") {
        const registry = await db.selectOne("cpf_registry", {
          select: "*", account_id: eq(account.id) });
        if (registry && registry.ebook_purchase_ref && !registry.trial_used_at) {
          await db.insert("trials", {
            account_id: account.id, cpf_hash: registry.cpf_hash,
            starts_at: nowIso(), ends_at: addDaysIso(nowIso(), TRIAL.days),
          }, { returning: false });
          await db.update("cpf_registry", { cpf_hash: eq(registry.cpf_hash) },
            { trial_used_at: nowIso() });
          trialStarted = true;
        }
      }
      if (neverHadTrial && organization) {
        await db.insert("trials", {
          account_id: account.id, organization_id: organization.id,
          student_limit: TRIAL.panelStudentLimit,
          starts_at: nowIso(), ends_at: addDaysIso(nowIso(), TRIAL.days),
        }, { returning: false });
        trialStarted = true;
      }
      // Personal por CPF sem organização: teste começa na aprovação do CREF.
    }
    await audit(auth.account.id, organization && organization.id,
      "registration_reviewed", "accounts", account.id,
      { decision: valid.decision, trialStarted });
    const bundle = await accountBundle(updated);
    return { account: bundle.public, registrationStatus: valid.decision,
      trialStarted,
      message: valid.decision === "aprovado"
        ? "Cadastro aprovado: a pessoa já pode utilizar o aplicativo normalmente"
          + (trialStarted ? " e o teste grátis de 7 dias da modalidade começou agora." : ".")
        : "Cadastro negado: a pessoa fica sem utilizar o aplicativo, nenhum dado foi apagado e você pode aprovar depois se mudar de ideia." };
  }

  // ---------- Treinos salvos no banco (painel + semana do app) ----------
  const METHOD_NAMES = ["Full Body", "Full Body + Cardio", "ABC", "ABCD",
    "ABCDE", "Upper / Lower", "Push / Pull / Legs", "Frequência 2 + Ênfase"];
  function normalizeExercisesInput(list) {
    if (!Array.isArray(list) || !list.length)
      fail("Monte o treino com pelo menos 1 exercício.", 422);
    if (list.length > 30) fail("Treino com exercícios demais (máx. 30).", 422);
    return list.map((item, i) => {
      const name = String((item && item.name) || "").trim();
      if (!name) fail(`Exercício ${i + 1} sem nome.`, 422);
      const known = workoutDomain.exerciseByName(name);
      const sets = Math.min(10, Math.max(1, Number(item.sets) || 3));
      const restSec = Math.min(600, Math.max(0,
        Number(item.restSec ?? item.rest_seconds ?? 60) || 0));
      return {
        name,
        muscle: item.muscle || item.muscleGroup || (known && known.muscle) || null,
        equipment: item.equipment || (known && known.equipment) || null,
        movement: item.movement ||
          ((workoutDomain.movementOf(name) || {}).movement) || null,
        sets, reps: String(item.reps || "10-12"), restSec,
        observation: item.observation || null,
        tip: item.tip || (known && known.tip) || null,
        emphasisGoal: item.emphasisGoal || null,
        secondaryGoal: item.secondaryGoal || null,
        bodyFocus: item.bodyFocus || null,
        guidedOptions: Array.isArray(item.guidedOptions) && item.guidedOptions.length
          ? item.guidedOptions
          : workoutDomain.guidedOptions(name).map((o) => ({
              label: o.label, name: o.exercise.name,
              equipment: o.exercise.equipment })),
      };
    });
  }
  async function ensureExerciseRows(exercises) {
    const ids = {};
    for (const ex of exercises) {
      if (ids[ex.name] !== undefined) continue;
      const existing = await db.selectOne("exercises", {
        select: "id", name: eq(ex.name) });
      if (existing) { ids[ex.name] = existing.id; continue; }
      try {
        const row = await db.insert("exercises", {
          name: ex.name, muscle_group: ex.muscle, equipment: ex.equipment,
          movement: ex.movement, tip: ex.tip,
        });
        ids[ex.name] = row ? row.id : null;
      } catch { ids[ex.name] = null; }
    }
    return ids;
  }
  async function saveWorkoutExercises(workoutId, exercises) {
    const exerciseIds = await ensureExerciseRows(exercises);
    // Editar a prescrição troca as linhas do treino; o treino e o
    // histórico de sessões nunca são apagados.
    await db.removeWhere("workout_exercises", { workout_id: eq(workoutId) });
    for (let i = 0; i < exercises.length; i++) {
      const ex = exercises[i];
      await db.insert("workout_exercises", {
        workout_id: workoutId, exercise_id: exerciseIds[ex.name] || null,
        exercise_name: ex.name, muscle_group: ex.muscle,
        equipment: ex.equipment, movement: ex.movement, tip: ex.tip,
        position: i + 1, sets: ex.sets, reps: ex.reps,
        rest_seconds: ex.restSec, observation: ex.observation,
        original_exercise_name: ex.name, emphasis_goal: ex.emphasisGoal,
        secondary_goal: ex.secondaryGoal, body_focus: ex.bodyFocus,
        guided_options: ex.guidedOptions || [],
      }, { returning: false });
    }
  }
  function publicWorkout(row, exerciseRows = []) {
    const exercises = [...exerciseRows]
      .sort((a, b) => (a.position || 0) - (b.position || 0))
      .map((r) => ({
        position: r.position, name: r.exercise_name || r.original_exercise_name,
        muscle: r.muscle_group || null, equipment: r.equipment || null,
        movement: r.movement || null, sets: r.sets, reps: r.reps,
        restSec: r.rest_seconds, observation: r.observation || null,
        tip: r.tip || null, emphasisGoal: r.emphasis_goal || null,
        secondaryGoal: r.secondary_goal || null,
        bodyFocus: r.body_focus || null,
        guidedOptions: r.guided_options || [],
      }));
    return {
      id: row.id, workoutId: row.id, name: row.name,
      label: row.label || row.name, focus: row.focus || null,
      method: row.method_label || row.method_code || null,
      source: row.source || "painel", templateKey: row.template_key || null,
      organizationId: row.organization_id || null,
      ownerUserId: row.owner_user_id || null,
      dayIndex: row.day_index ?? null, goals: row.goals || [],
      bodyFocus: row.body_focus || [], exercises,
      archivedAt: row.archived_at || null,
      createdAt: row.created_at || null, updatedAt: row.updated_at || null,
    };
  }
  async function loadWorkoutsWithExercises(rows) {
    const ids = (rows || []).map((r) => r.id);
    if (!ids.length) return [];
    const lines = await db.select("workout_exercises", {
      select: "*", workout_id: inList(ids), order: "position.asc" });
    const byWorkout = {};
    for (const line of lines || [])
      (byWorkout[line.workout_id] ||= []).push(line);
    return rows.map((row) => publicWorkout(row, byWorkout[row.id] || []));
  }
  async function insertWorkout({ organizationId, ownerUserId, name, label,
      focus, method, source, templateKey, dayIndex, goals, bodyFocus,
      exercises }) {
    const row = await db.insert("workouts", {
      organization_id: organizationId || null,
      owner_user_id: ownerUserId || null,
      method_code: METHOD_NAMES.includes(method) ? method : null,
      method_label: method || null, name: name || label || "Treino",
      label: label || name || "Treino", focus: focus || null,
      source: source || "painel", template_key: templateKey || null,
      day_index: dayIndex ?? null, goals: goals || [],
      body_focus: bodyFocus || [], is_system_template: source === "padrao",
      updated_at: nowIso(),
    });
    await saveWorkoutExercises(row.id, normalizeExercisesInput(exercises));
    const [saved] = await loadWorkoutsWithExercises([row]);
    return saved;
  }
  async function requireEnrolledStudent(org, studentId) {
    const enrollment = await db.selectOne("enrollments", {
      select: "*", organization_id: eq(org.id),
      student_user_id: eq(studentId) });
    if (!enrollment) fail("Aluno não encontrado nesta conta.", 404);
    const user = await db.selectOne("users", { select: "*", id: eq(studentId) });
    if (!user) fail("Aluno não encontrado nesta conta.", 404);
    return user;
  }
  async function assignWorkoutRows(auth, org, workout, studentIds,
      { replaceSameDay = true } = {}) {
    const assignments = [];
    for (const studentId of studentIds) {
      await requireEnrolledStudent(org, studentId);
      if (replaceSameDay && workout.dayIndex != null) {
        const current = await db.select("workout_assignments", {
          select: "*", organization_id: eq(org.id),
          student_user_id: eq(studentId), active: eq(true) });
        for (const old of current || []) {
          const oldWorkout = await db.selectOne("workouts", {
            select: "id,day_index", id: eq(old.workout_id) });
          if (oldWorkout && oldWorkout.day_index === workout.dayIndex &&
              old.workout_id !== workout.id)
            await db.update("workout_assignments", { id: eq(old.id) },
              { active: false, updated_at: nowIso() });
        }
      }
      const row = await db.insert("workout_assignments", {
        workout_id: workout.id, student_user_id: studentId,
        organization_id: org.id,
        assigned_by: auth.user ? auth.user.id : null,
        assigned_by_account_id: auth.account ? auth.account.id : null,
        active: true, starts_on: reportsDomain.dayKey(new Date()),
        updated_at: nowIso(),
      });
      assignments.push(row);
    }
    return assignments;
  }
  async function panelListWorkouts(auth, { studentId, search } = {}) {
    const org = requirePanel(auth);
    let rows;
    if (studentId) {
      await requireEnrolledStudent(org, studentId);
      const assignments = await db.select("workout_assignments", {
        select: "*", organization_id: eq(org.id),
        student_user_id: eq(studentId), active: eq(true),
        order: "created_at.desc" });
      const ids = [...new Set((assignments || []).map((a) => a.workout_id))];
      rows = ids.length ? await db.select("workouts", {
        select: "*", id: inList(ids), organization_id: eq(org.id) }) : [];
    } else {
      rows = await db.select("workouts", {
        select: "*", organization_id: eq(org.id),
        order: "created_at.desc" });
    }
    rows = (rows || []).filter((r) => !r.archived_at)
      .sort((a, b) => (a.day_index ?? 99) - (b.day_index ?? 99));
    let workouts = await loadWorkoutsWithExercises(rows);
    const q = String(search || "").trim().toLowerCase();
    if (q) workouts = workouts.filter((w) =>
      `${w.name} ${w.label} ${w.focus || ""}`.toLowerCase().includes(q));
    return { workouts };
  }
  async function panelCreateWorkout(auth, input = {}) {
    const org = requirePanel(auth);
    const exercises = normalizeExercisesInput(input.exercises);
    let ownerUserId = auth.user ? auth.user.id : null;
    if (input.studentId) {
      const student = await requireEnrolledStudent(org, input.studentId);
      ownerUserId = student.id;
    }
    const workout = await insertWorkout({
      organizationId: org.id, ownerUserId,
      name: input.name || input.label || "Treino montado",
      label: input.label || input.name || "Treino montado",
      focus: input.focus || null, method: input.method || null,
      source: "painel", templateKey: null,
      dayIndex: input.dayIndex ?? null,
      goals: input.goals || [], bodyFocus: input.bodyFocus || [],
      exercises,
    });
    let assignments = [];
    const studentIds = input.studentIds ||
      (input.studentId ? [input.studentId] : []);
    if (studentIds.length)
      assignments = await assignWorkoutRows(auth, org, workout, studentIds);
    await audit(auth.account.id, org.id, "workout_created", "workouts",
      workout.id, { studentIds });
    return { workout, assignments,
      message: studentIds.length
        ? "Treino montado, salvo no banco e atribuído ao aluno."
        : "Treino montado e salvo no banco." };
  }
  async function panelWorkoutOfOrg(org, workoutId) {
    const row = await db.selectOne("workouts", {
      select: "*", id: eq(workoutId), organization_id: eq(org.id) });
    if (!row || row.archived_at)
      fail("Treino não encontrado nesta conta.", 404);
    return row;
  }
  async function panelGetWorkout(auth, workoutId) {
    const org = requirePanel(auth);
    const row = await panelWorkoutOfOrg(org, workoutId);
    const [workout] = await loadWorkoutsWithExercises([row]);
    const assignments = await db.select("workout_assignments", {
      select: "*", workout_id: eq(workoutId), organization_id: eq(org.id),
      active: eq(true) });
    return { workout, assignedStudentIds:
      (assignments || []).map((a) => a.student_user_id) };
  }
  async function panelUpdateWorkout(auth, workoutId, input = {}) {
    const org = requirePanel(auth);
    const row = await panelWorkoutOfOrg(org, workoutId);
    const patch = { updated_at: nowIso() };
    if (input.name !== undefined) patch.name = String(input.name).trim();
    if (input.label !== undefined) patch.label = String(input.label).trim();
    if (input.focus !== undefined) patch.focus = input.focus || null;
    if (input.method !== undefined) {
      patch.method_label = input.method || null;
      patch.method_code = METHOD_NAMES.includes(input.method)
        ? input.method : null;
    }
    if (input.dayIndex !== undefined) patch.day_index = input.dayIndex;
    if (input.goals !== undefined) patch.goals = input.goals || [];
    if (input.bodyFocus !== undefined) patch.body_focus = input.bodyFocus || [];
    const rows = await db.update("workouts",
      { id: eq(workoutId), organization_id: eq(org.id) }, patch);
    if (input.exercises !== undefined)
      await saveWorkoutExercises(workoutId,
        normalizeExercisesInput(input.exercises));
    await audit(auth.account.id, org.id, "workout_updated", "workouts",
      workoutId);
    const [workout] = await loadWorkoutsWithExercises([rows[0] || row]);
    return { workout, message: "Treino atualizado e salvo no banco." };
  }
  async function panelArchiveWorkout(auth, workoutId) {
    const org = requirePanel(auth);
    await panelWorkoutOfOrg(org, workoutId);
    await db.update("workouts",
      { id: eq(workoutId), organization_id: eq(org.id) },
      { archived_at: nowIso(), updated_at: nowIso() });
    const assignments = await db.select("workout_assignments", {
      select: "id", workout_id: eq(workoutId), organization_id: eq(org.id),
      active: eq(true) });
    for (const a of assignments || [])
      await db.update("workout_assignments", { id: eq(a.id) },
        { active: false, updated_at: nowIso() });
    return { archived: true,
      message: "Treino arquivado. Nada foi apagado: histórico preservado." };
  }
  async function panelAssignWorkout(auth, workoutId, input = {}) {
    const org = requirePanel(auth);
    const row = await panelWorkoutOfOrg(org, workoutId);
    const [workout] = await loadWorkoutsWithExercises([row]);
    const studentIds = input.studentIds ||
      (input.studentId ? [input.studentId] : []);
    if (!studentIds.length) fail("Escolha o aluno para atribuir.", 422);
    const assignments = await assignWorkoutRows(auth, org, workout,
      studentIds, { replaceSameDay: input.replaceSameDay !== false });
    await audit(auth.account.id, org.id, "workout_assigned", "workouts",
      workoutId, { studentIds });
    return { workout, assignments,
      message: "Treino atribuído e salvo no banco." };
  }
  async function panelStudentWorkouts(auth, studentId) {
    return panelListWorkouts(auth, { studentId });
  }
  async function panelStandardTemplates(auth) {
    requirePanel(auth);
    return { templates: workoutDomain.STANDARD_TEMPLATES.map((t) => ({
      key: t.key, name: t.name, method: t.method, desc: t.desc,
      profile: t.profile, week: workoutDomain.templateWeek(t.key),
    })) };
  }
  // Aplica uma semana inteira (padrão ou gerada) ao aluno: cria os
  // treinos no banco, desativa atribuições antigas e atribui os novos.
  async function applyWeekToStudent(auth, org, student, week, source,
      templateKey) {
    const old = await db.select("workout_assignments", {
      select: "id", organization_id: eq(org.id),
      student_user_id: eq(student.id), active: eq(true) });
    for (const a of old || [])
      await db.update("workout_assignments", { id: eq(a.id) },
        { active: false, updated_at: nowIso() });
    const workouts = [];
    for (let i = 0; i < week.days.length; i++) {
      const day = week.days[i];
      const workout = await insertWorkout({
        organizationId: org.id, ownerUserId: student.id,
        name: day.label, label: day.label, focus: day.focus,
        method: day.method || week.method, source,
        templateKey: templateKey || null, dayIndex: i,
        goals: week.goals || [], bodyFocus: week.bodyFocus || [],
        exercises: day.exercises,
      });
      await assignWorkoutRows(auth, org, workout, [student.id],
        { replaceSameDay: false });
      workouts.push(workout);
    }
    return workouts;
  }
  async function panelApplyStandardTemplate(auth, studentId, input = {}) {
    const org = requirePanel(auth);
    const student = await requireEnrolledStudent(org, studentId);
    const template = workoutDomain.STANDARD_TEMPLATES
      .find((t) => t.key === input.templateKey);
    if (!template) fail("Treino padrão não encontrado.", 404);
    const week = workoutDomain.templateWeek(template.key);
    const workouts = await applyWeekToStudent(auth, org, student, week,
      "padrao", template.key);
    await audit(auth.account.id, org.id, "standard_template_applied",
      "users", student.id, { templateKey: template.key });
    return { template: { key: template.key, name: template.name },
      workouts, message: "Treino padrão salvo no banco e atribuído ao aluno." };
  }
  async function panelGenerateStudentWeek(auth, studentId) {
    const org = requirePanel(auth);
    const student = await requireEnrolledStudent(org, studentId);
    const goals = await goalsOf(student.id);
    const week = workoutDomain.buildWeek({
      sex: sexFromDb(student.sex), goals,
      bodyFocus: student.body_focus || [],
      daysPerWeek: student.training_days_per_week || 3,
      experience: student.experience_level || "iniciante",
      durationMin: student.session_minutes || 60,
      equipmentPreference: student.equipment_preference || [],
    });
    const workouts = await applyWeekToStudent(auth, org, student, week,
      "painel", null);
    await audit(auth.account.id, org.id, "student_week_generated",
      "users", student.id, { method: week.method });
    return { week: { method: week.method, goals: week.goals,
        bodyFocus: week.bodyFocus, daysPerWeek: week.daysPerWeek },
      workouts,
      message: "Semana gerada pelo perfil, salva no banco e atribuída." };
  }

  // ---------- Semana exibida: fonte completa é o banco ----------
  async function assignedWorkoutsFor(user) {
    const assignments = await db.select("workout_assignments", {
      select: "*", student_user_id: eq(user.id), active: eq(true),
      order: "created_at.desc" });
    const ids = [...new Set((assignments || []).map((a) => a.workout_id))];
    if (!ids.length) return [];
    const rows = await db.select("workouts", {
      select: "*", id: inList(ids) });
    return (rows || []).filter((r) => !r.archived_at)
      .sort((a, b) => (a.day_index ?? 99) - (b.day_index ?? 99));
  }
  function weekResponse(auth, user, goals, workouts, extra = {}) {
    const days = workouts.map((w) => ({
      workoutId: w.id, label: w.label, focus: w.focus, method: w.method,
      source: w.source, dayIndex: w.dayIndex, exercises: w.exercises,
      ...(w.exercises.some((e) => e.emphasisGoal)
        ? { emphasisGoals: [...new Set(w.exercises
            .map((e) => e.emphasisGoal).filter(Boolean))] } : {}),
    }));
    const daysPerWeek = extra.daysPerWeek || days.length;
    const durationMin = extra.durationMin || user.session_minutes || 60;
    const experience = extra.experience || user.experience_level || "iniciante";
    return {
      method: extra.method || (days[0] && days[0].method) || null,
      goals, bodyFocus: user.body_focus || [],
      equipmentPreference: user.equipment_preference || [],
      daysPerWeek, durationMin, experience, days,
      source: "banco", persisted: true,
      swapMode: rules.workoutSwapMode(auth.kind),
      explanation: days.map((day) => ({
        label: day.label,
        text: workoutDomain.exerciseCountExplanation({
          goals, experience, daysPerWeek, durationMin,
          exerciseCount: day.exercises.length,
          managed: auth.kind === "enrolled_student" }),
      })),
    };
  }
  // Semana do perfil (Individual e aluno sem treino do painel): gera uma
  // vez, salva no banco e depois lê do banco. Mudou o perfil, gera e
  // salva a nova; a antiga é arquivada, nunca apagada.
  async function persistedProfileWeek(auth, user, goals) {
    const profile = {
      sex: sexFromDb(user.sex), goals, bodyFocus: user.body_focus || [],
      daysPerWeek: user.training_days_per_week || 3,
      experience: user.experience_level || "iniciante",
      durationMin: user.session_minutes || 60,
      equipmentPreference: user.equipment_preference || [],
    };
    const signature = crypto.createHash("sha256")
      .update(JSON.stringify(profile)).digest("hex").slice(0, 32);
    const existing = await db.select("workouts", {
      select: "*", owner_user_id: eq(user.id), source: eq("sistema"),
      template_key: eq(signature) });
    const active = (existing || []).filter((r) => !r.archived_at)
      .sort((a, b) => (a.day_index ?? 99) - (b.day_index ?? 99));
    if (active.length === profile.daysPerWeek) {
      const workouts = await loadWorkoutsWithExercises(active);
      const week = workoutDomain.buildWeek(profile);
      return weekResponse(auth, user, goals, workouts,
        { method: week.method, daysPerWeek: profile.daysPerWeek,
          durationMin: profile.durationMin,
          experience: profile.experience });
    }
    const week = workoutDomain.buildWeek(profile);
    const oldRows = await db.select("workouts", {
      select: "id", owner_user_id: eq(user.id), source: eq("sistema") });
    for (const old of oldRows || []) {
      await db.update("workouts", { id: eq(old.id) },
        { archived_at: nowIso(), updated_at: nowIso() });
      const assigns = await db.select("workout_assignments", {
        select: "id", workout_id: eq(old.id), active: eq(true) });
      for (const a of assigns || [])
        await db.update("workout_assignments", { id: eq(a.id) },
          { active: false, updated_at: nowIso() });
    }
    const workouts = [];
    for (let i = 0; i < week.days.length; i++) {
      const day = week.days[i];
      const workout = await insertWorkout({
        organizationId: user.organization_id || null,
        ownerUserId: user.id, name: day.label, label: day.label,
        focus: day.focus, method: day.method || week.method,
        source: "sistema", templateKey: signature, dayIndex: i,
        goals: week.goals, bodyFocus: week.bodyFocus,
        exercises: day.exercises,
      });
      await db.insert("workout_assignments", {
        workout_id: workout.id, student_user_id: user.id,
        organization_id: user.organization_id || null,
        assigned_by: user.id,
        assigned_by_account_id: auth.account ? auth.account.id : null,
        active: true, starts_on: reportsDomain.dayKey(new Date()),
        updated_at: nowIso(),
      }, { returning: false });
      workouts.push(workout);
    }
    return weekResponse(auth, user, goals, workouts,
      { method: week.method, daysPerWeek: week.daysPerWeek,
        durationMin: week.durationMin, experience: week.experience });
  }
  async function myWeekFromDatabase(auth) {
    requireApproved(auth);
    const user = auth.user;
    if (!user) fail("Perfil não encontrado.", 404);
    const goals = await goalsOf(user.id);
    // Aluno com treino do profissional: o exibido é exatamente o salvo
    // pelo painel (montado ou padrão), completo do banco.
    if (auth.kind === "enrolled_student") {
      const assigned = await assignedWorkoutsFor(user);
      const fromPanel = assigned.filter((r) => r.source !== "sistema");
      if (fromPanel.length) {
        const workouts = await loadWorkoutsWithExercises(fromPanel);
        return weekResponse(auth, user, goals, workouts);
      }
    }
    return persistedProfileWeek(auth, user, goals);
  }

  // ---------- Histórico detalhado de sessões ----------
  function publicSetLog(row) {
    return { id: row.id, exerciseName: row.exercise_name || null,
      muscle: row.muscle_group || null, equipment: row.equipment || null,
      setNumber: row.set_number, reps: row.reps, loadKg: row.load_kg,
      observation: row.observation || null };
  }
  function publicSession(row, setLogs = [], shareCards = []) {
    return { id: row.id, workoutId: row.workout_id || null,
      workoutName: row.workout_name, startedAt: row.started_at,
      finishedAt: row.finished_at, durationSeconds: row.duration_seconds,
      intensity: row.intensity, comment: row.comment || null,
      totalWeightKg: row.total_weight_kg ?? null,
      exercisesSnapshot: row.exercises_snapshot || [],
      setLogs: setLogs.map(publicSetLog),
      shareCards: shareCards.map((c) => publicShareCard(c)) };
  }
  async function historyForUser(userId, { limit = 30, offset = 0,
      from, to } = {}) {
    let rows = await db.select("workout_sessions", {
      select: "*", user_id: eq(userId), order: "finished_at.desc" });
    rows = (rows || []).filter((r) => r.finished_at)
      .sort((a, b) => String(b.finished_at).localeCompare(String(a.finished_at)));
    if (from) rows = rows.filter((r) =>
      reportsDomain.dayKey(r.finished_at) >= from);
    if (to) rows = rows.filter((r) =>
      reportsDomain.dayKey(r.finished_at) <= to);
    const total = rows.length;
    const page = rows.slice(Number(offset) || 0,
      (Number(offset) || 0) + Math.min(100, Number(limit) || 30));
    const ids = page.map((r) => r.id);
    const [logs, cards] = ids.length ? await Promise.all([
      db.select("set_logs", { select: "*", session_id: inList(ids),
        order: "set_number.asc" }),
      db.select("share_cards", { select: "*", session_id: inList(ids),
        order: "created_at.desc" }),
    ]) : [[], []];
    const logsBy = {}, cardsBy = {};
    for (const l of logs || []) (logsBy[l.session_id] ||= []).push(l);
    for (const c of cards || []) (cardsBy[c.session_id] ||= []).push(c);
    return { total, sessions: page.map((r) =>
      publicSession(r, logsBy[r.id] || [], cardsBy[r.id] || [])) };
  }
  async function myHistory(auth, query = {}) {
    requireApproved(auth);
    if (!auth.user) fail("Perfil não encontrado.", 404);
    return historyForUser(auth.user.id, query);
  }
  async function mySession(auth, sessionId) {
    requireApproved(auth);
    const row = await db.selectOne("workout_sessions", {
      select: "*", id: eq(sessionId) });
    if (!row || !auth.user || row.user_id !== auth.user.id)
      fail("Treino não encontrado no seu histórico.", 404);
    const [logs, cards] = await Promise.all([
      db.select("set_logs", { select: "*", session_id: eq(sessionId),
        order: "set_number.asc" }),
      db.select("share_cards", { select: "*", session_id: eq(sessionId),
        order: "created_at.desc" }),
    ]);
    return { session: publicSession(row, logs || [], cards || []) };
  }
  async function panelStudentHistory(auth, studentId, query = {}) {
    const org = requirePanel(auth);
    const student = await requireEnrolledStudent(org, studentId);
    return { student: await publicStudent(student),
      ...(await historyForUser(student.id, query)) };
  }

  // ---------- Foto do cartão no Storage (bucket privado) ----------
  const PHOTO_TYPES = { "image/jpeg": "jpg", "image/png": "png",
    "image/webp": "webp" };
  function photoOwnerKey(auth) {
    if (auth.account)
      return String(auth.account.auth_user_id || auth.account.id);
    return String(auth.user.id);
  }
  function publicShareCard(row, photoUrl = null) {
    return { id: row.id, sessionId: row.session_id,
      model: row.model || row.template, layout: row.layout,
      position: row.position, font: row.font,
      customText: row.custom_text || null,
      photoPath: row.photo_path || null,
      photoBucket: row.photo_bucket || "user-photos",
      photoContentType: row.photo_content_type || null,
      photoSizeBytes: row.photo_size_bytes ?? null,
      photoTransform: row.photo_transform || {},
      workoutName: row.workout_name || null,
      durationSeconds: row.duration_seconds ?? null,
      totalWeightKg: row.total_weight_kg ?? null,
      date: row.card_date || null, brand: "FitMundi",
      createdAt: row.created_at || null,
      ...(photoUrl ? { photoUrl, photoUrlExpiresInSeconds: 3600 } : {}) };
  }
  async function signedPhotoUrl(row) {
    if (!row.photo_path || typeof db.storageSignedUrl !== "function")
      return null;
    try {
      return await db.storageSignedUrl(
        row.photo_bucket || "user-photos", row.photo_path, 3600);
    } catch { return null; }
  }
  function decodePhoto(input) {
    let base64 = input.photoBase64 || input.base64 || null;
    let contentType = input.contentType || null;
    if (input.dataUrl) {
      const match = String(input.dataUrl)
        .match(/^data:([^;]+);base64,(.+)$/s);
      if (!match) fail("Foto inválida: envie dataUrl ou photoBase64.", 422);
      contentType = match[1]; base64 = match[2];
    }
    if (!base64) fail("Envie a foto (dataUrl ou photoBase64).", 422);
    if (!PHOTO_TYPES[contentType])
      fail("Foto deve ser JPG, PNG ou WebP.", 422);
    const buffer = Buffer.from(String(base64), "base64");
    if (!buffer.length) fail("Foto vazia.", 422);
    if (buffer.length > 8 * 1024 * 1024)
      fail("Foto grande demais (máx. 8 MB).", 422);
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
    const isPng = buffer[0] === 0x89 && buffer[1] === 0x50;
    const isWebp = buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP";
    if ((contentType === "image/jpeg" && !isJpeg) ||
        (contentType === "image/png" && !isPng) ||
        (contentType === "image/webp" && !isWebp))
      fail("O arquivo não é uma imagem do tipo informado.", 422);
    return { buffer, contentType };
  }
  async function uploadSharePhoto(auth, input = {}) {
    requireApproved(auth);
    if (!auth.user) fail("Perfil não encontrado.", 404);
    if (input.sessionId) {
      const session = await db.selectOne("workout_sessions", {
        select: "id,user_id", id: eq(input.sessionId) });
      if (!session || session.user_id !== auth.user.id)
        fail("Treino não encontrado.", 404);
    }
    if (typeof db.storageUpload !== "function")
      fail("Storage ainda não configurado no servidor.", 501,
        "storage_not_configured");
    const { buffer, contentType } = decodePhoto(input);
    const bucket = env.SUPABASE_BUCKET_USER_PHOTOS || "user-photos";
    const photoPath = `${photoOwnerKey(auth)}/` +
      `${input.sessionId || "sem-sessao"}/` +
      `${Date.now()}-${crypto.randomBytes(6).toString("hex")}` +
      `.${PHOTO_TYPES[contentType]}`;
    await db.storageUpload(bucket, photoPath, buffer, contentType);
    let photoUrl = null;
    try { photoUrl = await db.storageSignedUrl(bucket, photoPath, 3600); }
    catch { /* caminho salvo; URL assinada pode ser pedida de novo */ }
    return { photoPath, photoBucket: bucket, photoUrl,
      photoUrlExpiresInSeconds: photoUrl ? 3600 : null,
      contentType, sizeBytes: buffer.length,
      message: "Foto salva no banco (Storage privado). Use o photoPath ao criar o cartão." };
  }
  // ---------- Treino em andamento (não se perde) ----------
  function publicProgress(row) {
    if (!row) return null;
    return { id: row.id, workoutId: row.workout_id || null,
      workoutName: row.workout_name, label: row.label || null,
      dayIndex: row.day_index ?? null, method: row.method_label || null,
      exercisesSnapshot: row.exercises_snapshot || [],
      currentExerciseIndex: row.current_exercise_index || 0,
      currentExerciseName: row.current_exercise_name || null,
      setLogs: row.set_logs || [], observations: row.observations || {},
      startedAt: row.started_at, pausedAt: row.paused_at || null,
      accumulatedPauseSeconds: row.accumulated_pause_seconds || 0,
      restEndsAt: row.rest_ends_at || null,
      restSecondsRemaining: row.rest_seconds_remaining ?? null,
      status: row.status, finishedSessionId: row.finished_session_id || null,
      lastSavedAt: row.last_saved_at || row.updated_at || null };
  }
  async function activeProgress(userId) {
    const rows = await db.select("workout_progress", {
      select: "*", user_id: eq(userId), order: "updated_at.desc" });
    return (rows || []).find((r) =>
      ["em_andamento", "pausado"].includes(r.status)) || null;
  }
  async function saveWorkoutProgress(auth, input = {}) {
    requireApproved(auth);
    const user = auth.user;
    if (!user) fail("Perfil não encontrado.", 404);
    const status = input.status === "pausado" ? "pausado" : "em_andamento";
    const snapshot = Array.isArray(input.exercisesSnapshot)
      ? input.exercisesSnapshot
      : Array.isArray(input.exercises) ? input.exercises : null;
    const setLogs = Array.isArray(input.setLogs) ? input.setLogs : null;
    if (setLogs && setLogs.length > 300)
      fail("Séries demais no treino em andamento.", 422);
    const current = await activeProgress(user.id);
    // Trocar de treino no meio: o anterior é descartado (preservado),
    // nunca apagado, e um novo andamento começa.
    if (current && input.workoutId && current.workout_id &&
        String(current.workout_id) !== String(input.workoutId) &&
        input.restart === true) {
      await db.update("workout_progress", { id: eq(current.id) },
        { status: "descartado", updated_at: nowIso() });
      return saveWorkoutProgress(auth, { ...input, restart: false });
    }
    const patch = {
      workout_id: input.workoutId ?? (current && current.workout_id) ?? null,
      workout_name: input.workoutName ||
        (current && current.workout_name) || "Treino",
      label: input.label ?? (current && current.label) ?? null,
      day_index: input.dayIndex ?? (current && current.day_index) ?? null,
      method_label: input.method ?? (current && current.method_label) ?? null,
      exercises_snapshot: snapshot ||
        (current && current.exercises_snapshot) || [],
      current_exercise_index: Math.max(0, Number(
        input.currentExerciseIndex ??
        (current && current.current_exercise_index) ?? 0) || 0),
      current_exercise_name: input.currentExerciseName ??
        (current && current.current_exercise_name) ?? null,
      set_logs: setLogs || (current && current.set_logs) || [],
      observations: input.observations ||
        (current && current.observations) || {},
      started_at: input.startedAt ||
        (current && current.started_at) || nowIso(),
      paused_at: status === "pausado"
        ? (input.pausedAt || nowIso()) : null,
      accumulated_pause_seconds: Math.max(0, Number(
        input.accumulatedPauseSeconds ??
        (current && current.accumulated_pause_seconds) ?? 0) || 0),
      rest_ends_at: input.restEndsAt ?? null,
      rest_seconds_remaining: input.restSecondsRemaining ?? null,
      status, last_saved_at: nowIso(), updated_at: nowIso(),
    };
    let row;
    if (current) {
      const rows = await db.update("workout_progress",
        { id: eq(current.id), user_id: eq(user.id) }, patch);
      row = rows[0] || { ...current, ...patch };
    } else {
      row = await db.insert("workout_progress", {
        user_id: user.id,
        account_id: auth.account ? auth.account.id : null,
        organization_id: user.organization_id || null, ...patch,
      });
    }
    return { progress: publicProgress(row),
      message: "Treino em andamento salvo no banco. Pode bloquear o celular ou recarregar: ao voltar, ele continua daqui." };
  }
  async function getWorkoutProgress(auth) {
    requireApproved(auth);
    if (!auth.user) fail("Perfil não encontrado.", 404);
    const row = await activeProgress(auth.user.id);
    return { progress: publicProgress(row) };
  }
  async function discardWorkoutProgress(auth) {
    requireApproved(auth);
    if (!auth.user) fail("Perfil não encontrado.", 404);
    const row = await activeProgress(auth.user.id);
    if (!row) return { discarded: false, progress: null };
    await db.update("workout_progress", { id: eq(row.id) },
      { status: "descartado", updated_at: nowIso() });
    return { discarded: true,
      message: "Treino em andamento descartado. Nada foi apagado do histórico." };
  }

  // ---------- Webhook preparado (pagamento/venda) ----------
  // Pagamento/Lowify dependem da conta/link do proprietário: sem o
  // segredo configurado no .env, responde 501 e nada é inventado.
  // Com segredo: valida assinatura HMAC-SHA256 do corpo bruto,
  // registra em webhook_events (idempotência por id do evento) e só
  // então aplica o contrato genérico abaixo. Ao escolher o provedor,
  // ajustar nomes de evento/campos aqui — sem guardar cartão/CVV.
  function webhookSecretFor(provider) {
    if (provider === "venda" || provider === "lowify")
      return env.LOWIFY_WEBHOOK_SECRET ||
        env.SALES_PLATFORM_WEBHOOK_SECRET || null;
    return env.PAYMENT_GATEWAY_WEBHOOK_SECRET || null;
  }
  function sanitizeWebhookPayload(value) {
    if (Array.isArray(value)) return value.map(sanitizeWebhookPayload);
    if (value && typeof value === "object") {
      const clean = {};
      for (const [k, v] of Object.entries(value)) {
        if (/card|cvv|cvc|pan|senha|password/i.test(k)) continue;
        clean[k] = sanitizeWebhookPayload(v);
      }
      return clean;
    }
    return value;
  }
  async function handleWebhook(provider, { headers = {}, rawBody = "",
      body = null } = {}) {
    const secret = webhookSecretFor(provider);
    if (!secret)
      fail("Webhook preparado, mas ainda sem segredo configurado: " +
        "depende da conta/link do proprietário no provedor escolhido. " +
        "Nenhuma credencial foi inventada.", 501, "webhook_not_configured");
    const signature = String(headers["x-signature"] ||
      headers["x-webhook-signature"] || "").replace(/^sha256=/, "");
    const expected = crypto.createHmac("sha256", secret)
      .update(String(rawBody)).digest("hex");
    const ok = signature.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
    if (!ok) fail("Assinatura do webhook inválida.", 401,
      "webhook_bad_signature");
    const payload = sanitizeWebhookPayload(body || {});
    const eventId = String(payload.id || payload.eventId ||
      payload.event_id || "");
    const eventType = String(payload.type || payload.event ||
      payload.eventType || "desconhecido");
    if (!eventId) fail("Webhook sem id do evento.", 422);
    const existing = await db.selectOne("webhook_events", {
      select: "*", gateway_event_id: eq(eventId) });
    if (existing) return { received: true, duplicate: true, eventId };
    await db.insert("webhook_events", {
      gateway_event_id: eventId, provider, event_type: eventType,
      payload, processed_at: null,
    }, { returning: false });
    let processed = false, note = "Evento registrado; mapeamento do " +
      "provedor escolhido ainda será ajustado aqui.";
    const data = payload.data || payload;
    if (["subscription_activated", "subscription_renewed",
         "assinatura_ativada", "assinatura_renovada"].includes(eventType) &&
        data.accountId && data.planCode) {
      await db.insert("subscriptions", {
        account_id: data.accountId,
        organization_id: data.organizationId || null,
        plan_code: data.planCode, status: "active",
        current_period_start: data.periodStart || nowIso(),
        current_period_end: data.periodEnd || null,
        gateway_customer_id: data.customerId || null,
        gateway_subscription_id: data.subscriptionId || null,
      }, { returning: false });
      processed = true; note = "Assinatura ativada/renovada no banco.";
    } else if (["subscription_canceled", "subscription_expired",
        "assinatura_cancelada"].includes(eventType) &&
        data.subscriptionId) {
      await db.update("subscriptions",
        { gateway_subscription_id: eq(data.subscriptionId) },
        { status: "canceled" });
      processed = true;
      note = "Assinatura suspensa; nenhum dado foi apagado.";
    } else if (["ebook_purchased", "compra_aprovada",
        "order_approved"].includes(eventType) && data.cpf &&
        docs.validCpf(data.cpf)) {
      const registry = await db.selectOne("cpf_registry", {
        select: "*", cpf_hash: eq(docs.documentHash(data.cpf, env)) });
      if (registry) {
        await db.update("cpf_registry",
          { cpf_hash: eq(registry.cpf_hash) },
          { ebook_purchase_ref: data.orderId || eventId });
        processed = true;
        note = "Compra do e-book ligada ao CPF (teste de 7 dias na aprovação).";
      }
    }
    if (processed)
      await db.update("webhook_events",
        { gateway_event_id: eq(eventId) }, { processed_at: nowIso() });
    return { received: true, duplicate: false, eventId, eventType,
      processed, note };
  }

  function visiblePlans(auth, modality) {
    const kind = auth && auth.account ? auth.account.kind
      : auth && auth.kind === "enrolled_student" ? "enrolled_student" : modality;
    const approved = !auth || !auth.account ||
      rules.registrationAccess(auth.account).approved;
    const allowed = approved ? rules.visiblePriceModalities(kind) : [];
    return { modality: kind || null,
      registrationStatus: auth && auth.account
        ? rules.registrationAccess(auth.account).status : null,
      plans: PLANS.filter((p) => allowed.includes(p.modality)) };
  }

  return {
    register, login, studentLogin, refreshSession, authenticate,
    requestPasswordReset, completePasswordReset, changePassword,
    requestPasswordReauthentication, passwordResetRedirectUrl,
    accountBundle,
    updateProfile, updateCrefRequest,
    listStudents, createStudent, updateStudent, studentProfile,
    myWeek, finishWorkout, markAttendance, calendar, createShareCard,
    uploadSharePhoto, listShareCards, getShareCard,
    saveWorkoutProgress, getWorkoutProgress, discardWorkoutProgress,
    myHistory, mySession, panelStudentHistory,
    panelListWorkouts, panelCreateWorkout, panelGetWorkout,
    panelUpdateWorkout, panelArchiveWorkout, panelAssignWorkout,
    panelStudentWorkouts, panelStandardTemplates,
    panelApplyStandardTemplate, panelGenerateStudentWeek, handleWebhook,
    panelReports, developerUsers, developerRegistrations,
    developerReviewRegistration, developerGrant, developerRevokeGrant,
    developerReviewCref, developerPushPublicKey,
    developerNotificationStatus, subscribeDeveloperPush,
    unsubscribeDeveloperPush, developerTestNotification,
    visiblePlans, publicStudent,
  };
}

module.exports = { createFitMundiService, ServiceError };
