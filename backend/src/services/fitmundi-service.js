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

class ServiceError extends Error {
  constructor(message, status = 400, code = null) {
    super(message); this.name = "ServiceError"; this.status = status; this.code = code;
  }
}
const fail = (message, status, code) => { throw new ServiceError(message, status, code); };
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

function createFitMundiService({ db, env = process.env } = {}) {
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
      db.select("trials", { select: "*",
        or: orgId ? `(account_id.eq.${accountId},organization_id.eq.${orgId})`
                  : `(account_id.eq.${accountId})`,
        order: "created_at.desc" }),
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
    return {
      ...status,
      panelReleased: cref.panelReleased,
      crefStatus: account.cref_status || null,
      subscription: activeSub || null,
      plan: activeSub ? planByCode(activeSub.plan_code) : null,
      trial: activeTrial || null,
      trialEndsAt: activeTrial ? activeTrial.ends_at : null,
      grant: activeGrant || null,
      grantEndsAt: activeGrant ? activeGrant.ends_at : null,
      // Acesso ao painel só com CREF aprovado (Personal por CPF).
      usable: status.active && cref.panelReleased,
    };
  }

  function publicAccount(account, user, organization, access, goals) {
    return {
      id: account.id, kind: account.kind, modality: account.kind,
      email: account.email, name: user ? user.full_name : null,
      businessName: organization ? organization.legal_name : account.business_name || null,
      isPlatformOwner: Boolean(account.is_platform_owner),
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
        status: "active",
      });
      await db.insert("cpf_registry", {
        cpf_hash: cpfHash, account_id: account.id,
        cpf_encrypted: docs.toByteaHex(docs.encryptDocument(input.cpf, env)),
        cpf_last2: docs.onlyDigits(input.cpf).slice(-2),
        ebook_purchase_ref: input.ebookPurchaseRef || null,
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
        equipment_preference: input.equipmentPreference || [],
      });
      if (goalsInput) await saveGoals(user.id, goalsInput);

      // Teste grátis de 7 dias, sem cobrança automática.
      if (modality === "individual" && input.ebookPurchased) {
        await db.insert("trials", {
          account_id: account.id, cpf_hash: cpfHash,
          starts_at: nowIso(), ends_at: addDaysIso(nowIso(), TRIAL.days),
        }, { returning: false });
        await db.update("cpf_registry", { cpf_hash: eq(cpfHash) },
          { trial_used_at: nowIso() });
      }
      if (organization) {
        await db.insert("trials", {
          account_id: account.id, organization_id: organization.id,
          student_limit: TRIAL.panelStudentLimit,
          starts_at: nowIso(), ends_at: addDaysIso(nowIso(), TRIAL.days),
        }, { returning: false });
      }
      // Personal por CPF: teste/painel só depois da aprovação do CREF.
      await audit(account.id, organization && organization.id,
        "account_registered", "accounts", account.id, { modality });
      const bundle = await accountBundle(account);
      return { account: bundle.public,
        message: crefData
          ? "Cadastro feito. Seu CREF entrou em verificação: alunos e planos Personal liberam após a aprovação do proprietário."
          : "Cadastro feito. Bem-vindo ao FitMundi." };
    } catch (err) {
      if (!account) { try { await db.authDeleteUser(authUser.id); } catch {} }
      throw err;
    }
  }

  async function login({ email, password } = {}) {
    const session = await db.authSignIn({
      email: String(email || "").trim().toLowerCase(), password: String(password || "") });
    const authUserId = session.user && session.user.id;
    const account = await db.selectOne("accounts", {
      select: "*", auth_user_id: eq(authUserId) });
    if (!account) fail("Conta não encontrada para este login.", 404);
    const bundle = await accountBundle(account);
    return {
      accessToken: session.access_token, refreshToken: session.refresh_token,
      expiresIn: session.expires_in, account: bundle.public,
    };
  }

  // Aluno cadastrado: CPF + código de acesso (sessão própria do backend).
  async function studentLogin({ cpf, accessCode } = {}) {
    if (!docs.validCpf(cpf)) fail("CPF inválido.", 422);
    const cpfHash = docs.documentHash(cpf, env);
    const user = await db.selectOne("users", {
      select: "*", cpf_hash: eq(cpfHash) });
    if (!user || !verifyAccessCode(accessCode, user.access_code_hash))
      fail("CPF ou código de acesso incorreto.", 401);
    const token = `fm_${crypto.randomBytes(32).toString("base64url")}`;
    await db.insert("app_sessions", {
      token_hash: hashToken(token), user_id: user.id,
      organization_id: user.organization_id,
      expires_at: addDaysIso(nowIso(), 30),
    }, { returning: false });
    return { accessToken: token, student: await publicStudent(user) };
  }

  async function authenticate(token) {
    if (!token) fail("Sessão expirada. Entre de novo.", 401, "unauthorized");
    if (String(token).startsWith("fm_")) {
      const session = await db.selectOne("app_sessions", {
        select: "*", token_hash: eq(hashToken(token)) });
      if (!session || session.revoked_at ||
          new Date(session.expires_at).getTime() <= Date.now())
        fail("Sessão expirada. Entre de novo.", 401, "unauthorized");
      const user = await db.selectOne("users", { select: "*", id: eq(session.user_id) });
      if (!user) fail("Aluno não encontrado.", 404);
      return { kind: "enrolled_student", user,
               organizationId: user.organization_id, account: null };
    }
    const authUser = await db.authGetUser(token);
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

  function requirePanel(auth) {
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
      patch.equipment_preference = input.equipmentPreference || [];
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
    const user = auth.user;
    if (!user) fail("Perfil não encontrado.", 404);
    const goals = await goalsOf(user.id);
    const week = workoutDomain.buildWeek({
      sex: sexFromDb(user.sex), goals, bodyFocus: user.body_focus || [],
      daysPerWeek: user.training_days_per_week || 3,
      experience: user.experience_level || "iniciante",
      durationMin: user.session_minutes || 60,
      equipmentPreference: user.equipment_preference || [],
    });
    return { ...week, swapMode: rules.workoutSwapMode(auth.kind),
      explanation: week.days.map((day) => ({
        label: day.label,
        text: workoutDomain.exerciseCountExplanation({
          goals, experience: week.experience, daysPerWeek: week.daysPerWeek,
          durationMin: week.durationMin, exerciseCount: day.exercises.length,
          managed: auth.kind === "enrolled_student" }),
      })) };
  }

  async function finishWorkout(auth, input = {}) {
    const user = auth.user;
    if (!user) fail("Perfil não encontrado.", 404);
    const finish = rules.validateWorkoutFinish(input);
    if (!finish.ok) fail(finish.error, 422, "intensity_required");
    const startedAt = input.startedAt || nowIso();
    const finishedAt = input.finishedAt || nowIso();
    const setLogs = input.setLogs || [];
    const total = rules.totalWeightKg(setLogs);
    const session = await db.insert("workout_sessions", {
      user_id: user.id, organization_id: user.organization_id || null,
      account_id: auth.account ? auth.account.id : null,
      workout_id: input.workoutId || null,
      workout_name: input.workoutName || "Treino",
      started_at: startedAt, finished_at: finishedAt,
      duration_seconds: input.durationSeconds ??
        Math.max(0, Math.round((new Date(finishedAt) - new Date(startedAt)) / 1000)),
      intensity: finish.intensity, comment: finish.comment,
      total_weight_kg: total,
    });
    for (const log of setLogs) {
      await db.insert("set_logs", {
        session_id: session.id, exercise_name: log.exerciseName || null,
        set_number: log.setNumber || 1, reps: log.reps ?? null,
        load_kg: log.loadKg ?? null, observation: log.observation || null,
      }, { returning: false });
    }
    // Presença automática: iniciou + finalizou no app = presença do dia.
    const attendance = rules.automaticAttendance({
      startedAt, finishedAt, intensity: input.intensity });
    let attendanceRow = null;
    if (attendance.ok) {
      const existing = await db.selectOne("attendance", {
        select: "*", student_user_id: eq(user.id),
        attended_on: eq(attendance.attendedOn), source: eq("automatic_app") });
      attendanceRow = existing || await db.insert("attendance", {
        organization_id: user.organization_id || null,
        account_id: auth.account ? auth.account.id : null,
        student_user_id: user.id, workout_id: input.workoutId || null,
        workout_name: input.workoutName || "Treino",
        session_id: session.id, attended_on: attendance.attendedOn,
        source: "automatic_app",
      });
    }
    return { session, totalWeightKg: total, attendance: attendanceRow,
      message: "Treino finalizado e presença do dia marcada automaticamente." };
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
    const valid = rules.validateShareCard(input);
    if (!valid.ok) fail(valid.error, 422);
    if (!input.sessionId) return { card: valid.card, saved: false };
    const session = await db.selectOne("workout_sessions", {
      select: "*", id: eq(input.sessionId) });
    if (!session || (auth.user && session.user_id !== auth.user.id))
      fail("Treino não encontrado.", 404);
    const row = await db.insert("share_cards", {
      session_id: input.sessionId, template: valid.card.model,
      model: valid.card.model, layout: valid.card.layout,
      position: valid.card.position, font: valid.card.font,
      custom_text: valid.card.customText || null,
      photo_path: input.photoPath || null,
      photo_transform: input.photoTransform || {},
    });
    return { card: { ...valid.card, id: row.id }, saved: true };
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
      if (!access.trial && !access.subscription && !access.grant)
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

  function visiblePlans(auth, modality) {
    const kind = auth && auth.account ? auth.account.kind
      : auth && auth.kind === "enrolled_student" ? "enrolled_student" : modality;
    const allowed = rules.visiblePriceModalities(kind);
    return { modality: kind || null,
             plans: PLANS.filter((p) => allowed.includes(p.modality)) };
  }

  return {
    register, login, studentLogin, authenticate, accountBundle,
    updateProfile, updateCrefRequest,
    listStudents, createStudent, updateStudent, studentProfile,
    myWeek, finishWorkout, markAttendance, calendar, createShareCard,
    panelReports, developerUsers, developerGrant, developerRevokeGrant,
    developerReviewCref, visiblePlans, publicStudent,
  };
}

module.exports = { createFitMundiService, ServiceError };
