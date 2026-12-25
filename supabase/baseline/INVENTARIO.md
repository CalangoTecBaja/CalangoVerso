# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 33 (0001_core.sql … 0034_hierarquia_governanca.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 81 | 81 | idêntico |
| policies | 170 | 170 | idêntico |
| funcoes | 117 | 117 | idêntico |
| triggers | 64 | 64 | idêntico |
| indices | 78 | 78 | idêntico |
| rls | 84 | 84 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
