// FitMundi — planos e preços oficiais atuais (centavos, padrão 9,99).
// "de" riscado promocional / "por" cobrado. Anual = valor da parcela (12x),
// com o mensal como "de". Não alterar sem decisão do proprietário.
"use strict";

const PLANS = [
  { code: "individual_mensal", modality: "individual", billing: "monthly",
    label: "Individual", studentLimit: 1, priceFromCents: 6999, priceCents: 3999 },
  { code: "individual_anual", modality: "individual", billing: "annual_12x",
    label: "Individual anual (12x)", studentLimit: 1, priceFromCents: 3999, priceCents: 2999 },

  { code: "personal_10_mensal", modality: "personal", billing: "monthly",
    label: "Personal até 10 alunos", studentLimit: 10, priceFromCents: 12999, priceCents: 9999 },
  { code: "personal_15_mensal", modality: "personal", billing: "monthly",
    label: "Personal até 15 alunos", studentLimit: 15, priceFromCents: 16999, priceCents: 12999 },
  { code: "personal_20_mensal", modality: "personal", billing: "monthly",
    label: "Personal até 20 alunos", studentLimit: 20, priceFromCents: 19999, priceCents: 14999 },
  { code: "personal_10_anual", modality: "personal", billing: "annual_12x",
    label: "Personal até 10 alunos anual (12x)", studentLimit: 10, priceFromCents: 9999, priceCents: 7999 },
  { code: "personal_15_anual", modality: "personal", billing: "annual_12x",
    label: "Personal até 15 alunos anual (12x)", studentLimit: 15, priceFromCents: 12999, priceCents: 10999 },
  { code: "personal_20_anual", modality: "personal", billing: "annual_12x",
    label: "Personal até 20 alunos anual (12x)", studentLimit: 20, priceFromCents: 14999, priceCents: 12999 },

  { code: "academia_50_mensal", modality: "academia", billing: "monthly",
    label: "Academia até 50 alunos", studentLimit: 50, priceFromCents: 29999, priceCents: 22999 },
  { code: "academia_100_mensal", modality: "academia", billing: "monthly",
    label: "Academia até 100 alunos", studentLimit: 100, priceFromCents: 37999, priceCents: 28999 },
  { code: "academia_200_mensal", modality: "academia", billing: "monthly",
    label: "Academia até 200 alunos", studentLimit: 200, priceFromCents: 45999, priceCents: 34999 },
  { code: "academia_300_mensal", modality: "academia", billing: "monthly",
    label: "Academia até 300 alunos", studentLimit: 300, priceFromCents: 57999, priceCents: 43999 },
  { code: "academia_500_mensal", modality: "academia", billing: "monthly",
    label: "Academia até 500 alunos", studentLimit: 500, priceFromCents: 71999, priceCents: 54999 },
  { code: "academia_1000_mensal", modality: "academia", billing: "monthly",
    label: "Academia até 1.000 alunos", studentLimit: 1000, priceFromCents: 129999, priceCents: 98998,
    note: "2 blocos de 500 alunos com 10% de desconto no total." },
  { code: "academia_1500_mensal", modality: "academia", billing: "monthly",
    label: "Academia até 1.500 alunos", studentLimit: 1500, priceFromCents: 189999, priceCents: 148497,
    note: "3 blocos de 500 alunos com 10% de desconto no total." },
  { code: "academia_50_anual", modality: "academia", billing: "annual_12x",
    label: "Academia até 50 alunos anual (12x)", studentLimit: 50, priceFromCents: 22999, priceCents: 18999 },
  { code: "academia_100_anual", modality: "academia", billing: "annual_12x",
    label: "Academia até 100 alunos anual (12x)", studentLimit: 100, priceFromCents: 28999, priceCents: 23999 },
  { code: "academia_200_anual", modality: "academia", billing: "annual_12x",
    label: "Academia até 200 alunos anual (12x)", studentLimit: 200, priceFromCents: 34999, priceCents: 28999 },
  { code: "academia_300_anual", modality: "academia", billing: "annual_12x",
    label: "Academia até 300 alunos anual (12x)", studentLimit: 300, priceFromCents: 43999, priceCents: 36999 },
  { code: "academia_500_anual", modality: "academia", billing: "annual_12x",
    label: "Academia até 500 alunos anual (12x)", studentLimit: 500, priceFromCents: 54999, priceCents: 45999 },
  { code: "academia_1000_anual", modality: "academia", billing: "annual_12x",
    label: "Academia até 1.000 alunos anual (12x)", studentLimit: 1000, priceFromCents: 98999, priceCents: 81999 },
  { code: "academia_1500_anual", modality: "academia", billing: "annual_12x",
    label: "Academia até 1.500 alunos anual (12x)", studentLimit: 1500, priceFromCents: 148999, priceCents: 122999 },
];

const ACADEMIA_BLOCK = {
  blockSize: 500, monthlyBaseCents: 54999, discountRate: 0.10,
  annual12xByStudents: { 1000: 81999, 1500: 122999 },
};
// Avulsos (pagamento único/vitalício). E-book e bumps em PDF são vendidos
// pela plataforma; aqui só o preço oficial p/ página de vendas.
const ONE_TIME_PRODUCTS = [
  { code: "ebook_fitmundi", priceFromCents: 3999, priceCents: 2799 },
  { code: "guia_alimentacao_suplementacao", priceFromCents: 1999, priceCents: 1199 },
];
const TRIAL = { days: 7, panelStudentLimit: 10, autoCharge: false };
const SUPPORT_WHATSAPP = "(17) 99600-1750"; // sem dia/horário; fila de espera
const planByCode = (code) => PLANS.find((p) => p.code === code) || null;

module.exports = { PLANS, ACADEMIA_BLOCK, ONE_TIME_PRODUCTS, TRIAL, SUPPORT_WHATSAPP, planByCode };
