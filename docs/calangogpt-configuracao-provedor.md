# CalangoGPT: configurar um provedor, passo a passo para a equipe

Estado de hoje: **modo local identificado, custo zero, nenhuma chave
existe ou foi inventada**. Este documento é o caminho pronto para
quando a equipe decidir ligar um provedor. Nenhum nome de modelo
aqui é recomendação fechada: modelo aposenta e preço muda, então a
equipe confere nome e tarifa na página oficial do provedor escolhido
no dia da configuração.

## Antes de qualquer chave: as decisões da equipe

Registre por escrito, com nome e data, antes de configurar:

1. **Dono da conta**: quem cria a conta no provedor, quem paga, quem
   recebe alerta de gasto e quem revoga a chave se alguém sair da
   equipe. Conta pessoal sem dono nomeado não liga.
2. **Orçamento mensal da equipe** em dólar, que vai para o Control
   Center. A reserva atômica bloqueia antes de estourar, desde que
   os preços estejam configurados e corretos.
3. **Limite diário por pessoa**, também no Control Center. Modo
   local nunca consome esse limite.
4. **Provedor e modelo**: faixa pequena costuma bastar para responder
   sobre registro interno com ferramenta determinística. Se a equipe
   quer busca semântica, o provedor precisa oferecer embeddings ou a
   busca segue textual, declarada. Leia os termos de retenção e uso
   de dados do plano contratado: dado interno sai da infraestrutura
   da equipe para o provedor, e faixa gratuita pode ter regra própria
   de uso de dados. Não use faixa gratuita com dado interno sem ler
   esses termos.
5. **Fallback**: opcional. Só provedor autorizado explicitamente,
   cada um com modelo e preço próprios. Sem preço próprio, o
   fallback é declarado no Control Center e nunca é usado.
6. **Pesquisa externa**: desligada por padrão. Ligar pede provedor
   de busca, chave, preço por busca, liberação no Control Center e
   permissão de quem pergunta. Sem preço, fica desligada declarada.

## O que sai do Calangoverso quando o provedor liga

A interface declara isto antes do envio, e vale repetir aqui:

- A **pergunta digitada** e o **anexo colado** vão como a pessoa
  escreveu para o provedor. A cerca protege coleção sensível, não o
  que a própria pessoa digita: não cole dado sensível na pergunta.
- Registros internos necessários vão filtrados pela permissão de
  quem pergunta, no máximo o acesso dela. Financeiro restrito segue
  restrito, e sensível de membro, NAAB, pilotos, candidatos e
  contato de patrocinador nunca entram em contexto, ferramenta,
  memória, embedding, log ou provedor.
- A pergunta fica no histórico da pessoa e pode ser excluída.
- Embeddings da pergunta e dos trechos da base também vão ao
  provedor de embeddings quando a busca semântica está ligada.

## Configuração no servidor, sem segredo no repositório

Chave vive só em variável de ambiente do servidor, na Vercel, nunca
no código, nunca no banco, nunca com prefixo público. Nomes em
`.env.example`. Ordem sugerida:

1. Rode as migrations pendentes na ordem, no SQL Editor do Supabase,
   antes de subir o código que depende delas. Para esta onda:
   `0065`, `0066` e `0067`, nesta ordem.
2. Confirme `SUPABASE_SERVICE_ROLE_KEY` no servidor. Sem ela, o
   provedor bloqueia declarado e o modo local segue.
3. No Control Center, defina orçamento mensal e limite diário
   decididos pela equipe. Pesquisa externa continua desligada nesta
   etapa.
4. Na Vercel, defina provedor, modelo, chave do provedor escolhido
   e os preços conferidos: entrada e saída do modelo, por milhão de
   tokens. Sem preço, o provedor bloqueia na reserva.
5. Se houver embeddings, defina modelo de embeddings e o preço
   próprio dele. Sem preço, a busca semântica fica desligada
   declarada e a textual segue.
6. Se houver fallback, defina a lista autorizada, o modelo de cada
   um e os preços próprios de cada um. A reserva do chat é pelo pior
   caso entre principal e fallbacks elegíveis.
7. Faça o deploy e abra o Control Center: o selo deve mostrar o
   provedor, preço configurado, fallback elegível e embeddings
   prontos ou desligados, tudo declarado.
8. Use **Testar conexão real** no Control Center. Ele faz uma
   chamada mínima de verdade, dentro do orçamento, e declara preço,
   embeddings e fallback. Erro detalhado fica no log do servidor,
   nunca na tela.
9. Na aba Base indexada, clique **Reindexar** e depois **Indexar
   vetores** em lotes de até 40 trechos, até o restante declarado
   zerar. Trecho de fonte que você não pode ver não é embeddado.
10. Pergunte algo com resposta conhecida e confira citação, link e
    seção. Despublique uma fonte de teste e confira que o trecho
    some da resposta no mesmo ato. Republicar pede reindexar de novo.

## Preços a conferir, e quando reconferir

Confira na página oficial, no dia da configuração e a cada troca de
modelo ou plano:

- Entrada e saída do modelo de chat, por milhão de tokens. Atenção
  a faixa por tamanho de prompt e a preço por horário: se o preço
  varia, configure o maior valor do período, senão a reserva fura.
- Embeddings, por milhão de tokens de entrada.
- Fallback, entrada e saída de cada um, na tarifa dele.
- Pesquisa externa, preço por busca.

Custo exibido é estimativa rotulada com esses preços, nunca fatura.
Custo desconhecido aparece como desconhecido e, com orçamento
configurado, bloqueia uso novo até a configuração ser corrigida.
Confira a primeira fatura contra o Control Center e ajuste preço ou
limite se divergir.

## Retenção agendada

O prazo é o campo de retenção do Control Center, definido pela
equipe. A migration `0066` tenta agendar a rotina diária no próprio
banco com pg_cron, sem segredo novo. O Control Center declara se
está agendada, a última execução e quantos registros saíram.

Se o estado declarar passo manual pendente, a equipe habilita a
extensão pg_cron no painel do Supabase, em Database e Extensions, e
roda no SQL Editor:

```sql
select cron.schedule(
  'cali-retencao', '0 7 * * *',
  'select public.cali_apply_retention()');
```

Horário do pg_cron é UTC: 07:00 UTC é madrugada em Salvador. A
rotina apaga conversa, rascunho, prévia terminal, reserva fechada e
auditoria vencidos pelo prazo. Memória aprovada, extração conferida
e trecho indexado nunca entram na retenção.

## Desligar ou trocar

Remover provedor, modelo ou chave das variáveis do servidor volta o
assistente ao modo local identificado no próximo deploy, sem apagar
conversa, memória ou base. Trocar de modelo pede conferir preço novo
antes do deploy e, se o modelo de embeddings mudar, indexar os
vetores de novo: vetor de outro modelo não entra no ranking.
Revogar a chave no provedor é o passo que encerra o acesso dele;
apagar a variável sozinha não revoga nada no provedor.

## O que continua pendente depois de ligar

Ligar não é homologar. A validação ao vivo por cargo, com Capitania,
Vice, Gerente, Líder, Membro, Trainee e Orientador, continua sendo a
onda G6: negação, agregado financeiro, escrita confirmada, memória
com duas contas, orçamento sob uso real, streaming, fallback,
interrupção, mobile, teclado e leitor de tela, com a chave real da
equipe e custo conferido contra a fatura.
