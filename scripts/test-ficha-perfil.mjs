// F1/F2 ficha de perfil: abas restritas escondidas, Editar sem auditar
// categoria, contatos de emergência com CRUD e completude uma vez só.
// Checagens estáticas sobre membro-perfil.tsx (sem banco, sem navegador).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(
  join(root, 'components/modules/membro-perfil.tsx'), 'utf8');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('abas restritas só aparecem com acesso à categoria', () => {
  assert.match(src, /const visibleTabs = TABS\.filter/);
  assert.match(src, /t\.slug === 'dados-pessoais'\) return canView\('dados_pessoais'\)/);
  assert.match(src, /t\.slug === 'saude'\) return canView\('saude'\)/);
  assert.match(src, /t\.slug === 'emergencia'\) return canView\('emergencia'\)/);
  assert.match(src, /\{visibleTabs\.map/);
  assert.doesNotMatch(src, /ver dados pessoais \(documentos\/contato\) desta pessoa/);
  assert.doesNotMatch(src, /ver dados de saúde desta pessoa/);
  assert.doesNotMatch(src, /ver contatos de emergência desta pessoa/);
});

check('aba ativa sem permissão cai para Visão geral', () => {
  assert.match(src, /const effectiveTab: ProfileTab = visibleTabs\.some/);
  assert.match(src, /\? tab : 'visao-geral'/);
  assert.match(src, /if \(effectiveTab !== tab\) setTab\('visao-geral'\)/);
});

check('Editar abre direto, sem buscar nem auditar categoria', () => {
  const body = src.match(/const openEditing = \(step = 0\) => \{([\s\S]*?)\n  \};/);
  assert.ok(body, 'openEditing não encontrado');
  assert.doesNotMatch(body[1], /loadSensitiveCollections|logSensitiveAccess/);
  assert.match(body[1], /setEditingStep\(step\)/);
  assert.match(body[1], /setEditing\(true\)/);
  // Categoria só é buscada ao abrir a aba correspondente.
  assert.match(src, /loadMemberSensitive\(targetId, \[category\]/);
  // Contrato documentado no código.
  assert.match(src, /categoria sensível só é gravada se foi/);
});

check('revelação auditada e máscara continuam', () => {
  assert.match(src, /maskCpf\(personal\.cpf\)/);
  assert.match(src, /maskRg\(personal\.rg\)/);
  assert.match(src, /action: 'revelacao', purpose: reveal\.purpose\.trim\(\)/);
});

check('contatos de emergência: adicionar, editar, remover, principal', () => {
  assert.match(src, /addRecord\('member_emergency_contacts'/);
  assert.match(src, /updateRecord\('member_emergency_contacts', contactDraft\.id/);
  assert.match(src, /removeRecord\('member_emergency_contacts', removed\.id\)/);
  assert.match(src, /Marcar principal/);
  assert.match(src, /Adicionar contato/);
  // Principal único: desmarca o anterior antes de marcar o novo.
  assert.match(src, /demoteOtherPrimaries/);
  assert.match(src, /\{ is_primary: false, member_id: member.id \}/);
  // Ao remover o principal, o próximo assume.
  assert.match(src, /O próximo contato vira o principal/);
});

check('contatos: permissão de edição, leitura sem ela, confirmação e telefone', () => {
  assert.match(src, /canAccessCategory\(perms, 'emergencia', isSelf, 'edit'\)/);
  assert.match(src, /Somente leitura para o seu acesso\./);
  assert.match(src, /title="Remover contato de emergência"/);
  assert.match(src, /isValidPhoneBR\(contactDraft\.phone\)/);
  assert.match(src, /normalizePhoneBR\(contactDraft\.phone\)/);
  assert.match(src, /Telefone inválido\. Use DDD e número\./);
});

check('completude uma vez só, essencial com curso/documentos/saúde genéricos', () => {
  assert.doesNotMatch(src, /Completude do cadastro/);
  assert.doesNotMatch(src, /infoRow\('Completude'/);
  const essential = src.match(/const ESSENTIAL_PENDING = \[([\s\S]*?)\] as const;/);
  assert.ok(essential);
  for (const field of ['Curso', 'Telefone de contato', 'Documentos',
    'Saúde', 'Contato de emergência', 'Cargo', 'Subsistema',
    'Ingresso na equipe']) {
    assert.ok(essential[1].includes(`'${field}'`), field);
  }
  assert.doesNotMatch(essential[1], /CPF|RG/);
  // Banner próprio + indicador discreto de gestão, nada além.
  assert.equal((src.match(/Essencial do cadastro:/g) ?? []).length, 2);
  assert.match(src, /Completar agora/);
  assert.match(src, /initialStep=\{editingStep\}/);
});

check('pendência abre o formulário na etapa certa', () => {
  const fn = src.match(/function pendingStep\(field: string \| undefined\): number \{([\s\S]*?)\n\}/);
  assert.ok(fn, 'pendingStep não encontrado');
  const pendingStep = new Function('field', fn[1]);
  assert.equal(pendingStep('Curso'), 0);
  assert.equal(pendingStep('Telefone de contato'), 0);
  assert.equal(pendingStep('Documentos'), 1);
  assert.equal(pendingStep('Saúde'), 2);
  assert.equal(pendingStep('Contato de emergência'), 3);
  assert.equal(pendingStep('Cargo'), 4);
  assert.equal(pendingStep('Subsistema'), 4);
  assert.equal(pendingStep('Ingresso na equipe'), 4);
  assert.match(src, /openEditing\(pendingStep\(essentialPending\[0\]\)\)/);
});

check('sem travessão e alvos de toque no mobile', () => {
  assert.doesNotMatch(src, /—/);
  assert.match(src, /min-h-11 whitespace-nowrap border-b-2/);
  assert.ok((src.match(/min-h-11/g) ?? []).length >= 10);
});

check('saúde obrigatória sem prefiro não informar na leitura', () => {
  assert.doesNotMatch(src, /saúde é opcional/);
  assert.match(src, /bloodTypeDisplay/);
  assert.match(src, /allergyDisplay/);
  assert.match(src, /Não informado \(obrigatório\)/);
  assert.match(src, /Obrigatória e autodeclarada/);
});

check('curso e modelo de identidade só onde pode', () => {
  assert.match(src, /infoRow\('Curso'/);
  assert.match(src, /Modelo de identidade/);
  assert.match(src, /identityModelLabel\(personal\)/);
  // Modelo só na aba de dados pessoais, nunca no banner/diretório.
  const banner = src.slice(src.indexOf('Banner do perfil'),
    src.indexOf('Essencial do cadastro'));
  assert.doesNotMatch(banner, /identityModelLabel|personal\?\./);
});

check('pendência sensível só genérica, sem valor', () => {
  assert.match(src, /function pendingLabel/);
  assert.match(src, /return 'Documentos'/);
  assert.match(src, /return 'Saúde'/);
  assert.match(src, /essentialPending\.join\(', '\)/);
});

check('card e banner enxutos: selo de verificação, sem liderança ao lado do cargo', () => {
  const membros = readFileSync(
    join(root, 'components/modules/membros.tsx'), 'utf8');
  const paineis = readFileSync(
    join(root, 'components/modules/hierarquia-panels.tsx'), 'utf8');
  // Administrador é só o ícone de verificação, com rótulo acessível.
  assert.match(paineis, /<BadgeCheck size=\{18\} aria-hidden \/>/);
  assert.match(paineis, /aria-label="Administrador, selo técnico"/);
  assert.doesNotMatch(paineis, /<Pill>Administrador/);
  // A palavra liderança não acompanha mais o cargo no card nem no banner;
  // ela fica só no núcleo, onde diz quem lidera aquele núcleo.
  assert.doesNotMatch(membros, /isLeadership\(m\)/);
  assert.doesNotMatch(src, /isLeadership\(member\)/);
  assert.match(membros, /nucleo\.isLeader \? ' · liderança' : ''/);
  // Nome sem quebrar palavra por palavra e estado na linha do cargo,
  // fora da fileira de ações que espremia o nome.
  assert.match(membros, /break-normal font-display text-\[17px\]/);
  assert.match(membros, /flex h-full flex-col gap-2 px-4 py-3\.5/);
  assert.match(src, /break-normal font-title/);
});

console.log(`\n${passed} checagens passaram.`);
