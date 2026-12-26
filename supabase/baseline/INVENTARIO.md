# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 54 (0001_core.sql … 0055_naab.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 104 | 104 | idêntico |
| policies | 278 | 278 | idêntico |
| funcoes | 196 | 196 | idêntico |
| triggers | 124 | 124 | idêntico |
| indices | 132 | 132 | idêntico |
| rls | 107 | 107 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
