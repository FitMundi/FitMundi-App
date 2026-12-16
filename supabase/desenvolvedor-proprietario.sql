-- ============================================================
-- FitMundi — marcar o SEU cadastro como DESENVOLVEDOR/proprietário
-- (alternativa pelo e-mail; o caminho principal é pelo seu CPF, no seu
-- computador: node scripts/vincular-desenvolvedor-cpf.js — o CPF é
-- digitado sem aparecer na tela e nunca vai para chat/log)
-- ============================================================
-- O desenvolvedor tem login e senha próprios, como um cadastro normal
-- (Supabase Auth). Este código NÃO cria conta, NÃO cria senha e não
-- guarda nenhum segredo: ele só marca a sua conta JÁ CADASTRADA como
-- desenvolvedor/proprietário (is_platform_owner = true) e aprovada.
-- É esse login que acessa a área do desenvolvedor: aprovar/negar
-- cadastros, usuários, liberar dias (grants) e fila de CREF — e ele
-- nunca fica pendente, mesmo que todo cadastro novo nasça pendente.
--
-- PASSO A PASSO:
--   1. Primeiro cadastre-se no aplicativo normalmente, com o seu
--      e-mail e uma senha criada por você (a senha é só sua: nunca
--      envie em chat para ninguém). Seu cadastro vai nascer pendente,
--      igual ao de todo mundo — é o passo 2 que promove você.
--   2. Confira se o e-mail abaixo é mesmo o do seu cadastro:
--      usefitmundi@hotmail.com
--      Se você se cadastrou com outro e-mail, troque só esse e-mail
--      nas duas linhas marcadas com <<<<
--   3. Rode antes a migração de aprovação de cadastro
--      (supabase/migrations/20261214000200_aprovacao_cadastro.sql).
--   4. Supabase → seu projeto → SQL Editor → New query → cole este
--      arquivo inteiro → Run.
--   5. No fim aparece a conferência: is_platform_owner = true e
--      registration_status = aprovado. Pronto: entre no aplicativo
--      com seu e-mail e sua senha e a área do desenvolvedor é sua.
--
-- Se a conta ainda não existir, o código avisa e não muda nada:
-- cadastre-se no aplicativo primeiro e rode de novo. Pode rodar mais
-- de uma vez sem problema (não duplica nada).
-- ============================================================

do $$
declare
  v_email text := 'usefitmundi@hotmail.com';  -- <<<< confira / troque aqui
  v_updated int;
begin
  update accounts set
    is_platform_owner = true,
    registration_status = 'aprovado',
    status = 'active'
  where lower(email) = lower(v_email);

  get diagnostics v_updated = row_count;

  if v_updated = 0 then
    raise exception
      'Conta % ainda nao existe. Cadastre-se primeiro no aplicativo com esse e-mail e uma senha criada por voce, depois rode este codigo de novo para virar desenvolvedor.',
      v_email;
  end if;
end $$;

-- Conferencia: tem que voltar 1 linha, true / aprovado
select email, kind, is_platform_owner, registration_status, status
from accounts
where lower(email) = lower('usefitmundi@hotmail.com');  -- <<<< mesmo e-mail
