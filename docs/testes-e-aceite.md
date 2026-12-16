# Testes e aceite

## Automatizados
```powershell
cd backend
npm test
```
57 testes, sem rede e sem segredos reais: objetivos principal/secundário/
ênfase e incompatibilidades, foco igual para masculino/feminino,
modalidades/preços/troca guiada × livre, Personal CPF/CREF, limites e
blocos, preços atuais, intensidade + presença automática,
compartilhamento (modelos/layouts/posições/fontes/texto livre),
desenvolvedor 15/30/60 e retenção, altura/peso e norte, barra compacta
embaixo, biblioteca de 157 exercícios/47 movimentos/150 frases, semana
gerada com ênfase em todos os dias, calendário e relatórios todos × um
aluno, configuração/health do Supabase (403 → orientação de GRANT),
CPF/CNPJ protegidos, fluxo completo do serviço com banco falso
(cadastro → CREF → aluno → presença → relatório → liberação dev) e
sessão expirada/finalização idempotente (401 `session_expired` sem erro
cru do JWT, refresh de conta/aluno com rotação, repetir a finalização
sem duplicar sessão/séries/presença).

## Ligação com o banco real
1. `.env` preenchido (URL `.supabase.co`, chaves, segredos do CPF).
2. Migração `20261214000100` aplicada no SQL Editor.
3. `node scripts/testar-supabase.js` → “Banco vinculado”.
4. `cd backend && npm start` → `http://localhost:3000/health/database`
   com `"ok": true`.

## Aceite manual mínimo
- Cadastrar Individual com e-book: teste de 7 dias; mesmo CPF de novo é
  bloqueado mesmo com outro e-mail; preços só Individual.
- Cadastrar Personal por CPF: CREF pendente não cadastra aluno; aprovar
  na área do desenvolvedor conferindo nome/número/situação ativa libera
  painel + teste; recusar mantém usuário comum sem apagar dados.
- Cadastrar Academia CNPJ: teste até 10 alunos; aluno entra com CPF +
  código, não vê preços, não edita treino, só opções do mesmo movimento.
- Supino reto na barra mostra halteres/polia/máquina embaixo; painel
  troca livremente no montador.
- Objetivo principal + secundário + ênfase + foco remontam a semana;
  ênfase aparece em todos os dias; explicação da quantidade de exercícios.
- Perfil só altura/peso; calendário verde/vermelho; 150 frases alternando.
- Finalizar treino exige intensidade, marca presença automática e abre
  compartilhamento com texto livre/fontes/posições/layouts. Com a sessão
  vencida (app aberto há mais de ~1h), finalizar renova pelo refresh e
  conclui sem mostrar erro de JWT e sem duplicar no histórico/calendário.
- Relatórios: todos e um aluno pelo nome, frequentou/não foi, evolução, CSV.
- Desenvolvedor: lista usuários, adiciona 15/30/60 dias, revoga; acesso
  expirado suspende sem apagar nenhum dado.
