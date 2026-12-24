# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 23 (0001_core.sql … 0024_calangogpt_base_conhecimento.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 78 | 78 | idêntico |
| policies | 149 | 149 | idêntico |
| funcoes | 71 | 71 | idêntico |
| triggers | 48 | 48 | idêntico |
| indices | 76 | 76 | idêntico |
| rls | 81 | 81 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
