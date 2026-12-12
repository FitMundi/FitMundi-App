// FitMundi — planos e preços oficiais (centavos). Fonte única da verdade.
// "de" = preço riscado promocional; "por" = preço cobrado.
// Não alterar valores sem decisão do proprietário. Ver docs/regras-negocio.md.
"use strict";

const PLANS = [
  // Individual (CPF)
  { code: "individual_mensal", modality: "individual", billing: "monthly",
    studentLimit: 1, priceFromCents: 6999, priceCents: 3999 },
  { code: "individual_anual", modality: "individual", billing: "annual_12x",
    studentLimit: 1, priceFromCents: 3999, priceCents: 2999 }, // por parcela

  // Personal (CNPJ) — mensal de/por; anual = valor da parcela (12x)
  { code: "personal_10_mensal", modality: "personal", billing: "monthly",
    studentLimit: 10, priceFromCents: 12999, priceCents: 9999 },
  { code: "personal_15_mensal", modality: "personal", billing: "monthly",
    studentLimit: 15, priceFromCents: 16999, priceCents: 12999 },
  { code: "personal_20_mensal", modality: "personal", billing: "monthly",
    studentLimit: 20, priceFromCents: 19999, priceCents: 14999 },
  { code: "personal_10_anual", modality: "personal", billing: "annual_12x",
    studentLimit: 10, priceFromCents: null, priceCents: 7999 },
  { code: "personal_15_anual", modality: "personal", billing: "annual_12x",
    studentLimit: 15, priceFromCents: null, priceCents: 10999 },
  { code: "personal_20_anual", modality: "personal", billing: "annual_12x",
    studentLimit: 20, priceFromCents: null, priceCents: 12999 },

  // Academia (CNPJ)
  { code: "academia_50_mensal", modality: "academia", billing: "monthly",
    studentLimit: 50, priceFromCents: 29999, priceCents: 22999 },
  { code: "academia_100_mensal", modality: "academia", billing: "monthly",
    studentLimit: 100, priceFromCents: 37999, priceCents: 28999 },
  { code: "academia_200_mensal", modality: "academia", billing: "monthly",
    studentLimit: 200, priceFromCents: 45999, priceCents: 34999 },
  { code: "academia_300_mensal", modality: "academia", billing: "monthly",
    studentLimit: 300, priceFromCents: 57999, priceCents: 43999 },
  { code: "academia_500_mensal", modality: "academia", billing: "monthly",
    studentLimit: 500, priceFromCents: 71999, priceCents: 54999 },
  { code: "academia_50_anual", modality: "academia", billing: "annual_12x",
    studentLimit: 50, priceFromCents: null, priceCents: 18999 },
  { code: "academia_100_anual", modality: "academia", billing: "annual_12x",
    studentLimit: 100, priceFromCents: null, priceCents: 23999 },
  { code: "academia_200_anual", modality: "academia", billing: "annual_12x",
    studentLimit: 200, priceFromCents: null, priceCents: 28999 },
  { code: "academia_300_anual", modality: "academia", billing: "annual_12x",
    studentLimit: 300, priceFromCents: null, priceCents: 36999 },
  { code: "academia_500_anual", modality: "academia", billing: "annual_12x",
    studentLimit: 500, priceFromCents: null, priceCents: 45999 },
];

// Blocos acima de 500 (só Academia): múltiplos de 500, 10% off no total.
// Mensal calculado; anual 12x é preço fechado definido (não recalcular).
const ACADEMIA_BLOCK = {
  blockSize: 500,
  monthlyBaseCents: 54999,       // faixa de 500
  discountRate: 0.10,
  annual12xByStudents: { 1000: 81999, 1500: 122999 },
};

// Produto avulso (order bump), pagamento único/vitalício.
const ONE_TIME_PRODUCTS = [
  { code: "guia_alimentacao_suplementacao", priceFromCents: 1999, priceCents: 1199 },
];

const TRIAL = { days: 7, panelStudentLimit: 10, autoCharge: false };
const SUPPORT_WHATSAPP = "(17) 99600-1750"; // sem dia/horário; fila de espera

module.exports = { PLANS, ACADEMIA_BLOCK, ONE_TIME_PRODUCTS, TRIAL, SUPPORT_WHATSAPP };
