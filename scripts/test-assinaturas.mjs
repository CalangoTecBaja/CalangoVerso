// Documentos e assinaturas (0073), frente de interface: validação
// de campos e respostas, público por recorte, progresso e trava de
// lembrete, PDF gerado com assinatura desenhada e digitada e a
// declaração de limite, navegação 16 hubs/39 abas, permissões por
// cargo (comando as três, gerente e líder só create, selo nada),
// CalangoGPT fora por desenho e busca sem documento.
// Uso: npm run test:assinaturas
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'assinaturas-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
const assinaturas = await loadTs('lib/assinaturas.ts', 'assinaturas.mjs');
const pdfLib = await loadTs('lib/assinaturas-pdf.ts', 'assinaturas-pdf.mjs');
const perms = await loadTs('lib/permissions.ts', 'permissions.mjs');
const nav = await loadTs('lib/nav.ts', 'nav.mjs');
const cobertura = await loadTs('lib/cali-cobertura.ts', 'cali-cobertura.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const texto = (rel) => readFileSync(join(root, rel), 'utf8');

const fields = [
  { key: 'nome', label: 'Nome completo', type: 'texto_curto', required: true, source: 'nome', personal: true, visible_to_responsible: true },
  { key: 'idade', label: 'Idade', type: 'numero', required: false },
  { key: 'data', label: 'Data', type: 'data', required: true },
  { key: 'opcao', label: 'Opção', type: 'escolha', required: true, options: ['A', 'B'] },
  { key: 'aceite', label: 'Declaro ciência', type: 'aceite', required: true },
  { key: 'cargo', label: 'Cargo', type: 'calculado', required: false, source: 'cargo' },
];

check('definição de campos: chave, escolha e calculado validados', () => {
  assert.equal(assinaturas.validateFieldDefinitions(fields), null);
  assert.match(assinaturas.validateFieldDefinitions(
    [{ key: 'Nome!', label: 'Nome', type: 'texto_curto', required: true }]),
    /Chave de campo inválida/);
  assert.match(assinaturas.validateFieldDefinitions(
    [{ key: 'x', label: 'X', type: 'escolha', required: true, options: ['A'] }]),
    /pelo menos duas opções/);
  assert.match(assinaturas.validateFieldDefinitions(
    [{ key: 'x', label: 'X', type: 'calculado', required: false }]),
    /precisa de origem/);
  assert.equal(assinaturas.slugifyFieldKey('Nome completo'), 'nome_completo');
  assert.equal(
    assinaturas.slugifyFieldKey('Nome', ['nome']), 'nome_2');
});

check('respostas: obrigatório, número, data, escolha e aceite', () => {
  const good = {
    nome: 'Pessoa', data: '2026-12-29', opcao: 'A', aceite: true,
  };
  assert.equal(assinaturas.validateAnswers(fields, good), null);
  assert.match(assinaturas.validateAnswers(fields, { ...good, nome: ' ' }),
    /Nome completo/);
  assert.match(assinaturas.validateAnswers(fields, { ...good, idade: 'x' }),
    /precisa ser um número/);
  assert.match(assinaturas.validateAnswers(fields, { ...good, data: '29/12/2026' }),
    /data válida/);
  assert.match(assinaturas.validateAnswers(fields, { ...good, opcao: 'C' }),
    /opção válida/);
  assert.match(assinaturas.validateAnswers(fields, { ...good, aceite: false }),
    /Marque o aceite/);
});

check('sugestão da ficha é editável e nunca sobrescreve resposta', () => {
  const suggested = assinaturas.suggestedAnswers(fields,
    { nome: 'Nome da ficha', cargo: 'Membro' }, { nome: 'Corrigido' });
  assert.equal(suggested.nome, 'Corrigido');
  assert.equal(suggested.cargo, 'Membro');
});

check('público por recorte vira lista nominal de ativos', () => {
  const members = [
    { id: 'a', status: 'ativo', roles: ['membro'], subsystem_ids: ['s1'], nucleo_ids: ['n1'], entry_season_id: 't1' },
    { id: 'b', status: 'ativo', roles: ['trainee'], subsystem_ids: ['s2'], nucleo_ids: [], entry_season_id: 't2' },
    { id: 'c', status: 'arquivado', roles: ['membro'], subsystem_ids: ['s1'], nucleo_ids: ['n1'], entry_season_id: 't1' },
  ];
  assert.deepEqual(assinaturas.resolveAudience('subsistema', 's1', members), ['a']);
  assert.deepEqual(assinaturas.resolveAudience('nucleo', 'n1', members), ['a']);
  assert.deepEqual(assinaturas.resolveAudience('cargo', 'trainee', members), ['b']);
  assert.deepEqual(
    assinaturas.resolveAudience('temporada_ingresso', 't1', members), ['a']);
  assert.deepEqual(assinaturas.resolveAudience('equipe_toda', null, members), ['a', 'b']);
  assert.deepEqual(assinaturas.resolveAudience('competicao', 'comp1', members,
    [{ competition_id: 'comp1', member_id: 'b' },
      { competition_id: 'comp1', member_id: 'c' }]), ['b']);
  assert.deepEqual(
    assinaturas.resolveAudience('pessoas', null, members, [], ['b', 'c']), ['b']);
});

const campaign = {
  id: 'coleta1', title: 'Ciência (teste)', category: 'Ciência',
  mode: 'coletivo', privacy_class: 'pessoal', status: 'aberta',
  responsible_id: 'resp', deadline_at: '2027-01-10T23:59:00.000Z',
  completion_rule: 'todos', require_password: false,
  refuse_reason_required: false, show_signers: false,
  body_snapshot: 'Texto do documento de teste com acentuação e (parênteses).',
  fields_snapshot: fields, content_hash: 'abcdef0123456789abcdef',
  verification_code: 'TESTE001', source_kind: 'modelo',
  created_at: '2026-12-29T12:00:00.000Z',
};
const participant = (id, status) => ({
  id, campaign_id: campaign.id, member_id: id, status,
  signed_at: status === 'assinado' ? '2026-12-29T15:00:00.000Z' : null,
  created_at: '2026-12-29T12:00:00.000Z',
});

check('progresso, conclusão e trava de lembrete de um por dia', () => {
  const progress = assinaturas.campaignProgress([
    participant('a', 'assinado'), participant('b', 'aguardando'),
    participant('c', 'recusado'), participant('d', 'dispensado'),
  ]);
  assert.deepEqual(progress, {
    total: 4, assinados: 1, pendentes: 1, recusados: 1,
    dispensados: 1, anulados: 0, expirados: 0, cancelados: 0,
  });
  assert.equal(assinaturas.completionReached(campaign, progress), false);
  assert.equal(assinaturas.completionReached(campaign,
    { ...progress, pendentes: 0 }), true);
  const now = new Date('2026-12-29T15:00:00.000Z');
  assert.equal(assinaturas.canRemind(campaign, now).ok, true);
  assert.equal(assinaturas.canRemind(
    { ...campaign, last_reminded_at: '2026-12-29T10:00:00.000Z' }, now).ok,
    false);
  assert.equal(assinaturas.canRemind(
    { ...campaign, last_reminded_at: '2026-12-28T10:00:00.000Z' }, now).ok,
    true);
});

check('PDF com assinatura desenhada, declaração e verificação', () => {
  const pdf = pdfLib.buildSignaturePdf({
    campaign,
    signers: [{
      participant: participant('a', 'assinado'),
      name: 'Pessoa Assinante',
      answers: { nome: 'Pessoa Assinante', data: '2026-12-29', opcao: 'A', aceite: true },
      signature: {
        id: 'sig1', participant_id: 'a', campaign_id: campaign.id,
        member_id: 'a', method: 'desenhada', typed_name: null,
        strokes: [[{ x: 0.05, y: 0.8 }, { x: 0.4, y: 0.2 }, { x: 0.9, y: 0.7 }]],
        acceptance_text: assinaturas.ACEITE_TEXTO,
        signed_at: '2026-12-29T15:00:00.000Z',
        verification_code: 'TESTE001',
      },
    }],
  });
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.includes('%%EOF'));
  assert.ok(text.includes('TESTE001'));
  assert.ok(text.includes('ICP-Brasil'));
  assert.ok(text.includes('Coleta em andamento'));
  assert.ok(text.includes(' m\n') || text.includes(' m '), 'traço vetorial');
  assert.ok(text.includes('\\(teste\\)'), 'texto escapado');
  assert.ok(!text.includes('—'), 'sem travessão no PDF');
});

check('PDF com assinatura digitada declarada em itálica', () => {
  const pdf = pdfLib.buildSignaturePdf({
    campaign: { ...campaign, status: 'encerrada' },
    signers: [{
      participant: participant('a', 'assinado'),
      name: 'Pessoa Digitada',
      signature: {
        id: 'sig2', participant_id: 'a', campaign_id: campaign.id,
        member_id: 'a', method: 'digitada', typed_name: 'Pessoa Digitada',
        strokes: null, acceptance_text: assinaturas.ACEITE_TEXTO,
        signed_at: '2026-12-29T15:00:00.000Z',
      },
    }],
  });
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.includes('Times-Italic'));
  assert.ok(text.includes('Assinatura digitada'));
  assert.ok(!text.includes('Coleta em andamento'));
});

check('navegação 16 hubs e 39 abas, hub depois de Regulamento', () => {
  assert.equal(nav.HUBS.length, 16);
  assert.equal(nav.HUBS.flatMap((h) => h.tabs).length, 39);
  const labels = nav.HUBS.map((h) => h.label);
  assert.equal(labels.indexOf('Documentos e assinaturas'),
    labels.indexOf('Regulamento') + 1);
  const hub = nav.findHub('documentos-assinaturas');
  assert.equal(hub.href, '/documentos-e-assinaturas');
  assert.equal(hub.shortLabel, 'Assinaturas');
  assert.equal(hub.icon, 'FileSignature');
  assert.equal(hub.group, 'Dia a dia');
  assert.equal(hub.defaultTab, 'para-assinar');
  assert.deepEqual(hub.tabs.map((t) => t.slug),
    ['para-assinar', 'meus-documentos', 'coletas', 'modelos']);
});

check('permissões por cargo: comando as três, gerente e líder só create, selo nada', () => {
  const has = (member) => {
    const set = perms.memberPermissions({ status: 'ativo', ...member });
    return (p) => set.has(p);
  };
  for (const role of ['capitania', 'vice-capitania']) {
    const checkRole = has({ roles: [role] });
    assert.ok(checkRole('signatures.create'), role);
    assert.ok(checkRole('signatures.manage_all'), role);
    assert.ok(checkRole('signatures.export'), role);
  }
  for (const role of ['gerente', 'lider_subsistema']) {
    const checkRole = has({ roles: [role] });
    assert.ok(checkRole('signatures.create'), role);
    assert.ok(!checkRole('signatures.manage_all'), role);
    assert.ok(!checkRole('signatures.export'), role);
  }
  for (const role of ['membro', 'trainee', 'orientador']) {
    const checkRole = has({ roles: [role] });
    assert.ok(!checkRole('signatures.create'), role);
    assert.ok(!checkRole('signatures.manage_all'), role);
    assert.ok(!checkRole('signatures.export'), role);
    assert.ok(checkRole('dashboard.view'), `${role} assina a própria participação`);
  }
  const selo = has({ roles: ['membro'], is_system_admin: true });
  assert.ok(selo('admin.access'));
  assert.ok(!selo('signatures.create'));
  assert.ok(!selo('signatures.manage_all'));
  assert.ok(!selo('signatures.export'));
});

check('abas por permissão: trainee assina, líder coleta, selo não cria', () => {
  const hub = nav.findHub('documentos-assinaturas');
  const tabsFor = (member) => {
    const set = perms.memberPermissions({ status: 'ativo', ...member });
    return nav.permittedTabs(hub, (p) => set.has(p)).map((t) => t.slug);
  };
  assert.deepEqual(tabsFor({ roles: ['trainee'] }),
    ['para-assinar', 'meus-documentos']);
  assert.deepEqual(tabsFor({ roles: ['lider_subsistema'] }),
    ['para-assinar', 'meus-documentos', 'coletas', 'modelos']);
  assert.deepEqual(tabsFor({ roles: ['membro'], is_system_admin: true }),
    ['para-assinar', 'meus-documentos']);
});

check('CalangoGPT fora por desenho e busca sem documento', () => {
  for (const tab of ['para-assinar', 'meus-documentos', 'coletas', 'modelos']) {
    const entry = cobertura.CALI_TAB_COVERAGE[`documentos-assinaturas/${tab}`];
    assert.ok(entry, tab);
    assert.equal(entry.leitura, 'fora');
    assert.equal(entry.escrita, 'fora');
    assert.ok(entry.nota.length > 20);
  }
  const busca = texto('components/global-search.tsx');
  assert.ok(!busca.includes('signature_'), 'busca não indexa documento');
  const modulo = texto('components/modules/assinaturas.tsx');
  assert.ok(!modulo.includes('—'), 'UI sem travessão');
  for (const rpc of [
    'signature_create_template', 'signature_new_template_version',
    'signature_set_template_status', 'signature_create_campaign',
    'signature_register_external_signed', 'signature_participant_open',
    'signature_participant_draft', 'signature_participant_sign',
    'signature_participant_refuse', 'signature_campaign_remind',
    'signature_campaign_extend', 'signature_campaign_dispense',
    'signature_campaign_annul', 'signature_campaign_add_participant',
    'signature_campaign_close', 'signature_campaign_cancel',
    'signature_get_responses', 'signature_log_export',
    'signature_verify', 'signature_retention_review',
  ]) {
    assert.ok(modulo.includes(rpc), `RPC ${rpc} chamada na interface`);
  }
  const rota = texto('app/api/assinaturas/pdf/route.ts');
  assert.ok(rota.includes('signature_register_file'));
  assert.ok(rota.includes('SUPABASE_SERVICE_ROLE_KEY'));
});

console.log(`test-assinaturas: ${passed} verificações ok`);
