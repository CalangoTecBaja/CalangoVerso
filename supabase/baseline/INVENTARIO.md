# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 45 (0001_core.sql … 0046_patrocinios_gestao.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 93 | 93 | idêntico |
| policies | 270 | 270 | idêntico |
| funcoes | 153 | 153 | idêntico |
| triggers | 111 | 111 | idêntico |
| indices | 105 | 105 | idêntico |
| rls | 96 | 96 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
