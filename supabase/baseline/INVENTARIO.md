# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 44 (0001_core.sql … 0045_participantes_competicao.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 89 | 89 | idêntico |
| policies | 265 | 265 | idêntico |
| funcoes | 148 | 148 | idêntico |
| triggers | 103 | 103 | idêntico |
| indices | 99 | 99 | idêntico |
| rls | 92 | 92 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
