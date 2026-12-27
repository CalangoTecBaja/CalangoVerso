# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 57 (0001_core.sql … 0058_ric_fonte_unica.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 107 | 107 | idêntico |
| policies | 287 | 287 | idêntico |
| funcoes | 211 | 211 | idêntico |
| triggers | 130 | 130 | idêntico |
| indices | 141 | 141 | idêntico |
| rls | 110 | 110 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
