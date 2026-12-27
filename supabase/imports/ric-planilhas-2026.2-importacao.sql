-- Calangoverso: importação das planilhas do RIC 2026.2 (pacote conferido
-- linha a linha em 2026-12-27; relatório em
-- ~/workspace/calango-hub-brief/IMPORTACAO-RIC-PLANILHAS.md).
--
-- Fontes: RIC___2026.2.xlsx (abas RIC, Implementadas, Rejeitadas,
-- Ideias submetidas, Requisição de Desenvolvimento) e
-- Agenda_Reuni_o_geral.xlsx (atas 171026 e 071126), já deduplicadas:
-- 51 ideias numeradas (nº 1 a 51, sem buraco) + 2 submissões sem
-- número oficial = 53 ideias, com 85 eventos históricos.
--
-- Como rodar: Supabase > SQL Editor, colar este arquivo inteiro e
-- executar uma vez. Pré-requisito: migrations até 0059 aplicadas
-- (0058 traz import_key, change_type, implementation_date e
-- idea_events). Não precisa de migration nova; SCHEMA_MIGRATION
-- continua 0059.
--
-- Idempotente e seguro para rodar de novo:
--   * ideia numerada casa pelo Nº oficial; sem número casa pela
--     import_key estável (mesmo formato da importação pela tela);
--   * em linha que já existe, só preenche campo vazio: título,
--     descrição, autor, adotante, categoria, custo, datas e status
--     já gravados no site nunca são sobrescritos nem apagados;
--   * status histórico só é aplicado na primeira importação, se a
--     ideia ainda estiver "em espera" no site;
--   * se o Nº oficial já existir no site com OUTRO título (ideia
--     nativa ou de teste ocupando o número), a linha é pulada e
--     aparece como CONFLITO no resultado final, sem tocar nela;
--   * eventos históricos entram uma vez só (dedupe por ideia, tipo
--     e texto) e nada é apagado;
--   * autor/adotante ganham vínculo com o perfil só em casamento
--     exato e único de nome com membro ativo; sem casamento, fica o
--     nome histórico em texto;
--   * tudo numa transação: erro no meio não grava nada.
-- A flag app.ric_import (0058) dispensa as guardas de transição e
-- adoção e silencia notificações durante a carga histórica.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'ideas'
                   and column_name = 'import_key')
     or to_regclass('public.idea_events') is null then
    raise exception 'Pré-requisito ausente: rode antes as migrations até 0059 (0058 do RIC).';
  end if;
end $$;

select set_config('app.ric_import', 'on', true);

-- Normalização para casamento de título/nome (sem acento/caixa).
create or replace function pg_temp.ric_norm(p_text text)
returns text language sql immutable as $fn$
  select btrim(regexp_replace(
    translate(lower(coalesce(p_text, '')),
      'áàâãäéèêëíìîïóòôõöúùûüçñ',
      'aaaaaeeeeiiiiooooouuuucn'),
    '[^a-z0-9]+', ' ', 'g'))
$fn$;

create temp table ric_import_ideas (
  ric_number integer, import_key text, title text, description text,
  created_at timestamptz, author_name text, author_role text,
  status text, adopter_name text, adopter_role text,
  adopted_at timestamptz, change_type text, estimated_cost numeric,
  implementation_date date, subsystem_slug text, source_detail text
) on commit drop;

insert into ric_import_ideas values
  (1, null, 'Implementar (RIC)', 'Criar o Repositório de ideias calangotec (RIC) para avaliação de ideias da equipe, onde se tenha um padrão de apresentação capaz de melhorar rendimento da equipe e controlar processos, deixando a liderança ciente e no controle das atividades e por consequencia orientando melhor os integrantes da equipe.', '2026-09-01T12:00:00-03:00', 'Danilo Macedo', 'gerente', 'implementada', null, null, null, null, null, '2026-10-17', null, 'Importada das planilhas do RIC 2026.2 (fontes: Implementadas; Agenda_Reuni_o_geral aba 171026). Número oficial preservado. Aba Implementadas lista Danilo Macedo como desenvolvedor; registrado como autor histórico, sem data de adoção na planilha (adotante ficou vazio).'),
  (2, null, 'Implementar Rank Trainee (RT)', 'Criar um sistema de ranqueamento interno para os trainees da equipe, com foco em avaliar desempenho, engajamento e evolução ao longo do período de formação. O objetivo é reconhecer os melhores desempenhos, incentivar a dedicação e facilitar a escolha de futuros membros efetivos.', '2026-09-01T12:00:00-03:00', 'Danilo Macedo', 'gerente', 'velha', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (3, null, 'melhorar cavaletes do carro', 'aprimorar os cavaletes que suportam o carro, melhorando assim a precisão e segurança durante a montagem, desmontagem e manufatura', '2026-09-01T12:00:00-03:00', 'Danilo Macedo', 'gerente', 'velha', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (4, null, 'mangas de eixo em aluminio', 'mudar material das mangas de eixo dianteiras para aluminio para alivio de peso', '2026-09-01T12:00:00-03:00', 'Danilo Macedo', 'gerente', 'velha', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (5, null, 'criar departamento de compras', 'criar um departamento de compras com a finalidade de gerir e assegurar que as compras feitas pela equipe atendam o orçamento, apenas compras autorizadas pelo capitão chegam a equipe de compras.', '2026-09-01T12:00:00-03:00', 'Danilo Macedo', 'gerente', 'velha', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (6, null, 'vender CL01', 'reformar cl01 para vender e gerar caixa', '2026-09-01T12:00:00-03:00', 'Marcelo Queiroz', 'gerente', 'velha', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (7, null, 'reunião geral semanal', 'revezando entre presencial/online, marcando faltas', '2026-09-01T12:00:00-03:00', 'Marcelo Queiroz', 'gerente', 'velha', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (8, null, 'Novo estatuto', 'desenvolver um regulamento geral da equipe para melhorar a organização', '2026-09-01T12:00:00-03:00', 'Marcelo Queiroz', 'gerente', 'velha', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (9, null, '1:1 líder-membro', 'É importante a existência obrigatória de reuniões pessoais (1:1) entre cada membro de um subsistema e seu líder, para que possam ter feedback e acompanhar a evolução e contribuição do membro para com a equipe', '2026-09-28T12:00:00-03:00', 'Lana Vieira', 'membro', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (10, null, 'Implementação do sistema de telemetria', 'Utilizar a PCB atual para usarmos comunicação lora para comunicação com o box.', '2026-09-28T12:00:00-03:00', 'Leonardo Gomes', 'lider', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (11, null, 'Teste de bancada de freio', 'Teste de bancada do sistema de freio para testes e validações.', '2026-09-28T12:00:00-03:00', 'Cláudio Evaristo', 'gerente', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (12, null, 'adiquirir pdm do solid', 'para manter o cad unico e atualizado', '2026-09-28T12:00:00-03:00', 'augusto lima', null, 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado. Cargo do autor na planilha: "outro" (sem equivalente no RIC; author_role ficou vazio).'),
  (13, null, 'Historico de mudanças de design', 'criar uma planilha pós RIC implementado para justificar e documentar qualquer mudança.', '2026-09-28T12:00:00-03:00', 'Fernando Pessoa', null, 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado. Cargo do autor na planilha: "outro" (sem equivalente no RIC; author_role ficou vazio).'),
  (14, null, 'Virotes por subsistema', 'Alguns virotes voltados para os subsistema com ordem de urgência.', '2026-09-29T12:00:00-03:00', 'Leonardo Gomes', 'lider', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (15, null, 'Tour de integração', 'Mostrar pelo menos o necessário de cada subsistema para todos. Além disso cada ferramenta utilizada nos subsistemas.', '2026-09-29T12:00:00-03:00', 'Leonardo Gomes', 'lider', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (16, null, 'checklist dos avaliadores', 'criar um checklist para os avaliadores das apresentaçoes RIC, para padronizar o que se é pedido Ex:datas de mapeamento, datas importantes e requisitos minimos que as apresentaçoes precisam ter.', '2026-09-29T12:00:00-03:00', 'Danilo Macedo', 'gerente', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (17, null, 'Reduzir o tamanho do baja', 'A ideia é reduzir o tamanho do carro, reduzir o máximo possível as dimensões de entre eixos e a quantidade de material entre a estrutura, levando em consideração as dimensões mínimas exigidas pela sae, e a resistência a impacto da estrutura, mas hoje o projeto se encontra muito grande e pesado, o que diminui a eficiência dos freios, diminui a relação força peso do caso além de forçar mais o impacto em quedas, a suspensão, a rolagem de carroceria para as dinâmicas de curvas também, assim como a diminuição do entre eixos vai aumentar a eficiencia em provas que necessitam de uma altura ao solo maior onde o carro pode encostar o meio do carro durante. além disso estudar a possibilidade de mudar matérias da estrutura? Ou pelo menos de alguma parte dela, para melhorar o centro de massa', '2026-09-29T12:00:00-03:00', 'Pedro Sena', 'membro', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (18, null, 'Alteração do material da estrutura', 'A Alteração do material escolhido para a estrutura do carro ou parte da estrutura do carro, sendo por exemplo a mudança da região traseira onde comporta o sistema de powertrain e onde tem a maior concentração de peso do carro. do carro ir sendo a sugestão nessa região utilizar alumínio e estudar possibilidade de soldar o alumínio com a utilizaram de gradagem ou a inserção de placas de fixação, essa seria a ideia mais viável, focada na distribuição e peso além de custo benefício para o projeto pois não utilizaria tanto do alumínio. Já no segundo plano de estudo seria a utilização de alumínio pelo carro, essa ideia sim demanda de maior custo operacional, mas é possível utilizar de mais demandas externas para arrecadação de dinheiro e tentar utilizar mais fundos do SENAI para conseguir alcançar o objetivo. No caso do carro com a estrutura em alumínio necessita de uma solda de gás inerte, coisa que antes não tínhamos na oficina, hoje já temos a solda do tipo mig o que facilitaria e viabilizaria o projeto, em cada de uma peça de extrema importância adicional ou de geometria completa é possível utilizar tig também que seria ainda mais precisa, porém deve ser avaliar a dificuldade do processo e custo', '2026-09-29T12:00:00-03:00', 'Pedro Sena', 'membro', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (19, null, 'Momento "integração" na reunião geral', 'Deve haver um momento em cada reunião geral focado em cada subsistema passar o que estão fazendo naquele período e quais os próximos passos, se possível com a demanda individual de cada, a ideia visa todos estarem a par do que está acontecendo no carro e na equipe e se possível ajudar ou agregar com ideias antes mesmo da atuação, seja por tempo disponível ou pela possibilidade de haver um know how naquele próximo passo', '2026-09-29T12:00:00-03:00', 'Pedro Sena', 'membro', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (20, null, 'Reunião geral virtual', 'A ideia é ter rigorosamente uma reunião geral por mês, mas não necessariamente ser presencialmente, exigindo câmera ligada, ou fala de todos, caso não falta, é preciso comprometimento sério para isso mas viabilizar a reunião pode sim aumentar a adesão, não tornando algo utópico todos participarem ou sempre haver a reunião, essa ideia não anula as reuniões presenciais, podendo ser assíncronas ou alinhadas com os gerentes, que devem TODOS estarem presentes.', '2026-09-29T12:00:00-03:00', 'Pedro Sena', 'membro', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (21, null, 'Novo Sub de analise dinamica', 'Seria interessante adicionar ou pensar em um subsistema assim como estrutura e cálculo estrutural, onde seria voltado a suspensão, um subsistema voltado a dinâmica, esforço, cálculo em programas e testes para estudo principalmente voltado a direção', '2026-09-29T12:00:00-03:00', 'Milena Reis', 'membro', 'rejeitada', 'Milena Reis', 'gerente', '2026-10-06T16:36:30.271-03:00', null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: Rejeitadas; Requisição de Desenvolvimento; Agenda_Reuni_o_geral aba 171026). Número oficial preservado. Aba Rejeitadas lista Milena Reis como desenvolvedor (cargo Membro); data 2026-10-17 tratada como data da decisão, não de implementação.'),
  (22, null, 'Dispositivo de passagem de conhecimento', 'Ter um Drive da equipe onde tenhamos todos acesso e seja disponibilizado por algum integrante da equipe como obrigação a realização de documentos semanais por exemplo sobre o trabalho realizado, como usar epi, para que serve, como usar esmerilhadeira, qual a diferença entre os discos, como usar uma furadeira de bancada, e essas “aulas” não anulam a necessidade do treinee estar acompanhado de um membro efetivado para utilizar esses maquinários, mas auxilia no aprendido e engaja cada treine principalmente no começo. Além disso é notado que com o passar dos anos da equipe pessoas mais velhas de maior experiência tem saído da equipe, com isso falta a bagagem por eles deixada, poderia ter um Drive onde tem conhecimentos gerais de cada componente, com descrição , defeitos testados, melhorias esperadas, link ou documento de cada projeto, e qual ou quais sites ou referências foram utilizadas na construção daquilo', '2026-09-29T12:00:00-03:00', 'Pedro Sena', 'membro', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (23, null, 'Otimização de manufatura da equipe', 'Seguir a risca a maior prioridade em realizar manufaturas e adiantar projetos para nas férias a equipe estar em conjunto trabalhando e finalizar o projeto, o restante ficar para testes, melhorias e demais peças reservas faltantes caso haja', '2026-09-29T12:00:00-03:00', 'Pedro Sena', 'membro', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (24, null, 'chanfradora de tubos', 'Comprar o eixo e os mancais já prontos e desenvolver o restante para chanfrar tubos agilizar a manufatura. ou fazer do zero com sucata links de referencia na pasta', '2026-10-17T12:00:00-03:00', 'Danilo Macedo', 'gerente', 'execucao', 'Suspensão', 'lider', '2026-10-05T14:22:35.798-03:00', null, null, null, 'suspensao-direcao', 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Requisição de Desenvolvimento; Agenda_Reuni_o_geral aba 171026; Agenda_Reuni_o_geral aba 071126). Número oficial preservado. Desenvolvedor é o subsistema Suspensão (não uma pessoa): adopter_name histórico "Suspensão" e subsystem_id ligado a suspensao-direcao.'),
  (25, null, 'Novo sistema de nivel de combustível para tanque da metal horse', 'Sensoriamento do nível de combustível em áreas metálicas, precisamos trocar o tanque de plástico pelo de metal e não temos nenhum sistema para controle do nível de combustível.', '2026-10-03T12:00:00-03:00', 'Juliana Lisboa', 'gerente', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (26, null, 'Protótipo de teste utilizando a estrutura antiga', 'Gostaria de fazer um projeto utilizando os componentes antigos de protótipos anteriores como etapa de capacitação dos trainees, temos o motor da briggs, componentes de suspensão e powertrain que não utilizamos atualmente e seria um ótimo método de aprendizado e para comparar os projetos em validações de sistemas.', '2026-10-03T12:00:00-03:00', 'Juliana Lisboa', 'gerente', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (27, null, 'criar um macaco rapido de alavanca', 'um macado feito com tubos e perfis que usa alavanca para levantar o carro com rapidez CAD prototipo na pasta materiais RIC', '2026-10-17T12:00:00-03:00', 'Danilo Macedo', 'gerente', 'desenvolvimento', 'Matheus Chagas', 'trainee', '2026-10-08T19:13:11.376-03:00', null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Requisição de Desenvolvimento; Agenda_Reuni_o_geral aba 171026; Agenda_Reuni_o_geral aba 071126). Número oficial preservado.'),
  (28, null, 'Rampa móvel e regulável', 'Rampa móvel e regulável para testar a suspensão de forma mais rigorosa. Usar rampa de moto e macaco automotivo convencional para regular a altura da rampa.', '2026-10-05T12:00:00-03:00', 'Cláudio Evaristo', 'gerente', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (29, null, 'Custo para ideias do RIC', 'Uma opção de colocar custo da ideia no ric junto com os links do que seria necessário para fazer, visando sempre o menor custo.', '2026-10-05T12:00:00-03:00', 'Cláudio Evaristo', 'gerente', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (30, null, 'aumentar a altura do carro', 'Aumentar a altura do carro para tanspor obstaculos mais facilmente.', '2026-10-05T12:00:00-03:00', 'Matheus Chagas', 'trainee', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (31, null, 'Atualizar as ferramentas de freios', 'O subsistema de freios está desfalcado em relação as suas ferramentas, algumas poucas ferramentas podem trazer agilidade à manufatura e amnutenção do mesmo, as ferramentas indicadas são: alicate de torção para agilizar as cupilhas, parafusadeira para furar os parafusos, valvula de sangria para sangrar os freios com mais agilidade. Links de compra e imagens na pasta materiais RIC.', '2026-10-07T12:00:00-03:00', 'Danilo Macedo', 'gerente', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (32, null, 'FRE.IA', 'Agente de IA especializado em cálculo de dimensionamento e análise do sistema de freio.', '2026-10-07T12:00:00-03:00', 'Cláudio Evaristo', 'gerente', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (33, null, 'Materiais para marcação', 'Precisamos de patrocínio/investimento para termos materiais de marcação dentro da oficina, como canetas permanentes e giz. A falta desses itens acaba atrasando nosso lado quando mais precisamos. Patrocínio ideia: Faber Castell, Sharpie, pilot.', '2026-10-08T12:00:00-03:00', 'Matheus Chagas', 'trainee', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (34, null, 'Dispositivo didático para suspensão', 'Criar um dispositivo capaz de ensinar o que cada ponto, parâmetro e comportamento de suspensão influencia na dinâmica do veículo. Impressão 3d pode ajudar. referencia no materiais RIC', '2026-10-09T12:00:00-03:00', 'Danilo Macedo', 'gerente', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (35, null, 'Volante saque rapido', 'Adaptar sistema saque rapido a direção do baja que permitirá um volante de maior raio, além de ajudar na remoção do piloto em caso de acidentes. Link de um saque rapido barato com sextavado em aço permitindo a solda na coluna de direção na pasta materiais RIC', '2026-10-09T12:00:00-03:00', 'Danilo Macedo', 'gerente', 'em_espera', null, null, null, null, null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.'),
  (36, null, 'Layout organizacional da prateleira', 'Padronização por etiquetagem/coloração das caixas e/ou materiais por subsistemas, a fim de evitar erros organizacionais. É de extrema valia que o layout seja utilizado também em dias de teste fora do Cimatec e competições.', '2026-10-17T14:35:05.746-03:00', 'Antônio Lordêlo', 'membro', 'em_espera', null, null, null, 'ferramenta_dispositivo', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado. Cargo do autor diverge: aba RIC "membro", submissão "trainee"; mantido o da aba RIC.'),
  (37, null, 'Torcida organizada', 'Criar um projeto de torcida organizada para as competições, com cantos e letras que a equipe inteira saiba', '2026-10-17T14:35:55.350-03:00', 'Maria Luiza Rapold', 'membro', 'em_espera', null, null, null, 'processo', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado.'),
  (38, null, 'AE - Auxílio emergencial', 'Acréscimo de 5 reais na mensalidade no período pré competição para compra de água e lanche para os inscritos', '2026-10-17T15:40:54.771-03:00', 'Eduardo Sena', 'membro', 'em_espera', null, null, null, 'politica_estatuto', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado. Cargo do autor diverge: aba RIC "membro", submissão "lider"; mantido o da aba RIC.'),
  (39, null, 'Dobradora para olhais', 'Dobradora de chapa grossa e barra chata para manufatura de olhais', '2026-10-17T19:10:59.762-03:00', 'Juliana Lisboa', 'gerente', 'em_espera', null, null, null, 'ferramenta_dispositivo', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado.'),
  (40, null, 'Composto polimérico p/ capa CVT', 'Estudo e manufatura de termoplástico de alta peformance (PEEK) para novo modelo de capa', '2026-10-17T22:01:55.173-03:00', 'Cauê Metzker', 'membro', 'desenvolvimento', 'Cauê Metzker', 'membro', '2026-10-18T07:05:17.465-03:00', 'design_projeto', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas; Requisição de Desenvolvimento). Número oficial preservado.'),
  (41, null, 'lavadora de alta pressão', 'Comprar um lava a jato manual, com um objetivo de otimizar o tempo e melhorar na qualidade da limpeza do carro, principalmente quando tratamos de excesso de barro em locais de difícil alcance da bucha, o que dificulta ainda mais a remoção total do barro, podendo enferrujar e deteriorar mais rapidamente tanto a estrutura do carro quanto de algumas peças essenciais.', '2026-10-22T10:59:23.982-03:00', 'Felipe Willi Brunner Souza', 'trainee', 'em_espera', null, null, null, 'ferramenta_dispositivo', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado. Nome do autor completado pela submissão (Felipe Willi -> Felipe Willi Brunner Souza).'),
  (42, null, 'Organizar o RIC por categorias', 'Separar as ideias do RIC em categorias macro, como as que já usamos nos slides (Custo, Performance, Marketing, Qualidade, Manufatura e Organizacional) ou em outro padrão semelhante. Hoje a lista mistura tudo, por exemplo, a ideia de "torcida organizada" fica junta com "chanfradora de tubos", sendo propostas de competências e áreas completamente distintas. Dividir por categorias trará uma visualização muito melhor e facilitará a busca e a triagem das ideias por cada responsável.', '2026-10-22T14:01:12.839-03:00', 'Bruno Fonseca', 'gerente', 'em_espera', null, null, null, 'ferramenta_dispositivo', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado. Data diverge: aba RIC 2026-10-23, submissão 2026-10-22; usado o carimbo da submissão.'),
  (43, null, 'Manual de introdução para novos membros', 'Criar um documento de introdução para novos membros com uma visão geral de como a equipe funciona e do papel de cada subsistema, reunindo o que é essencial saber sobre a rotina do projeto além do regulamento. Esse material ajudará a reduzir a dependência que os novatos têm em relação aos veteranos, permitindo que compreendam o carro como um todo em vez de ficarem isolados em sua área ou só conhecerem os outros subsistemas na hora do aperto durante os testes e a competição.', '2026-10-22T14:09:50.548-03:00', 'Bruno Fonseca', 'gerente', 'desenvolvimento', 'Miguel Cervino da Rocha', 'membro', '2026-10-23T10:27:35.983-03:00', 'ferramenta_dispositivo', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas; Requisição de Desenvolvimento). Número oficial preservado. Data diverge: aba RIC 2026-10-23, submissão 2026-10-22; usado o carimbo da submissão. Nome do desenvolvedor completado pela requisição (Miguel Cervino -> Miguel Cervino da Rocha).'),
  (44, null, 'Cronograma geral do projeto', 'Criar um cronograma do projeto com todas as fases marcos principais (projeto, compras, manufatura, montagem e testes) até a competição. Isso garante que todos acompanhem o andamento das etapas e saibam exatamente quando cada entrega deve ser finalizada, evitando atrasos em cima da hora', '2026-10-22T14:10:25.148-03:00', 'Bruno Fonseca', 'gerente', 'em_espera', null, null, null, 'ferramenta_dispositivo', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado. Data diverge: aba RIC 2026-10-23, submissão 2026-10-22; usado o carimbo da submissão.'),
  (45, null, 'Serviço de Adoção de Demandas (SAD)', 'Sistema, semelhante ao RIC, onde membros da Calango poderão adicionar uma demanda que precisa ser feita posteriormente, e que poderá ser adotada por outro membro.', '2026-10-30T08:07:32.055-03:00', 'João Tinoco', 'trainee', 'em_espera', null, null, null, 'processo', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado.'),
  (46, null, 'Organização de caixas por número', 'Organizar as caixas de cada subsistema através do uso de numeração: por exemplo, Powertrain teria caixas com o número 1, Estrutura teria caixas com o número 2 etc. Facilitaria para identificação rápida das caixas de cada subsistema.', '2026-10-30T08:46:20.103-03:00', 'Pietro Diaz', 'membro', 'desenvolvimento', 'Isis Raquel da Silva Gomes', 'membro', '2026-11-03T22:01:21.519-03:00', 'processo', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas; Requisição de Desenvolvimento). Número oficial preservado. Nome do desenvolvedor completado pela requisição (Isis Raquel -> Isis Raquel da Silva Gomes).'),
  (47, null, 'Amolador de brocas', 'Desenvolvimento de um suporte gabarito para que consigamos amolar as brocas de forma fácil e usando a esmerilhadeira', '2026-11-01T10:40:00.903-03:00', 'Danillo Klein Ferraz Franco', 'membro', 'desenvolvimento', 'Danillo Klein Ferraz Franco', 'membro', '2026-11-03T22:22:11.546-03:00', 'ferramenta_dispositivo', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas; Requisição de Desenvolvimento). Número oficial preservado. Nome do autor completado pela submissão (Danillo Klein -> Danillo Klein Ferraz Franco). Nome do desenvolvedor completado pela requisição (Danillo Klein -> Danillo Klein Ferraz Franco).'),
  (48, null, 'Olhal para o novo tanque de combustível', 'Novo olhal de fixação para o tanque que será adotado pela equipe', '2026-11-06T19:05:41.104-03:00', 'João Tinoco', 'trainee', 'em_espera', null, null, null, 'design_projeto', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado.'),
  (49, null, 'Melhoria no pedal do acelerador', 'Proposta de melhoria no pedal do acelerador, algo que gerou recheck no regional, além de impactar negativamente o desempenho do carro, reduzindo a vmax potencial do conjunto de powertrain.', '2026-11-06T20:09:50.422-03:00', 'Pietro Diaz', 'membro', 'desenvolvimento', 'Pietro Diaz', 'lider', '2026-12-17T11:18:19.593-03:00', 'design_projeto', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas; Requisição de Desenvolvimento). Número oficial preservado. Adoção NÃO estava refletida na aba RIC (estava "em espera", sem desenvolvedor): requisição prevalece, status vira desenvolvimento.'),
  (50, null, 'dispositivo de expulsão de mebro inativo', 'definifir criterios objetivos para quando o membro acumular faltas e/ou advertencias o seu desligamento será automatico, esta mudança deverá constar no estatuto e ser avisada antes da entrada do mesmo na equipe.', '2026-11-09T18:05:33.058-03:00', 'Marcelo Freitas', 'membro', 'em_espera', null, null, null, 'politica_estatuto', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado.'),
  (51, null, 'Direção elétrica', 'A ideia é adicionar uma assistência elétrica à direção do veículo para reduzir o esforço do piloto ao esterçar.', '2026-12-07T16:41:06.002-03:00', 'Julio Ribeiro Paz', 'membro', 'em_espera', null, null, null, 'design_projeto', null, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado. Nome do autor completado pela submissão (Julio Ribeiro -> Julio Ribeiro Paz). Data diverge: aba RIC 2026-12-09, submissão 2026-12-07; usado o carimbo da submissão.'),
  (null, 'ric-sem-numero:localizador de ferramentas no torneio|camila silva calazans|2026-12-26|colocar tags bluetooth que apitam nos itens mais importantes do box e etiquetas qr achou devolva nas ferramentas comuns na correria do torneio qualquer membro encontra o item pelo som ou ve no celular onde ele foi visto por ultimo complementa as ideias n 36 e n 46 que organizam o lugar de guardar piloto com 5 itens custo estimado de r 400', 'Localizador de ferramentas no torneio', 'Colocar tags Bluetooth que apitam nos itens mais importantes do box e etiquetas QR "Achou? Devolva" nas ferramentas comuns. Na correria do torneio, qualquer membro encontra o item pelo som ou vê no celular onde ele foi visto por último. Complementa as ideias nº 36 e nº 46, que organizam o lugar de guardar. Piloto com 5 itens, custo estimado de R$ 400.', '2026-12-26T14:54:53.490-03:00', 'Camila Silva Calazans', 'membro', 'em_espera', null, null, null, 'ferramenta_dispositivo', 400.0, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: Ideias submetidas). Sem número oficial: número atribuído pelo site na importação. Sem número oficial na planilha: recebe o próximo número livre do site e guarda import_key estável para reimportação não duplicar. Custo estimado extraído da descrição: R$ 400.00.'),
  (null, 'ric-sem-numero:baja nas escolas oficina itinerante|camila silva calazans|2026-12-26|levar a escolas publicas e instituicoes sociais uma oficina de 90 minutos com 3 estacoes praticas suspensao freio e eletrica usando pecas que a equipe ja tem e sem precisar levar o carro divulga a equipe aproxima futuros integrantes e desenvolve os membros piloto com 1 escola custo estimado de r 150', 'Baja nas Escolas: oficina itinerante', 'Levar a escolas públicas e instituições sociais uma oficina de 90 minutos com 3 estações práticas (suspensão, freio e elétrica), usando peças que a equipe já tem e sem precisar levar o carro. Divulga a equipe, aproxima futuros integrantes e desenvolve os membros. Piloto com 1 escola, custo estimado de R$ 150.', '2026-12-26T14:55:26.629-03:00', 'Camila Silva Calazans', 'membro', 'em_espera', null, null, null, 'processo', 150.0, null, null, 'Importada das planilhas do RIC 2026.2 (fontes: Ideias submetidas). Sem número oficial: número atribuído pelo site na importação. Sem número oficial na planilha: recebe o próximo número livre do site e guarda import_key estável para reimportação não duplicar. Custo estimado extraído da descrição: R$ 150.00.');

create temp table ric_import_events (
  ric_number integer, import_key text, event_type text,
  decision text, detail text, created_at timestamptz
) on commit drop;

insert into ric_import_events values
  (36, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Antônio Lordêlo. Categoria declarada: Alteração/criação de ferramenta/dispositivo.', '2026-10-17T14:35:05.746-03:00'),
  (37, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Maria Luiza Rapold. Categoria declarada: Alteração/criação de processo.', '2026-10-17T14:35:55.350-03:00'),
  (38, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Eduardo Sena. Categoria declarada: Alteração/criação de politica/estatuto.', '2026-10-17T15:40:54.771-03:00'),
  (39, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Juliana Lisboa. Categoria declarada: Alteração/criação de ferramenta/dispositivo.', '2026-10-17T19:10:59.762-03:00'),
  (40, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Cauê Metzker. Categoria declarada: Alteração/criação de design/projeto.', '2026-10-17T22:01:55.173-03:00'),
  (41, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Felipe Willi Brunner Souza. Categoria declarada: Alteração/criação de ferramenta/dispositivo.', '2026-10-22T10:59:23.982-03:00'),
  (42, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Bruno Fonseca. Categoria declarada: Alteração/criação de ferramenta/dispositivo.', '2026-10-22T14:01:12.839-03:00'),
  (43, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Bruno Fonseca. Categoria declarada: Alteração/criação de ferramenta/dispositivo.', '2026-10-22T14:09:50.548-03:00'),
  (44, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Bruno Fonseca. Categoria declarada: Alteração/criação de ferramenta/dispositivo.', '2026-10-22T14:10:25.148-03:00'),
  (45, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por João Tinoco. Categoria declarada: Alteração/criação de processo.', '2026-10-30T08:07:32.055-03:00'),
  (46, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Pietro Diaz. Categoria declarada: Alteração/criação de processo.', '2026-10-30T08:46:20.103-03:00'),
  (47, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Danillo Klein Ferraz Franco. Categoria declarada: Alteração/criação de ferramenta/dispositivo.', '2026-11-01T10:40:00.903-03:00'),
  (48, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por João Tinoco. Categoria declarada: Alteração/criação de design/projeto.', '2026-11-06T19:05:41.104-03:00'),
  (49, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Pietro Diaz. Categoria declarada: Alteração/criação de design/projeto.', '2026-11-06T20:09:50.422-03:00'),
  (50, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Marcelo Freitas. Categoria declarada: Alteração/criação de politica/estatuto.', '2026-11-09T18:05:33.058-03:00'),
  (51, null, 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Julio Ribeiro Paz. Categoria declarada: Alteração/criação de design/projeto.', '2026-12-07T16:41:06.002-03:00'),
  (null, 'ric-sem-numero:localizador de ferramentas no torneio|camila silva calazans|2026-12-26|colocar tags bluetooth que apitam nos itens mais importantes do box e etiquetas qr achou devolva nas ferramentas comuns na correria do torneio qualquer membro encontra o item pelo som ou ve no celular onde ele foi visto por ultimo complementa as ideias n 36 e n 46 que organizam o lugar de guardar piloto com 5 itens custo estimado de r 400', 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Camila Silva Calazans. Categoria declarada: Alteração/criação de ferramenta/dispositivo.', '2026-12-26T14:54:53.490-03:00'),
  (null, 'ric-sem-numero:baja nas escolas oficina itinerante|camila silva calazans|2026-12-26|levar a escolas publicas e instituicoes sociais uma oficina de 90 minutos com 3 estacoes praticas suspensao freio e eletrica usando pecas que a equipe ja tem e sem precisar levar o carro divulga a equipe aproxima futuros integrantes e desenvolve os membros piloto com 1 escola custo estimado de r 150', 'submetida', null, 'Submetida pelo formulário (aba Ideias submetidas) por Camila Silva Calazans. Categoria declarada: Alteração/criação de processo.', '2026-12-26T14:55:26.629-03:00'),
  (24, null, 'adotada', null, 'Requisição de Desenvolvimento: Suspensão (Lider) requisitou desenvolver a ideia nº 24.', '2026-10-05T14:22:35.798-03:00'),
  (21, null, 'adotada', null, 'Requisição de Desenvolvimento: Milena Reis (Gerente) requisitou desenvolver a ideia nº 21.', '2026-10-06T16:36:30.271-03:00'),
  (27, null, 'adotada', null, 'Requisição de Desenvolvimento: Matheus Chagas (Trainee) requisitou desenvolver a ideia nº 27.', '2026-10-08T19:13:11.376-03:00'),
  (40, null, 'adotada', null, 'Requisição de Desenvolvimento: Cauê Metzker (Membro) requisitou desenvolver a ideia nº 40.', '2026-10-18T07:05:17.465-03:00'),
  (43, null, 'adotada', null, 'Requisição de Desenvolvimento: Miguel Cervino da Rocha (Membro) requisitou desenvolver a ideia nº 43.', '2026-10-23T10:27:35.983-03:00'),
  (46, null, 'adotada', null, 'Requisição de Desenvolvimento: Isis Raquel da Silva Gomes (Membro) requisitou desenvolver a ideia nº 46.', '2026-11-03T22:01:21.519-03:00'),
  (47, null, 'adotada', null, 'Requisição de Desenvolvimento: Danillo Klein Ferraz Franco (Membro) requisitou desenvolver a ideia nº 47.', '2026-11-03T22:22:11.546-03:00'),
  (49, null, 'adotada', null, 'Requisição de Desenvolvimento: Pietro Diaz (Lider) requisitou desenvolver a ideia nº 49. A adoção não estava refletida na aba RIC.', '2026-12-17T11:18:19.593-03:00'),
  (1, null, 'decisao', 'aprovada', 'Ata da reunião geral de 17/10/2026 (Agenda_Reuni_o_geral.xlsx, aba 171026):
-STATUS Implementado', '2026-10-17T12:00:00-03:00'),
  (24, null, 'decisao', 'aprovada', 'Ata da reunião geral de 17/10/2026 (Agenda_Reuni_o_geral.xlsx, aba 171026):
RIC N⁰24 - Suspensão 
- Porque "Custo". Como entender o custo de um projeto.
- Marcar qualidade no template
- Adicionar ângulo máximo e mínimo na apresentação
- Estudar como aumentar a angulação 
- Como medir a angulação, estudar como adicionar isso no projeto.
- Adicionar qual seria o ganho de tempo e o aumento de custo.
- Adicionar mais de um tamanho de serra copo
-  STATUS Aprovado!! MOVE PARA EXECUÇÃO', '2026-10-17T12:00:00-03:00'),
  (21, null, 'decisao', 'rejeitada', 'Ata da reunião geral de 17/10/2026 (Agenda_Reuni_o_geral.xlsx, aba 171026):
RIC N⁰21 - Milena
- STATUS Rejeitado!!
- Análise dinâmica está dentro de cálculo estrutural.', '2026-10-17T12:00:00-03:00'),
  (27, null, 'decisao', 'ajustes', 'Ata da reunião geral de 17/10/2026 (Agenda_Reuni_o_geral.xlsx, aba 171026):
RIC N⁰27 - Matheus Chagas
- ajustar para deixar alavanca removível 
- fazer calculo de força aplicada para garantir que as medidas atuais funcionem e decidir materiais
- Recalcular investimento
- Olhar junto com estrutura a quantidade de tubos e ver se tem algum sobrando ou se precisa comprar
- Adicionar trava
- STATUS Em desenvolvimento!!', '2026-10-17T12:00:00-03:00'),
  (24, null, 'feedback', null, 'Consta na agenda da reunião geral (Agenda_Reuni_o_geral.xlsx, aba 071126) como "chanfradora", proprietário suspensão, data de postagem 2026-10-05; sem minuta registrada nessa aba.', '2026-11-07T12:00:00-03:00'),
  (27, null, 'feedback', null, 'Consta na agenda da reunião geral (Agenda_Reuni_o_geral.xlsx, aba 071126) como "macaco rapido", proprietário matheus chagas, data de postagem 2026-10-03; sem minuta registrada nessa aba.', '2026-11-07T12:00:00-03:00'),
  (1, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: Implementadas; Agenda_Reuni_o_geral aba 171026). Número oficial preservado. Aba Implementadas lista Danilo Macedo como desenvolvedor; registrado como autor histórico, sem data de adoção na planilha (adotante ficou vazio).', null),
  (2, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (3, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (4, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (5, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (6, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (7, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (8, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (9, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (10, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (11, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (12, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado. Cargo do autor na planilha: "outro" (sem equivalente no RIC; author_role ficou vazio).', null),
  (13, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado. Cargo do autor na planilha: "outro" (sem equivalente no RIC; author_role ficou vazio).', null),
  (14, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (15, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (16, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (17, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (18, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (19, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (20, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (21, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: Rejeitadas; Requisição de Desenvolvimento; Agenda_Reuni_o_geral aba 171026). Número oficial preservado. Aba Rejeitadas lista Milena Reis como desenvolvedor (cargo Membro); data 2026-10-17 tratada como data da decisão, não de implementação.', null),
  (22, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (23, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (24, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Requisição de Desenvolvimento; Agenda_Reuni_o_geral aba 171026; Agenda_Reuni_o_geral aba 071126). Número oficial preservado. Desenvolvedor é o subsistema Suspensão (não uma pessoa): adopter_name histórico "Suspensão" e subsystem_id ligado a suspensao-direcao.', null),
  (25, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (26, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (27, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Requisição de Desenvolvimento; Agenda_Reuni_o_geral aba 171026; Agenda_Reuni_o_geral aba 071126). Número oficial preservado.', null),
  (28, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (29, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (30, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (31, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (32, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (33, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (34, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (35, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC). Número oficial preservado.', null),
  (36, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado. Cargo do autor diverge: aba RIC "membro", submissão "trainee"; mantido o da aba RIC.', null),
  (37, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado.', null),
  (38, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado. Cargo do autor diverge: aba RIC "membro", submissão "lider"; mantido o da aba RIC.', null),
  (39, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado.', null),
  (40, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas; Requisição de Desenvolvimento). Número oficial preservado.', null),
  (41, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado. Nome do autor completado pela submissão (Felipe Willi -> Felipe Willi Brunner Souza).', null),
  (42, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado. Data diverge: aba RIC 2026-10-23, submissão 2026-10-22; usado o carimbo da submissão.', null),
  (43, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas; Requisição de Desenvolvimento). Número oficial preservado. Data diverge: aba RIC 2026-10-23, submissão 2026-10-22; usado o carimbo da submissão. Nome do desenvolvedor completado pela requisição (Miguel Cervino -> Miguel Cervino da Rocha).', null),
  (44, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado. Data diverge: aba RIC 2026-10-23, submissão 2026-10-22; usado o carimbo da submissão.', null),
  (45, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado.', null),
  (46, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas; Requisição de Desenvolvimento). Número oficial preservado. Nome do desenvolvedor completado pela requisição (Isis Raquel -> Isis Raquel da Silva Gomes).', null),
  (47, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas; Requisição de Desenvolvimento). Número oficial preservado. Nome do autor completado pela submissão (Danillo Klein -> Danillo Klein Ferraz Franco). Nome do desenvolvedor completado pela requisição (Danillo Klein -> Danillo Klein Ferraz Franco).', null),
  (48, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado.', null),
  (49, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas; Requisição de Desenvolvimento). Número oficial preservado. Adoção NÃO estava refletida na aba RIC (estava "em espera", sem desenvolvedor): requisição prevalece, status vira desenvolvimento.', null),
  (50, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado.', null),
  (51, null, 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: RIC; Ideias submetidas). Número oficial preservado. Nome do autor completado pela submissão (Julio Ribeiro -> Julio Ribeiro Paz). Data diverge: aba RIC 2026-12-09, submissão 2026-12-07; usado o carimbo da submissão.', null),
  (null, 'ric-sem-numero:localizador de ferramentas no torneio|camila silva calazans|2026-12-26|colocar tags bluetooth que apitam nos itens mais importantes do box e etiquetas qr achou devolva nas ferramentas comuns na correria do torneio qualquer membro encontra o item pelo som ou ve no celular onde ele foi visto por ultimo complementa as ideias n 36 e n 46 que organizam o lugar de guardar piloto com 5 itens custo estimado de r 400', 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: Ideias submetidas). Sem número oficial: número atribuído pelo site na importação. Sem número oficial na planilha: recebe o próximo número livre do site e guarda import_key estável para reimportação não duplicar. Custo estimado extraído da descrição: R$ 400.00.', null),
  (null, 'ric-sem-numero:baja nas escolas oficina itinerante|camila silva calazans|2026-12-26|levar a escolas publicas e instituicoes sociais uma oficina de 90 minutos com 3 estacoes praticas suspensao freio e eletrica usando pecas que a equipe ja tem e sem precisar levar o carro divulga a equipe aproxima futuros integrantes e desenvolve os membros piloto com 1 escola custo estimado de r 150', 'importada', null, 'Importada das planilhas do RIC 2026.2 (fontes: Ideias submetidas). Sem número oficial: número atribuído pelo site na importação. Sem número oficial na planilha: recebe o próximo número livre do site e guarda import_key estável para reimportação não duplicar. Custo estimado extraído da descrição: R$ 150.00.', null);

create temp table ric_import_result (
  item text, detalhe text
) on commit drop;

do $$
declare
  v_row record;
  v_existing public.ideas;
  v_first_import boolean;
  v_created integer := 0;
  v_updated integer := 0;
  v_conflicts integer := 0;
begin
  -- A sequência nunca entrega número já usado (oficial ou do site).
  perform setval('public.ideas_ric_number_seq',
    greatest(coalesce((select max(ric_number) from public.ideas), 0), 51) + 1,
    false);

  for v_row in
    select * from ric_import_ideas
    order by ric_number nulls last, created_at
  loop
    v_existing := null;
    if v_row.ric_number is not null then
      select * into v_existing from public.ideas
       where ric_number = v_row.ric_number;
    else
      select * into v_existing from public.ideas
       where import_key = v_row.import_key;
      if v_existing.id is null then
        -- Mesma submissão já criada à mão no site: casa por título e
        -- autor exatos normalizados, para não duplicar com novo número.
        select * into v_existing from public.ideas
         where pg_temp.ric_norm(title) = pg_temp.ric_norm(v_row.title)
           and pg_temp.ric_norm(author_name) = pg_temp.ric_norm(v_row.author_name)
         order by created_at limit 1;
      end if;
    end if;

    if v_existing.id is not null
       and pg_temp.ric_norm(v_existing.title) <> pg_temp.ric_norm(v_row.title) then
      v_conflicts := v_conflicts + 1;
      insert into ric_import_result values (
        'CONFLITO nº ' || coalesce(v_row.ric_number::text, '(sem número)'),
        'site já tem "' || v_existing.title || '"; planilha traz "'
        || v_row.title || '". Linha pulada, nada foi alterado.');
      continue;
    end if;

    if v_existing.id is null then
      insert into public.ideas (
        ric_number, import_key, title, description, created_at,
        waiting_since, author_name, author_role, status, adopter_name,
        adopter_role, adopted_at, change_type, estimated_cost,
        implementation_date, subsystem_id)
      values (
        coalesce(v_row.ric_number,
                 nextval('public.ideas_ric_number_seq')),
        v_row.import_key, v_row.title, v_row.description,
        v_row.created_at, v_row.created_at, v_row.author_name,
        v_row.author_role, v_row.status, v_row.adopter_name,
        v_row.adopter_role, v_row.adopted_at, v_row.change_type,
        v_row.estimated_cost, v_row.implementation_date,
        (select id from public.subsystems
          where slug = v_row.subsystem_slug));
      v_created := v_created + 1;
    else
      v_first_import := not exists (
        select 1 from public.idea_events
         where idea_id = v_existing.id and event_type = 'importada'
           and detail = v_row.source_detail);
      update public.ideas set
        description = coalesce(nullif(btrim(description), ''),
                               v_row.description),
        author_name = coalesce(nullif(btrim(author_name), ''),
                               v_row.author_name),
        author_role = coalesce(author_role, v_row.author_role),
        change_type = coalesce(change_type, v_row.change_type),
        estimated_cost = coalesce(estimated_cost, v_row.estimated_cost),
        implementation_date = coalesce(implementation_date,
                                       v_row.implementation_date),
        subsystem_id = coalesce(subsystem_id,
          (select id from public.subsystems
            where slug = v_row.subsystem_slug)),
        created_at = least(created_at, v_row.created_at),
        waiting_since = coalesce(waiting_since, v_row.created_at),
        import_key = coalesce(import_key, v_row.import_key),
        adopter_name = case when adopter_name is null
                            then v_row.adopter_name else adopter_name end,
        adopter_role = case when adopter_name is null
                            then v_row.adopter_role else adopter_role end,
        adopted_at = case when adopter_name is null
                          then v_row.adopted_at else adopted_at end,
        status = case
          when v_first_import and status = 'em_espera'
               and v_row.status <> 'em_espera' then v_row.status
          else status end
      where id = v_existing.id;
      v_updated := v_updated + 1;
    end if;
  end loop;

  insert into ric_import_result values
    ('criadas nesta execução', v_created::text),
    ('já existiam (só campos vazios preenchidos)', v_updated::text),
    ('conflitos pulados', v_conflicts::text);
end $$;

-- Eventos históricos (submissão, adoção, decisão/feedback das atas e
-- o registro da importação), uma vez só. Linha em conflito não recebe
-- evento: o título no site precisa ser o da planilha.
insert into public.idea_events (idea_id, actor_id, event_type, decision, detail, created_at)
select i.id, null, e.event_type, e.decision, e.detail,
       coalesce(e.created_at, now())
from ric_import_events e
join ric_import_ideas s
  on (e.ric_number is not null and s.ric_number = e.ric_number)
  or (e.import_key is not null and s.import_key = e.import_key)
join public.ideas i
  on (s.ric_number is not null and i.ric_number = s.ric_number)
  or (s.import_key is not null and i.import_key = s.import_key)
where pg_temp.ric_norm(i.title) = pg_temp.ric_norm(s.title)
  and not exists (
    select 1 from public.idea_events old
     where old.idea_id = i.id and old.event_type = e.event_type
       and old.detail = e.detail);

-- Vínculo com o perfil só em casamento exato e único de nome com
-- membro ativo, e só onde ainda não há vínculo. Nome histórico em
-- texto fica como está em todos os casos.
update public.ideas i set author_id = p.id
from public.profiles p
where i.author_id is null and i.author_name is not null
  and p.status = 'ativo'
  and (pg_temp.ric_norm(p.full_name) = pg_temp.ric_norm(i.author_name)
       or pg_temp.ric_norm(p.display_name) = pg_temp.ric_norm(i.author_name))
  and exists (select 1 from ric_import_ideas s
              where ((s.ric_number = i.ric_number)
                 or (s.import_key is not null and s.import_key = i.import_key))
                and pg_temp.ric_norm(i.title) = pg_temp.ric_norm(s.title))
  and (select count(*) from public.profiles p2
        where p2.status = 'ativo'
          and (pg_temp.ric_norm(p2.full_name) = pg_temp.ric_norm(i.author_name)
               or pg_temp.ric_norm(p2.display_name) = pg_temp.ric_norm(i.author_name))) = 1;

update public.ideas i set adopter_id = p.id
from public.profiles p
where i.adopter_id is null and i.adopter_name is not null
  and p.status = 'ativo'
  and (pg_temp.ric_norm(p.full_name) = pg_temp.ric_norm(i.adopter_name)
       or pg_temp.ric_norm(p.display_name) = pg_temp.ric_norm(i.adopter_name))
  and exists (select 1 from ric_import_ideas s
              where ((s.ric_number = i.ric_number)
                 or (s.import_key is not null and s.import_key = i.import_key))
                and pg_temp.ric_norm(i.title) = pg_temp.ric_norm(s.title))
  and (select count(*) from public.profiles p2
        where p2.status = 'ativo'
          and (pg_temp.ric_norm(p2.full_name) = pg_temp.ric_norm(i.adopter_name)
               or pg_temp.ric_norm(p2.display_name) = pg_temp.ric_norm(i.adopter_name))) = 1;

-- Sequência depois do maior número, para a próxima submissão no site.
select setval('public.ideas_ric_number_seq',
  coalesce((select max(ric_number) from public.ideas), 0) + 1, false);

insert into ric_import_result
select 'ideias da planilha presentes no site',
       count(*)::text || ' de 53'
from ric_import_ideas s
join public.ideas i
  on (s.ric_number is not null and i.ric_number = s.ric_number)
  or (s.import_key is not null and i.import_key = s.import_key)
where pg_temp.ric_norm(i.title) = pg_temp.ric_norm(s.title);

insert into ric_import_result
select 'por status (planilha)', status || ': ' || count(*)::text
from ric_import_ideas group by status;

-- Resultado para conferência no SQL Editor (conflitos aparecem aqui).
select item, detalhe from ric_import_result order by item;

commit;
