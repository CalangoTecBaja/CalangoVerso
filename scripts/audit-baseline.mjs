// Auditoria mecânica baseline × migrations (R2).
// Compara inventário de objetos SQL extraído por regex dos dois lados.
// Não substitui aplicar em Postgres real (homologação); prova que a
// baseline contém exatamente os mesmos objetos declarados nas migrations.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const migDir = new URL('../supabase/migrations/', import.meta.url);
const migs = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
const migSql = migs.map((f) => readFileSync(new URL(f, migDir), 'utf8')).join('\n');
const baseSql = readFileSync(new URL('../supabase/baseline/0000_baseline.sql', import.meta.url), 'utf8');

function inventory(sql) {
  const grab = (re) => [...sql.matchAll(re)].map((m) => m[1].toLowerCase()).sort();
  return {
    tabelas: grab(/create table (?:if not exists )?(?:public\.)?["']?(\w+)/gi),
    policies: grab(/create policy ["']?([\w ]+?)["']? on/gi),
    funcoes: grab(/create (?:or replace )?function (?:public\.)?(\w+)/gi),
    triggers: grab(/create (?:or replace )?trigger (\w+)/gi),
    indices: grab(/create (?:unique )?index (?:if not exists )?(\w+)/gi),
    rls: grab(/alter table (?:public\.)?(\w+) enable row level security/gi),
    tipos: grab(/create type (?:public\.)?(\w+)/gi),
  };
}
const a = inventory(migSql); const b = inventory(baseSql);
let divergencias = 0; const linhas = [];
for (const k of Object.keys(a)) {
  const soMig = a[k].filter((x, i) => x !== b[k][i]);
  const ok = JSON.stringify(a[k]) === JSON.stringify(b[k]);
  if (!ok) divergencias++;
  linhas.push(`| ${k} | ${a[k].length} | ${b[k].length} | ${ok ? 'idêntico' : 'DIVERGE: ' + soMig.join(', ')} |`);
}
const rel = `# Inventário baseline × migrations (gerado por scripts/audit-baseline.mjs)

Migrations: ${migs.length} (${migs[0]} … ${migs[migs.length - 1]})

| Objeto | Migrations | Baseline | Resultado |
|---|---|---|---|
${linhas.join('\n')}

Divergências: **${divergencias}**.

Limite declarado: comparação mecânica de objetos declarados. Aplicar a
baseline e as migrations em Postgres descartável e comparar o schema
resultante é passo da homologação real (sem Postgres local nesta máquina
na preparação da R2); o script SQL de verificação está no kit
(HOMOLOGACAO-R2.md).
`;
writeFileSync(new URL('../supabase/baseline/INVENTARIO.md', import.meta.url), rel);
console.log(rel);
if (divergencias) process.exit(1);
