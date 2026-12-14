# Checklist de publicação — FitMundi

## Proprietário (contas e decisões)
- [ ] Registrar domínio `usefitmundi.com.br` no CPF/CNPJ do proprietário
- [ ] Criar organização/projetos no **Supabase** em seu nome (MFA, plano Pro, região São Paulo/`sa-east-1` se disponível, senha do banco em cofre)
- [ ] Criar e-mail de suporte e definir provedor de e-mail transacional
- [ ] Escolher gateway de pagamento e abrir conta (sandbox + produção)
- [ ] Escolher plataforma de venda do e-book/bumps e ligar o checkout
- [ ] Contas Apple Developer e Google Play em nome do proprietário
- [ ] Decidir regra do Personal acima de 20 alunos
- [ ] Verificar marca no INPI e garantir @ do Instagram
- [ ] Revisão jurídica final: Privacidade (LGPD), Termos de Uso, Cancelamento/Reembolso (CDC)
- [ ] Definir hospedagem do site/painel/backend (banco fica no Supabase)

## Infraestrutura (Supabase — ver `docs/supabase.md`)
- [ ] DNS + SSL (site, `api.` e painel), HTTPS forçado
- [ ] Projetos Supabase separados: homologação e produção; desenvolvedor convidado com menor papel
- [ ] Migrações aplicadas (`supabase db push`) + seed de planos/objetivos
- [ ] Auth: confirmação de e-mail, SMTP próprio, URLs reais (sem localhost)
- [ ] Variáveis de ambiente fora do código; chave secreta só no backend/CI
- [ ] RLS testado com acesso cruzado entre organizações (API e Data API)
- [ ] Buckets privados conferidos; vídeo/foto só por URL assinada ou pasta do dono
- [ ] Backups diários do Pro visíveis + restauração testada em homologação
- [ ] Cópia externa dos buckets combinada (backup do banco não inclui Storage)
- [ ] SPF/DKIM/DMARC, monitoramento de erros e de webhooks, alertas de uso/gastos

## Produto
- [ ] Autenticação, CPF único protegido e máscara em toda exibição
- [ ] Isolamento por organização testado (acesso cruzado bloqueado)
- [ ] Testes de 7 dias: 1 por CPF (e-book) e painel com teto de 10 alunos
- [ ] Preços por modalidade; aluno cadastrado sem preços e treino em leitura
- [ ] Objetivos (máx. 3, incompatibilidades), observação, intensidade obrigatória
- [ ] Perfil só com altura/peso opcionais, dicas e norte automáticos; medidas antigas preservadas no histórico
- [ ] Botão de fechar (X/Fechar) em toda tela que abre, incl. compartilhar
- [ ] Modo desenvolvedor do proprietário: liberar 15/30/60 dias, revogar, histórico
- [ ] Retenção: sem renovação nenhum dado é apagado; volta intacto ao renovar
- [ ] Compartilhamento nos 9 filtros (texto livre, 6 fontes, 6 posições, 5 layouts) sem exercícios/intensidade/objetivo; foto ajustável
- [ ] Termos na aba Perfil (todos) e aceite versionado
- [ ] Suporte WhatsApp (17) 99600-1750, sem dia/horário, fila de espera
- [ ] Paleta oficial aplicada (preto/azuis/dourado só em destaques)

## Lojas
- [ ] Builds assinados iOS/Android com contas do proprietário
- [ ] Fichas das lojas, capturas, política de privacidade pública
- [ ] Declarações de dados (LGPD/privacidade das lojas) e revisão aprovada
- [ ] Teste fechado com usuários reais antes do lançamento aberto
