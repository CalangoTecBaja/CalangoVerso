# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 35 (0001_core.sql … 0036_cerca_escopo_gatilhos.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 83 | 83 | idêntico |
| policies | 232 | 232 | idêntico |
| funcoes | 128 | 128 | idêntico |
| triggers | 98 | 98 | idêntico |
| indices | 83 | 83 | idêntico |
| rls | 86 | 86 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
