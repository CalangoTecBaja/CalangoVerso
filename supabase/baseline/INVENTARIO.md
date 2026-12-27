# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 55 (0001_core.sql … 0056_trajetoria_equipe.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 105 | 105 | idêntico |
| policies | 279 | 279 | idêntico |
| funcoes | 199 | 199 | idêntico |
| triggers | 124 | 124 | idêntico |
| indices | 134 | 134 | idêntico |
| rls | 108 | 108 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
