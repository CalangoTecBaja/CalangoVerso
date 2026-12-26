# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 50 (0001_core.sql … 0051_planos_patrocinio.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 101 | 101 | idêntico |
| policies | 272 | 272 | idêntico |
| funcoes | 173 | 173 | idêntico |
| triggers | 121 | 121 | idêntico |
| indices | 126 | 126 | idêntico |
| rls | 103 | 103 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
