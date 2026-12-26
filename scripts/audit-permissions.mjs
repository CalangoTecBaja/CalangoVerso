// Auditoria da matriz de permissões (R2 + hierarquia H1+H2): inventário
// gerado da fonte real (lib/permissions.ts + lib/types.ts), uso no
// código e proposta enxuta. admin.access/settings.manage não aparecem
// em cargo nenhum de propósito: derivam do selo técnico (system_admins)
// em memberPermissions/has_permission. NÃO muda comportamento: a
// redução enxuta exige aprovação item a item.
//
// OR5: por padrão é CHECK e falha (exit 1) quando a matriz diverge do
// inventário versionado supabase/baseline/PERMISSOES.md ou quebra uma
// regra estrutural abaixo. Para regenerar o inventário de propósito,
// depois de uma mudança aprovada na matriz:
//   npm run audit:permissions -- --write
import { existsSync, readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const permSrc = readFileSync(join(root, 'lib/permissions.ts'), 'utf8');
const typesSrc = readFileSync(join(root, 'lib/types.ts'), 'utf8');

// Lista canônica: tipo Permission em lib/types.ts
const typeBlock = typesSrc.match(/export type Permission =([\s\S]*?);/)[1];
const permissions = [...typeBlock.matchAll(/'([\w.]+)'/g)].map((m) => m[1]);

// Matriz: avalia lib/permissions.ts removendo tipos (arquivo é declarativo)
const js = permSrc
  .replace(/import[^;]+;/g, '')
  .replace(/: Permission\[\]/g, '').replace(/: Record<RoleSlug, Permission\[\]>/g, '')
  .replace(/export function[\s\S]*$/, '')
  .replace(/export const ROLE_PERMISSIONS/, 'const ROLE_PERMISSIONS');
const ROLE_PERMISSIONS = new Function(`${js}; return ROLE_PERMISSIONS;`)();
const roles = Object.keys(ROLE_PERMISSIONS);

// Uso no código (fora da definição e dos testes)
function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (!/node_modules|\.next/.test(p)) walk(p, out); }
    else if (/\.(ts|tsx)$/.test(f)) out.push(p);
  }
  return out;
}
const codeFiles = [...walk(join(root, 'app')), ...walk(join(root, 'components')), ...walk(join(root, 'lib'))]
  .filter((p) => !p.endsWith('lib/permissions.ts') && !p.endsWith('lib/types.ts'));
const code = codeFiles.map((p) => readFileSync(p, 'utf8')).join('\n');
const sql = readdirSync(join(root, 'supabase/migrations')).map((f) =>
  readFileSync(join(root, 'supabase/migrations', f), 'utf8')).join('\n');

const rows = permissions.map((p) => {
  const holders = roles.filter((r) => ROLE_PERMISSIONS[r].includes(p));
  return { p, holders, codeUses: code.split(`'${p}'`).length - 1, sqlUses: sql.split(p).length - 1 };
});
const allRoles = rows.filter((r) => r.holders.length === roles.length);
const noDiff = rows.filter((r) => r.holders.length === 0);
const unused = rows.filter((r) => r.codeUses === 0 && r.sqlUses === 0);
const onlySql = rows.filter((r) => r.codeUses === 0 && r.sqlUses > 0);

const table = rows.map((r) =>
  `| ${r.p} | ${r.holders.length}/${roles.length} | ${r.holders.join(', ') || '— (selo técnico)'} | ${r.codeUses} | ${r.sqlUses} |`).join('\n');

const rel = `# Matriz de permissões auditada (gerado por scripts/audit-permissions.mjs)

Total: **${permissions.length} permissões × ${roles.length} cargos**
(${roles.join(', ')}).

- Permissões que TODOS os cargos têm (não diferenciam ninguém): ${allRoles.map((r) => r.p).join(', ') || 'nenhuma'}
- Permissões que NENHUM cargo tem (derivam do selo técnico de Administrador, system_admins): ${noDiff.map((r) => r.p).join(', ') || 'nenhuma'}
- Sem uso no código nem no SQL: ${unused.map((r) => r.p).join(', ') || 'nenhuma'}
- Só no SQL/RLS (sem checagem no app): ${onlySql.map((r) => r.p).join(', ') || 'nenhuma'}

| Permissão | Cargos | Quem tem | Usos no app | Usos no SQL |
|---|---|---|---|---|
${table}

## Proposta enxuta (~30) — NÃO aplicada, aguarda aprovação item a item

Manter granular onde há sensível ou decisão: finance.view/manage,
drivers.view/manage, members.approve, members.manage,
members.view/edit_personal_data,
members.view/edit_health_data, members.view/edit_emergency_contacts,
members.export_sensitive_data, members.view_access_logs, admin.access,
settings.manage, purchases.approve, inventory.adjust, ai.manage_models,
ai.manage_settings, ai.view_usage, ai.execute_actions.

Fundir pares ver/gerenciar de módulo comum em uma permissão de gestão com
leitura implícita para cargos ativos: announcements, calendar, prototypes,
subsystems, projects (+tasks.manage), engineering, quality, workshop,
tools, competitions, knowledge, sponsors, recruitment — 13 módulos,
economia estimada de ~18 permissões. Fundir members.view em
members.view_directory (duplicada de fato) e dashboard.view como implícita
de membro ativo. ai.use + ai.use_internal_tools viram uma; ai.manage_knowledge
+ ai.approve_memories viram ai.manage_knowledge; ai.use_external_search
fica (custo/privacidade).

Resultado estimado: ${permissions.length} → ~30, sem tocar nas sensíveis.
Cada fusão muda RLS + matriz + telas: entra uma a uma, com teste por cargo,
depois da homologação — não antes.

## Divergências hospedado × pacote (para alinhar na homologação)

- Hospedado tem ideas.write, reminders.write e documents.write próprios;
  pacote reutiliza permissões existentes (sem essas três).
- Trainee em Compras: hospedado cai na aba Compras dentro do Financeiro;
  pacote não dá purchases.* ao trainee e o hub some inteiro.
- Grupos da sidebar: pacote 3 grupos, hospedado 5, mesma ordem de hubs.
- Requisitos/não conformidades são entidades no hospedado; no pacote ainda
  não têm coleção/tela (CalangoGPT e mapa declaram a ausência).
- Importação XLSX funciona no hospedado; no pacote é pendente declarada.
- CalangoGPT: hospedado usa inferência real da plataforma; pacote usa modo
  local até a equipe configurar chave própria no servidor.
`;
console.log(`permissões=${permissions.length} cargos=${roles.length} todos=${allRoles.length} nenhum=${noDiff.length} semUso=${unused.length} soSql=${onlySql.length}`);

// Regras estruturais: divergência aqui é defeito da matriz, não do
// inventário, e falha mesmo no modo --write.
const problemas = [];
const canonicas = new Set(permissions);
if (canonicas.size !== permissions.length) {
  problemas.push('tipo Permission com permissão duplicada');
}
for (const [role, lista] of Object.entries(ROLE_PERMISSIONS)) {
  if (new Set(lista).size !== lista.length) {
    problemas.push(`cargo ${role} com permissão duplicada`);
  }
  for (const p of lista) {
    if (!canonicas.has(p)) {
      problemas.push(`cargo ${role} concede ${p}, fora do tipo Permission`);
    }
  }
}
// Só o selo técnico pode ficar sem cargo. Permissão nova sem cargo e
// sem derivação do selo é concessão esquecida ou permissão morta.
const doSelo = new Set(['admin.access', 'settings.manage']);
for (const r of noDiff) {
  if (!doSelo.has(r.p)) {
    problemas.push(`${r.p} não está em cargo nenhum nem deriva do selo técnico`);
  }
}
for (const r of unused) {
  problemas.push(`${r.p} sem uso no código nem no SQL (permissão morta)`);
}

const destino = join(root, 'supabase/baseline/PERMISSOES.md');
if (process.argv.includes('--write')) {
  if (!problemas.length) {
    writeFileSync(destino, rel);
    console.log('PERMISSOES.md regenerado (--write).');
  }
} else {
  const atual = existsSync(destino) ? readFileSync(destino, 'utf8') : null;
  if (atual !== rel) {
    problemas.push(
      'supabase/baseline/PERMISSOES.md diverge da matriz atual. ' +
      'Se a mudança de permissão foi aprovada, regenere com ' +
      '`npm run audit:permissions -- --write` e revise o diff; ' +
      'se não foi, a matriz mudou sem registro.');
  }
}

if (problemas.length) {
  console.error('\naudit:permissions FALHOU:');
  for (const p of problemas) console.error(`- ${p}`);
  process.exit(1);
}
console.log('audit:permissions ok: matriz confere com PERMISSOES.md.');
