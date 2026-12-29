# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 70 (0001_core.sql … 0071_ric_taxonomia_tipos_beneficio.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 113 | 113 | idêntico |
| policies | 299 | 299 | idêntico |
| funcoes | 245 | 245 | idêntico |
| triggers | 154 | 154 | idêntico |
| indices | 149 | 149 | idêntico |
| rls | 116 | 116 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
