# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 63 (0001_core.sql … 0064_compras_datas_automacoes.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 111 | 111 | idêntico |
| policies | 287 | 287 | idêntico |
| funcoes | 216 | 216 | idêntico |
| triggers | 137 | 137 | idêntico |
| indices | 146 | 146 | idêntico |
| rls | 114 | 114 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
