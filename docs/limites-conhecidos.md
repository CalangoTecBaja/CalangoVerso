# Limites conhecidos

Honesto e curto: o que limita hoje, sem prometer o que não existe.

## Plataforma e planos

- **Repositório público** (`CalangoTecBaja/CalangoVerso`) para permanecer
  no Vercel Hobby. Segredo só em variável de ambiente; código público
  não pode conter dado da equipe.
- **Supabase Free**: Storage recusa arquivo >50 MB (por isso a prévia CAD
  é otimizada no navegador e o arquivo completo fica no Drive); mailer
  embutido de 2 e-mails/hora (confirmação desligada, fila de aprovação é
  o controle); limites de backup/restauração do plano vigente.
- **CI**: a integração de publicação não empurra
  `.github/workflows/`, então o `ci.yml` com descoberta automática de
  suítes pede uma última colagem manual pela web. Depois dela, suíte
  nova entra só no `package.json`. O workflow versionado descobre
  todas as suítes por partição, com guarda de cobertura e job de
  Postgres descartável; confirme a execução e o resultado no GitHub
  Actions para cada commit, sem presumir sucesso.
- **PWA/cache**: service worker não cacheia dado autenticado, mas cache
  antigo já serviu bundle velho; em caso de tela contradizendo o banco,
  limpe os dados do site e use `calango-verso.vercel.app`.

## Pendências (decisão/configuração, não código escondido)

- **Tema claro** (OR6): decisão de Marcelo pendente, claro de verdade
  ou moldura escura declarada como identidade, e opção seguir o
  sistema. Até lá, o tema claro é inversão parcial com moldura
  escura; a OR6 só garantiu contraste legível nos dois temas, sem
  redesenho.

- **SMTP próprio** para recuperação de senha confiável.
- **Base legal e retenção LGPD** a definir pela equipe antes de dado
  sensível real em massa.
- **Subsistemas 5 × 7**: a plataforma nasceu com 7 subsistemas
  configuráveis ("sete times"); a divisão definitiva é decisão da
  equipe.
- **62 tarefas do cronograma** ainda não importadas (as ideias do
  cronograma foram incorporadas; as tarefas reais, não).
- **CalangoGPT**: provedor Gemini ligado em 2027-01-01 na chave
  pessoal gratuita de Marcelo, com cota compartilhada pela equipe.
  Conta institucional com cobrança e dono definitivo seguem decisão
  pendente; sem provedor configurado, o modo local identificado é
  o oficial declarado.
- **Permissões**: 69 hoje (7 cargos); proposta enxuta (~30) documentada, aguardando
  aprovação item a item.
- **Limpeza de dados de teste restantes** da homologação e **piloto com
  grupo pequeno** em dado real antes da abertura geral.
- Preferências de dashboard/sidebar/mascote/densidade são locais ao
  navegador (localStorage por usuário), não sincronizam entre aparelhos.

## Validação

Validado ao vivo é só o que a homologação em produção exercitou
(24/12/2026 — ver [homologacao.md](homologacao.md)). Entregas posteriores
do spec de 48 seções estão implementadas e cobertas por testes de lógica
e CI, mas aguardam homologação visual — classificação completa em
[RELATORIO-FINAL.md](RELATORIO-FINAL.md).
