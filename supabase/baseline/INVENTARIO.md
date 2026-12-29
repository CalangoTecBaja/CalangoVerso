# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 69 (0001_core.sql … 0070_financeiro_acumulado_contas_sem_vencimento.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 113 | 113 | idêntico |
| policies | 299 | 299 | idêntico |
| funcoes | 242 | 242 | idêntico |
| triggers | 152 | 152 | idêntico |
| indices | 148 | 148 | idêntico |
| rls | 116 | 116 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
