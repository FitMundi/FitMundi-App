# App do aluno — FitMundi (base)

Estrutura inicial e especificação de telas. A tecnologia (nativo ou multiplataforma) e os builds assinados são etapa do desenvolvedor, com contas Apple/Google do proprietário. O MVP aprovado é a referência visual/de fluxo.

**Supabase:** login pelo Supabase Auth e apenas a chave publicável (anon) no app — nunca a chave secreta/service role. Dados sensíveis (CPF, teste, preços, assinatura) passam pela API do backend; vídeos/fotos chegam por URL assinada dos buckets privados. Ver `../docs/supabase.md`.

## Telas (5 abas)
- **Início**: teste de 7 dias, CPF mascarado, plano, método de treino explicado, norte automático.
- **Treino**: treino do dia e semana (A–E conforme método); execução com iniciar/pausar/retomar/finalizar, séries/cargas, observação por exercício, intensidade obrigatória (6 tipos) e comentário opcional. Na execução, a **barra de tempo do treino e de descanso é fixa/travada no exercício atual** (não rola como segunda aba), mostrando **“Exercício X de N”** e avançando automaticamente ao finalizar cada exercício até concluir o treino — ver `src/screens/WorkoutExecution.md`.
- **Biblioteca**: exercícios pesquisáveis e os 8 métodos (vídeos no bucket privado `exercise-videos`, por URL assinada).
- **Evolução**: 7–90 dias só com registros reais, peso/medidas, conquistas e histórico com compartilhamento.
- **Perfil**: objetivos (até 3), dias/semana, nível, duração, peso/altura/medidas **opcionais** com dicas/norte automáticos, planos **só da modalidade** (aluno cadastrado: sem preços), WhatsApp de suporte e **Termos** (Privacidade LGPD, Termos de Uso, Cancelamento/Reembolso CDC).

Toda tela que abre tem **X no topo e/ou botão Fechar** no final, incluindo compartilhar foto.

## Compartilhamento
8 modelos (ver `docs/regras-treino-compartilhamento.md`), foto da galeria ajustável, sem exercícios/intensidade/objetivo/método.

Tema em `src/config/theme.js`; lista de telas em `src/screens/README.md`.
