# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 82 (0001_core.sql … 0083_acessos_equipe.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 122 | 122 | idêntico |
| policies | 303 | 303 | idêntico |
| funcoes | 329 | 329 | idêntico |
| triggers | 158 | 158 | idêntico |
| indices | 159 | 159 | idêntico |
| rls | 123 | 123 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
