-- Seed FitMundi (planos/objetivos) — espelha banco-de-dados/seed-planos.sql
-- e backend/src/config/. Preços oficiais: não alterar sem o proprietário.

-- FitMundi — seed de planos/objetivos (espelha backend/src/config/).
INSERT INTO plans (code, modality, billing, student_limit, price_from_cents, price_cents) VALUES
('individual_mensal','individual','monthly',1,6999,3999),
('individual_anual','individual','annual_12x',1,3999,2999),
('personal_10_mensal','personal','monthly',10,12999,9999),
('personal_15_mensal','personal','monthly',15,16999,12999),
('personal_20_mensal','personal','monthly',20,19999,14999),
('personal_10_anual','personal','annual_12x',10,NULL,7999),
('personal_15_anual','personal','annual_12x',15,NULL,10999),
('personal_20_anual','personal','annual_12x',20,NULL,12999),
('academia_50_mensal','academia','monthly',50,29999,22999),
('academia_100_mensal','academia','monthly',100,37999,28999),
('academia_200_mensal','academia','monthly',200,45999,34999),
('academia_300_mensal','academia','monthly',300,57999,43999),
('academia_500_mensal','academia','monthly',500,71999,54999),
('academia_50_anual','academia','annual_12x',50,NULL,18999),
('academia_100_anual','academia','annual_12x',100,NULL,23999),
('academia_200_anual','academia','annual_12x',200,NULL,28999),
('academia_300_anual','academia','annual_12x',300,NULL,36999),
('academia_500_anual','academia','annual_12x',500,NULL,45999)
ON CONFLICT (code) DO UPDATE SET price_from_cents=EXCLUDED.price_from_cents,
  price_cents=EXCLUDED.price_cents, student_limit=EXCLUDED.student_limit;
-- Blocos Academia >500: calcular (blocos de 500, 10% off mensal;
-- anual 12x fechado: 1000 alunos=81999, 1500=122999 centavos/parcela).

INSERT INTO goals (code, label, is_strengthening) VALUES
('emagrecimento','Emagrecimento',FALSE),('definicao','Definição',FALSE),
('hipertrofia','Hipertrofia',FALSE),('ganho_de_massa','Ganho de massa',FALSE),
('recomposicao','Recomposição',FALSE),('forca','Força',FALSE),
('resistencia','Resistência',FALSE),('condicionamento','Condicionamento',FALSE),
('ombro','Fortalecimento de ombro',TRUE),('joelho','Fortalecimento de joelho',TRUE),
('costas','Fortalecimento de costas',TRUE),('quadril','Fortalecimento de quadril',TRUE),
('tornozelo','Fortalecimento de tornozelo',TRUE),
('core_lombar','Core/lombar',TRUE),('punho_cotovelo','Punho/cotovelo',TRUE)
ON CONFLICT (code) DO NOTHING;
