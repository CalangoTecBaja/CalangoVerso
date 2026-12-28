# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 66 (0001_core.sql … 0067_calangogpt_auditoria_memoria.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 113 | 113 | idêntico |
| policies | 294 | 294 | idêntico |
| funcoes | 236 | 236 | idêntico |
| triggers | 151 | 151 | idêntico |
| indices | 148 | 148 | idêntico |
| rls | 116 | 116 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
