# Testes e critérios de aceite

Automatizados neste pacote: `node --test "testes/*.test.js"` (regras puras).
O desenvolvedor deve acrescentar testes de API/banco e E2E cobrindo:

## Aceite funcional
- [ ] Mesmo CPF com outro e-mail é bloqueado; CPF exibido sempre mascarado
- [ ] Teste Individual: 7 dias, 1 por CPF, vinculado ao e-book, sem auto-cobrança
- [ ] Teste Personal/Academia: 11º aluno bloqueado com aviso p/ assinar
- [ ] Cada modalidade vê só os próprios preços; aluno cadastrado vê nenhum
- [ ] Aluno cadastrado não edita treino (somente leitura)
- [ ] Até 3 objetivos; pares incompatíveis mostram a mensagem oficial
- [ ] Trocar objetivo principal muda método/semana; dias/nível/duração conjugam
- [ ] Observação por exercício salva e visível ao profissional
- [ ] Barra de tempo/descanso fixa no exercício atual: não rola como
      segunda aba, mostra “Exercício X de N”, avança sozinha ao finalizar
      cada exercício (1 → 2 → …) e conclui o treino no último
- [ ] Finalizar sem intensidade é bloqueado; comentário é opcional
- [ ] 8 cartões de compartilhamento sem exercícios/intensidade/objetivo/método,
      com duração, peso total (oculto sem cargas), data, marca e foto ajustável
- [ ] Presença do dia + treino feito; treino padrão atribuível ao aluno
- [ ] Upgrade anual cobra só diferença proporcional; downgrade só na renovação
- [ ] Blocos de 500 com 10% off conferem (1.000 = R$ 989,98/mês)
- [ ] Termos acessíveis na aba Perfil de todos; aceite versionado registrado
- [ ] Peso/altura/medidas opcionais; norte/dicas atualizam ao informar
- [ ] Toda tela que abre tem X e/ou botão Fechar (incl. compartilhar foto)
- [ ] Modo desenvolvedor: liberar 15/30/60 dias, revogar e ver histórico;
      pessoa vê dias restantes; quem não é proprietário não acessa
- [ ] Sem renovação/fim de teste ou liberação: acesso suspende, nenhum
      dado some e tudo volta intacto ao renovar/liberar de novo

## Aceite técnico/segurança (Supabase)
- [ ] Acesso cruzado entre organizações retorna 403/404 em todas as rotas
- [ ] RLS: com chave publicável + login de uma academia, Data API não lê
      nem escreve linha de outra; anon não lê nada; `plans`/`cpf_registry`/
      pagamentos/liberações inacessíveis ao cliente
- [ ] Chave secreta (service role) ausente de app/site/painel/logs/repo
- [ ] Buckets privados: vídeo só por URL assinada com acesso ativo; foto
      de outro usuário inacessível; upload fora da pasta do dono bloqueado
- [ ] Migrações sobem do zero em homologação (`db reset`/`db push`) + seed
- [ ] Webhook duplicado (gateway e plataforma de venda) não duplica
      cobrança/acesso/teste (idempotência)
- [ ] Nenhum cartão/CVV/CPF inteiro em banco, logs ou respostas da API
- [ ] Backup do Pro restaurado em homologação; login/treino/assinatura ok
- [ ] Segredos fora do código; `.env` fora do repositório
