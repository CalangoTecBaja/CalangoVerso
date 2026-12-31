# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 83 (0001_core.sql … 0084_conta_oculta.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 122 | 122 | idêntico |
| policies | 309 | 309 | idêntico |
| funcoes | 334 | 334 | idêntico |
| triggers | 159 | 159 | idêntico |
| indices | 159 | 159 | idêntico |
| rls | 123 | 123 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
