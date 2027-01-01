# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 90 (0001_core.sql … 0091_formularios_conferencia_duas_maos.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 136 | 136 | idêntico |
| policies | 311 | 311 | idêntico |
| funcoes | 443 | 443 | idêntico |
| triggers | 167 | 167 | idêntico |
| indices | 175 | 175 | idêntico |
| rls | 137 | 137 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
