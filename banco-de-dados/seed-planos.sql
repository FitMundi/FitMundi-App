-- Espelho legível do seed (fonte: supabase/seed.sql + backend/src/config/).
-- Seed FitMundi (planos/objetivos atuais) — espelha backend/src/config/.
-- Preços oficiais de/por no padrão 9,99: não alterar sem o proprietário.
-- A migração 20261214000100 também aplica estes valores; este seed é para
-- bancos novos (supabase db reset) e pode rodar mais de uma vez.
insert into plans (code, modality, billing, student_limit, price_from_cents, price_cents) values
('individual_mensal','individual','monthly',1,6999,3999),
('individual_anual','individual','annual_12x',1,3999,2999),
('personal_10_mensal','personal','monthly',10,12999,9999),
('personal_15_mensal','personal','monthly',15,16999,12999),
('personal_20_mensal','personal','monthly',20,19999,14999),
('personal_10_anual','personal','annual_12x',10,9999,7999),
('personal_15_anual','personal','annual_12x',15,12999,10999),
('personal_20_anual','personal','annual_12x',20,14999,12999),
('academia_50_mensal','academia','monthly',50,29999,22999),
('academia_100_mensal','academia','monthly',100,37999,28999),
('academia_200_mensal','academia','monthly',200,45999,34999),
('academia_300_mensal','academia','monthly',300,57999,43999),
('academia_500_mensal','academia','monthly',500,71999,54999),
('academia_1000_mensal','academia','monthly',1000,129999,98998),
('academia_1500_mensal','academia','monthly',1500,189999,148497),
('academia_50_anual','academia','annual_12x',50,22999,18999),
('academia_100_anual','academia','annual_12x',100,28999,23999),
('academia_200_anual','academia','annual_12x',200,34999,28999),
('academia_300_anual','academia','annual_12x',300,43999,36999),
('academia_500_anual','academia','annual_12x',500,54999,45999),
('academia_1000_anual','academia','annual_12x',1000,98999,81999),
('academia_1500_anual','academia','annual_12x',1500,148999,122999)
on conflict (code) do update set modality=excluded.modality, billing=excluded.billing,
  student_limit=excluded.student_limit, price_from_cents=excluded.price_from_cents,
  price_cents=excluded.price_cents;

insert into goals (code, label, is_strengthening, group_kind) values
('emagrecimento','Emagrecimento',false,'principal'),
('forca','Ganhar força',false,'principal'),
('hipertrofia','Aumentar massa magra (hipertrofia)',false,'principal'),
('definicao','Definição',false,'principal'),
('ganho-massa','Ganho de massa',false,'principal'),
('recomposicao','Recomposição corporal',false,'principal'),
('resistencia','Resistência muscular',false,'principal'),
('condicionamento','Condicionamento físico',false,'principal'),
('saude','Saúde e qualidade de vida',false,'principal'),
('performance','Performance esportiva',false,'principal'),
('sair-sedentarismo','Sair do sedentarismo',false,'principal'),
('manutencao','Manutenção do físico',false,'principal'),
('mobilidade','Mobilidade',false,'secundario'),
('postura','Postura',false,'secundario'),
('equilibrio','Equilíbrio e coordenação',false,'secundario'),
('flexibilidade','Flexibilidade',false,'secundario'),
('fortalecer-ombro','Fortalecimento de ombro',true,'fortalecimento'),
('fortalecer-joelho','Fortalecimento de joelho',true,'fortalecimento'),
('fortalecer-costas','Fortalecimento de costas',true,'fortalecimento'),
('fortalecer-quadril','Fortalecimento de quadril',true,'fortalecimento'),
('fortalecer-tornozelo','Fortalecimento de tornozelo',true,'fortalecimento'),
('fortalecer-core','Fortalecimento de core/lombar',true,'fortalecimento'),
('fortalecer-punho-cotovelo','Fortalecimento de punho/cotovelo',true,'fortalecimento')
on conflict (code) do update set label=excluded.label,
  is_strengthening=excluded.is_strengthening, group_kind=excluded.group_kind;
