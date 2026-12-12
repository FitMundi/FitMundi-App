# Gateway, plataforma de venda, e-mail, vídeos, backups e hospedagem

Banco/Auth/Storage já decididos: **PostgreSQL no Supabase** (plano Pro como
referência de produção) — ver `docs/supabase.md`. Gateway e plataforma de
venda continuam pendentes de escolha do proprietário.

## Pagamentos (gateway a escolher pelo proprietário)

Opções já levantadas: **Asaas** (recomendado p/ começar: cartão/Pix/boleto em assinatura, Pix Automático p/ pessoa jurídica), Mercado Pago, Pagar.me, Iugu/Vindi (volume maior), Stripe (fora do Brasil). A assinatura do app/painel fica no gateway, que avisa o **backend** por webhook; o backend grava o resultado no Supabase. O gateway nunca acessa o banco direto. **Nenhuma escolha foi feita ainda.**

Regras de implementação:

- **Nunca armazenar número de cartão nem CVV.** Guardar só `gateway_customer_id`, `gateway_subscription_id`, `gateway_payment_id` e status.
- Webhook: validar assinatura do provedor, registrar em `webhook_events` (idempotência por id do evento) e só então ativar/renovar/suspender/cancelar.
- Teste de 7 dias **sem cobrança automática** ao final; sem renovação, acesso suspende e **nenhum dado é apagado**.
- Upgrade anual cobra só a diferença proporcional; downgrade agenda p/ renovação.
- Reembolso/arrependimento de 7 dias (CDC) refletido no acesso e no financeiro.
- Testar em sandbox: Pix, cartão aprovado/recusado, boleto vencido, cancelamento, chargeback e reenvio de webhook.

## Plataforma de venda (e-book e order bumps)

Plataforma tipo Hotmart/Kiwify (a escolher) vende e entrega e-book/bumps
por e-mail e avisa o backend por webhook assinado
(`SALES_PLATFORM_WEBHOOK_SECRET`): o backend registra em `webhook_events` e
libera o teste de 7 dias vinculado ao CPF comprador (um por CPF). A
plataforma nunca acessa o Supabase direto.

## E-mail

Conta/provedor a criar pelo proprietário (e-mail de suporte ainda não existe). Usos: verificação de conta e recuperação de senha (SMTP próprio ligado ao Supabase Auth), recibos, avisos de teste/renovação e entrega dos order bumps. Configurar SPF/DKIM/DMARC no domínio.

## Vídeos e fotos (Supabase Storage)

Buckets privados `exercise-videos`, `exercise-posters` e `user-photos`
(migração `20261211000200`). Vídeo/capa só por URL assinada curta gerada
pelo backend após conferir acesso ativo; foto do usuário na pasta do
próprio `auth.uid()`. Upload de vídeo é operação do proprietário/backend.

## Hospedagem e backups

- Domínio `usefitmundi.com.br` (a registrar) + SSL. Site, painel e backend/API precisam de hospedagem com HTTPS e processo contínuo (webhooks); o **banco não fica nessa hospedagem** — fica no Supabase, na conta do proprietário.
- Backups diários do banco no plano Pro (retenção de 7 dias — confirmar vigente), avaliar PITR com o crescimento, **teste de restauração** em homologação e cópia externa dos buckets (backup do banco não inclui arquivos do Storage).
- Ambientes separados: desenvolvimento local (Supabase CLI), homologação e produção (projetos Supabase distintos); segredos só em variáveis de ambiente/cofre, nunca no código.
- Monitoramento de erros, logs sem dados sensíveis (sem CPF inteiro, sem cartão, sem chave secreta) e alerta de falha de webhook.
