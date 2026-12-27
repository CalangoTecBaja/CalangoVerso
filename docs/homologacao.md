# Homologação — roteiro smoke

Use contas sintéticas identificáveis e apague-as ao final (junto com os
dados criados). Homologação em produção só com o banco ainda sem dado
real da equipe; com dado real, use ambiente de teste separado.

## Antes de começar

- [ ] URL oficial (`calango-verso.vercel.app`), dados do site limpos se
      houver suspeita de bundle velho de PWA.
- [ ] Migration nova (se houver) já aplicada — SQL antes do deploy.
- [ ] CI verde no commit que está no ar.

## Smoke (nesta ordem)

1. **Cadastro e aprovação**: cadastrar conta sintética → ela entra na
   fila, sem perfil e sem acesso → aprovar em Administração com cargo
   Trainee + subsistema → perfil surge e o login funciona. Confirmar
   senha divergente é recusada no cadastro.
2. **Negação por cargo**: como Trainee, Financeiro e Oficina não aparecem
   no menu **nem abrem por URL direta**; idem Pilotos sem permissão.
3. **Estoque**: retirar quantidade válida (saldo cai, histórico registra
   quem/quando) → tentar retirar mais que o saldo (recusado no servidor,
   saldo nunca negativo) → devolver → excluir item de teste (some com
   dependências, com auditoria).
4. **Tarefas**: criar tarefa B dependente de A → tentar concluir B
   (bloqueada) → concluir A → concluir B. Editar tarefa sem erro de
   histórico.
5. **RIC**: submeter/adotar ideia pelo fluxo interno; exportar a
   planilha e abrir o `.xlsx` conferindo as cinco abas no molde;
   arquivo histórico mostra só o link de Materiais RIC no Drive.
6. **Modelo CAD**: enviar GLB (otimização no navegador), conferir peças,
   cores por subsistema, vista explodida/isolada e clique em peça;
   unidade declarada exibida; link do arquivo completo (Drive) abre.
7. **CalangoGPT**: pergunta em modo local responde com ferramenta
   interna; como Trainee, pergunta sobre financeiro é recusada.
8. **Membros/LGPD**: diretório visível; saúde/emergência invisíveis para
   Administrador sem Capitania/Orientador; solicitação do titular cria,
   decide e registra.
9. **Mobile**: abrir no celular → achar peça → retirar → confirmar em
   poucos segundos; navegação e abas sem overflow.
10. **Limpeza**: apagar contas sintéticas e dados de teste criados;
    conferir que nada `[DEMO]`/teste ficou como se fosse real.

## O que já foi homologado ao vivo (24/12/2026)

Login/aprovação (perfil só após aprovação), negações por cargo inclusive
por URL direta, estoque nunca negativo, tarefa bloqueada, RIC, GLB real
>100 MB otimizado no navegador (349 peças, explodida/isolada/clique),
CalangoGPT local + recusa de financeiro para Trainee, retirada no
celular, confirmar senha e excluir item do estoque. O restante das
entregas posteriores aguarda homologação visual — ver
[RELATORIO-FINAL.md](RELATORIO-FINAL.md).
