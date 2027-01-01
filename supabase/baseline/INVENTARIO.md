# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 85 (0001_core.sql … 0086_ingresso_propria_ficha.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 129 | 129 | idêntico |
| policies | 309 | 309 | idêntico |
| funcoes | 368 | 368 | idêntico |
| triggers | 159 | 159 | idêntico |
| indices | 165 | 165 | idêntico |
| rls | 130 | 130 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
