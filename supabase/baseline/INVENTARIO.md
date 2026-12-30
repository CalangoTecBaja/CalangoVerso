# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: 74 (0001_core.sql … 0075_ficha_parcial_administrador.sql)

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
| tabelas | 121 | 121 | idêntico |
| policies | 302 | 302 | idêntico |
| funcoes | 291 | 291 | idêntico |
| triggers | 154 | 154 | idêntico |
| indices | 157 | 157 | idêntico |
| rls | 122 | 122 | idêntico |
| tipos | 0 | 0 | idêntico |

Divergências: **0**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
