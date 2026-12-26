# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 49 (0001_core.sql … 0050_orcamento_calangogpt_reserva_atomica.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 96 | 96 | idêntico |
| policies | 271 | 271 | idêntico |
| funcoes | 169 | 169 | idêntico |
| triggers | 112 | 112 | idêntico |
| indices | 120 | 120 | idêntico |
| rls | 99 | 99 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
