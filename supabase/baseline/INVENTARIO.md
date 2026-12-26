# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 47 (0001_core.sql … 0048_leitura_sensivel_auditada.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 95 | 95 | idêntico |
| policies | 271 | 271 | idêntico |
| funcoes | 164 | 164 | idêntico |
| triggers | 112 | 112 | idêntico |
| indices | 106 | 106 | idêntico |
| rls | 98 | 98 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
