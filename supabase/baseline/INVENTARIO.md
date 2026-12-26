# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 53 (0001_core.sql … 0054_lembretes_individuais.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 101 | 101 | idêntico |
| policies | 276 | 276 | idêntico |
| funcoes | 181 | 181 | idêntico |
| triggers | 124 | 124 | idêntico |
| indices | 128 | 128 | idêntico |
| rls | 104 | 104 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
