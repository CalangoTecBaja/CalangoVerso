# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 13 (0001_core.sql … 0013_cali.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 69 | 69 | idêntico |
| policies | 120 | 120 | idêntico |
| funcoes | 36 | 36 | idêntico |
| triggers | 36 | 36 | idêntico |
| indices | 57 | 57 | idêntico |
| rls | 72 | 72 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
