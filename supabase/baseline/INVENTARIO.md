# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 37 (0001_core.sql … 0038_cargo_unico_nucleo_principal.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 84 | 84 | idêntico |
| policies | 232 | 232 | idêntico |
| funcoes | 147 | 147 | idêntico |
| triggers | 99 | 99 | idêntico |
| indices | 88 | 88 | idêntico |
| rls | 87 | 87 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
