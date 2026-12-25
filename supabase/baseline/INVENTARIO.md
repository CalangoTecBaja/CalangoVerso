# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 30 (0001_core.sql … 0031_ficha_completude_essencial.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 78 | 78 | idêntico |
| policies | 152 | 152 | idêntico |
| funcoes | 92 | 92 | idêntico |
| triggers | 55 | 55 | idêntico |
| indices | 76 | 76 | idêntico |
| rls | 81 | 81 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
