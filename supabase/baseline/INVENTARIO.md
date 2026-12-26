# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 41 (0001_core.sql … 0042_acervo_subsistema_fornecedores.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 87 | 87 | idêntico |
| policies | 258 | 258 | idêntico |
| funcoes | 148 | 148 | idêntico |
| triggers | 102 | 102 | idêntico |
| indices | 93 | 93 | idêntico |
| rls | 90 | 90 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
