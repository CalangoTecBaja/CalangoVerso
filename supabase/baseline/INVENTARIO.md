# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 18 (0001_core.sql … 0018_seguranca_rls.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 71 | 71 | idêntico |
| policies | 139 | 139 | idêntico |
| funcoes | 50 | 50 | idêntico |
| triggers | 40 | 40 | idêntico |
| indices | 58 | 58 | idêntico |
| rls | 74 | 74 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
