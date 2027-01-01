// Documentos e assinaturas (0073, 0074, 0080 e 0082), frente de
// interface: validação de campos e respostas, público por recorte,
// progresso com baixados e trava de lembrete, PDF de cópia para
// assinar no Gov, PDF de conferência com método gov_br e histórico
// interno desenhado ou digitado preservado, navegação 17 hubs/42 abas,
// permissões por cargo (comando as três, gerente e líder só
// create, selo nada), CalangoGPT fora por desenho e busca sem
// documento. Ondas A1 a A4: superfície enxuta, seis modelos de
// partida em rascunho, retenção padrão por categoria, busca sem
// acento, pessoas faltantes primeiro e verificação curta.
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

check('público com vários recortes do mesmo tipo em união (0092)', () => {
  const members = [
    { id: 'a', status: 'ativo', roles: ['lider_subsistema'], subsystem_ids: ['s1', 's2'], nucleo_ids: ['n1'], entry_season_id: 't1' },
    { id: 'b', status: 'ativo', roles: ['gerente'], subsystem_ids: ['s2'], nucleo_ids: ['n2'], entry_season_id: 't2' },
    { id: 'c', status: 'ativo', roles: ['membro'], subsystem_ids: ['s3'], nucleo_ids: [], entry_season_id: 't1' },
    { id: 'd', status: 'arquivado', roles: ['gerente'], subsystem_ids: ['s1'], nucleo_ids: ['n1'], entry_season_id: 't2' },
  ];
  // Dois cargos: quem estiver em qualquer um entra, uma vez.
  assert.deepEqual(assinaturas.resolveAudienceRefs(
    'cargo', ['lider_subsistema', 'gerente'], members), ['a', 'b']);
  // Dois subsistemas com sobreposição por vínculo secundário.
  assert.deepEqual(assinaturas.resolveAudienceRefs(
    'subsistema', ['s1', 's2'], members), ['a', 'b']);
  assert.deepEqual(assinaturas.resolveAudienceRefs(
    'nucleo', ['n1', 'n2'], members), ['a', 'b']);
  assert.deepEqual(assinaturas.resolveAudienceRefs(
    'temporada_ingresso', ['t1', 't2'], members), ['a', 'c', 'b']);
  assert.deepEqual(assinaturas.resolveAudienceRefs(
    'competicao', ['comp1', 'comp2'], members, [
      { competition_id: 'comp1', member_id: 'a' },
      { competition_id: 'comp2', member_id: 'a' },
      { competition_id: 'comp2', member_id: 'c' },
      { competition_id: 'comp2', member_id: 'd' },
    ]), ['a', 'c']);
  // Um recorte só devolve o mesmo que o resolvedor antigo.
  assert.deepEqual(assinaturas.resolveAudienceRefs(
    'cargo', ['gerente'], members),
    assinaturas.resolveAudience('cargo', 'gerente', members));
  // Vazio, repetido e em branco não quebram nem duplicam.
  assert.deepEqual(assinaturas.resolveAudienceRefs(
    'cargo', [], members), []);
  assert.deepEqual(assinaturas.resolveAudienceRefs(
    'cargo', ['gerente', 'gerente', ''], members), ['b']);
  // Pessoas e equipe toda ignoram recortes.
  assert.deepEqual(assinaturas.resolveAudienceRefs(
    'pessoas', ['gerente'], members, [], ['c', 'd']), ['c']);
  assert.deepEqual(assinaturas.resolveAudienceRefs(
    'equipe_toda', ['gerente'], members), ['a', 'b', 'c']);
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
    participant('a', 'assinado'),
    { ...participant('b', 'aguardando'),
      downloaded_at: '2026-12-29T14:00:00.000Z' },
    participant('c', 'recusado'), participant('d', 'dispensado'),
  ]);
  assert.deepEqual(progress, {
    total: 4, assinados: 1, baixados: 1, pendentes: 1, recusados: 1,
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

check('PDF de conferência preserva histórico desenhado e declaração', () => {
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
  assert.ok(text.includes('assinador.iti.br'));
  assert.ok(text.includes('antes da mudan'));
  assert.ok(text.includes('confer'));
  assert.ok(text.includes(' m\n') || text.includes(' m '), 'traço vetorial');
  assert.ok(text.includes('\\(teste\\)'), 'texto escapado');
  assert.ok(!text.includes('—'), 'sem travessão no PDF');
});

check('PDF de conferência preserva histórico digitado em itálica', () => {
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
  assert.ok(text.includes('digitada'));
  assert.ok(text.includes('antes da mudan'));
});

check('fluxo Gov: rótulo, cópia sem assinatura interna e conferência', () => {
  assert.equal(assinaturas.GOV_BR_ASSINADOR_URL,
    'https://assinador.iti.br/');
  assert.equal(assinaturas.participantFlowLabel(
    participant('a', 'aguardando')), 'Falta baixar a cópia');
  assert.equal(assinaturas.participantFlowLabel({
    ...participant('a', 'preenchendo'),
    downloaded_at: '2026-12-29T14:00:00.000Z',
  }), 'Baixou a cópia, falta subir o assinado');
  assert.equal(assinaturas.participantFlowLabel({
    ...participant('a', 'assinado'),
    uploaded_at: '2026-12-29T15:00:00.000Z',
  }, { method: 'gov_br' }), 'Subiu a versão assinada no Gov');
  assert.match(assinaturas.participantFlowLabel(
    participant('a', 'assinado'), { method: 'digitada' }),
  /registro histórico/);
  const copia = pdfLib.buildSignaturePdf({
    campaign, purpose: 'copia', ownParticipantId: 'a',
    signers: [{
      participant: { ...participant('a', 'preenchendo'),
        downloaded_at: '2026-12-29T14:00:00.000Z' },
      name: 'Pessoa Assinante',
      answers: { nome: 'Pessoa Assinante', data: '2026-12-29',
        opcao: 'A', aceite: true },
      signature: null,
    }],
  });
  const copiaText = Buffer.from(copia).toString('latin1');
  assert.ok(copiaText.includes('para assinar fora do site'));
  assert.ok(copiaText.includes('assinador.iti.br'));
  assert.ok(copiaText.includes('Quem vai assinar no Gov'));
  assert.ok(!copiaText.includes('Aceite registrado'),
    'cópia sem ato de assinar no site');
  assert.match(pdfLib.signatureCopyFileName(campaign),
    /para-assinar-no-gov\.pdf$/);
  const conferencia = pdfLib.buildSignaturePdf({
    campaign: { ...campaign, status: 'encerrada' },
    signers: [{
      participant: { ...participant('a', 'assinado'),
        downloaded_at: '2026-12-29T14:00:00.000Z',
        uploaded_at: '2026-12-29T15:00:00.000Z' },
      name: 'Pessoa Assinante',
      signedFileHash: 'a'.repeat(64),
      signature: {
        id: 'sig3', participant_id: 'a', campaign_id: campaign.id,
        member_id: 'a', method: 'gov_br', typed_name: null,
        strokes: null, acceptance_text: assinaturas.ACEITE_TEXTO,
        signed_at: '2026-12-29T15:00:00.000Z',
        content_hash: 'a'.repeat(64),
      },
    }],
  });
  const confText = Buffer.from(conferencia).toString('latin1');
  assert.ok(confText.includes('Gov'));
  assert.ok(confText.includes('a'.repeat(64)),
    'resumo do arquivo assinado na conferência');
});

check('navegação 17 hubs e 42 abas, hub depois de Regulamento', () => {
  assert.equal(nav.HUBS.length, 17);
  assert.equal(nav.HUBS.flatMap((h) => h.tabs).length, 42);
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
    'signature_participant_draft', 'signature_participant_download',
    'signature_participant_upload_signed',
    'signature_participant_refuse', 'signature_campaign_remind',
    'signature_campaign_extend', 'signature_campaign_dispense',
    'signature_campaign_annul', 'signature_campaign_add_participant',
    'signature_campaign_close', 'signature_campaign_cancel',
    'signature_get_responses', 'signature_log_export',
    'signature_verify', 'signature_retention_review',
    'signature_set_template_options',
    'signature_close_expired_campaigns', 'signature_list_signers',
  ]) {
    assert.ok(modulo.includes(rpc), `RPC ${rpc} chamada na interface`);
  }
  assert.ok(!modulo.includes('SignaturePad'),
    'sem canvas de assinatura no site');
  assert.ok(!modulo.includes('signature_participant_sign'),
    'interface não chama assinatura interna');
  assert.ok(modulo.includes('GOV_BR_ASSINADOR_URL'));
  assert.ok(modulo.includes('Subir versão assinada'));
  const rota = texto('app/api/assinaturas/pdf/route.ts');
  assert.ok(rota.includes('signature_register_file'));
  assert.ok(rota.includes('copia_para_assinar'));
  assert.ok(rota.includes('SUPABASE_SERVICE_ROLE_KEY'));
});

check('A4: retenção padrão por categoria gravada e legível', () => {
  assert.equal(assinaturas.retentionDefaultDays('Termo'), 1825);
  assert.equal(assinaturas.retentionDefaultDays('Ciência'), 1825);
  assert.equal(assinaturas.retentionDefaultDays('ciencia'), 1825);
  assert.equal(assinaturas.retentionDefaultDays('Presença'), 730);
  assert.equal(assinaturas.retentionDefaultDays('Autorização'), 1825);
  assert.equal(assinaturas.retentionDefaultDays('Ata'), 3650);
  assert.equal(assinaturas.retentionDefaultDays('Outro'), 1095);
  assert.equal(assinaturas.retentionDefaultDays('desconhecida'), 1095);
  assert.equal(assinaturas.retentionLabel(730), 'guarda de 2 anos');
  assert.equal(assinaturas.retentionLabel(1825), 'guarda de 5 anos');
  const migracao = texto(
    'supabase/migrations/0074_assinaturas_melhorias.sql');
  for (const dias of ['1825', '730', '3650', '1095']) {
    assert.ok(migracao.includes(dias), `0074 grava ${dias}`);
  }
});

check('A2: seis modelos de partida em rascunho, signatários desligados', () => {
  const starters = assinaturas.STARTER_TEMPLATES;
  assert.equal(starters.length, 6);
  assert.deepEqual(starters.map((t) => t.title), [
    'Ciência do Regulamento da competição',
    'Termo de uso da oficina e EPI',
    'Lista de presença de reunião',
    'Autorização de uso de imagem',
    'Termo de viagem para competição',
    'Entrega e devolução de ferramenta ou peça',
  ]);
  assert.ok(starters.every((t) => t.show_signers === false),
    'mostrar signatários desligado por padrão nos seis');
  assert.ok(starters.every((t) => t.instruction.includes('revis')),
    'instrução declara revisar antes de ativar');
  assert.ok(starters.every((t) => t.fields.length >= 3));
  for (const starter of starters) {
    assert.equal(assinaturas.validateTemplateInput({
      title: starter.title, category: starter.category,
      mode: starter.mode, privacy_class: starter.privacy_class,
      body: starter.body, fields: starter.fields,
      require_password: false,
      refuse_reason_required: starter.refuse_reason_required,
      show_signers: starter.show_signers,
      instruction: starter.instruction,
      default_deadline_days: starter.default_deadline_days,
    }), null, starter.title);
    assert.ok(!starter.body.includes('—'), 'sem travessão');
  }
  const migracao = texto(
    'supabase/migrations/0074_assinaturas_melhorias.sql');
  for (const starter of starters) {
    assert.ok(migracao.includes(starter.title),
      `0074 semeia ${starter.title}`);
  }
  assert.ok(migracao.includes("'rascunho'"), 'partida em rascunho');
  const seed = assinaturas.assinaturasDemoSeed(['a', 'b', 'c']);
  const demoStarters = seed.templates.filter((t) => t.is_starter);
  assert.equal(demoStarters.length, 6);
  assert.ok(demoStarters.every((t) => t.status === 'rascunho'));
});

check('A1: busca sem acento, concluídos e faltantes primeiro', () => {
  assert.ok(assinaturas.matchesSearch(
    'Ciência do Regulamento', 'ciencia'));
  assert.ok(assinaturas.matchesSearch('Autorização', 'AUTORIZACAO'));
  assert.ok(!assinaturas.matchesSearch('Presença', 'viagem'));
  assert.equal(assinaturas.isConcluded(
    participant('x', 'assinado')), true);
  assert.equal(assinaturas.isConcluded(
    participant('x', 'aguardando')), false);
  const ordenadas = assinaturas.sortParticipantsForProgress([
    { ...participant('b', 'assinado'), member_id: 'b' },
    { ...participant('a', 'aguardando'), member_id: 'a' },
    { ...participant('c', 'recusado'), member_id: 'c' },
  ], (id) => id.toUpperCase());
  assert.deepEqual(ordenadas.map((row) => row.member_id),
    ['a', 'b', 'c'], 'faltantes, assinados, demais');
  assert.equal(assinaturas.progressPercent(
    { total: 4, assinados: 1 }), 25);
  assert.equal(assinaturas.progressPercent(
    { total: 0, assinados: 0 }), 0);
});

check('A1 a A4 na tela: enxuta, dois passos, resumo e verificação curta', () => {
  const modulo = texto('components/modules/assinaturas.tsx');
  assert.ok(!modulo.includes('IndicatorStrip'),
    'Para assinar sem indicadores redundantes');
  assert.ok(!modulo.includes('DECLARACAO_LIMITE'),
    'declaração completa fora da superfície repetida');
  assert.ok(modulo.includes('DECLARACAO_CURTA'),
    'declaração curta no ato de assinar');
  assert.ok(modulo.includes('Passo {campaignStep} de 2'),
    'nova coleta em dois passos');
  assert.ok(!modulo.includes('Conferência antes de abrir'),
    'L4: caixa de conferência antiga fora');
  assert.ok(modulo.includes('titulo="Público da coleta"'),
    'L4: seletor único na nova coleta');
  assert.ok(modulo.includes('modoRecortes="uniao"'),
    'L4: união de recortes na coleta');
  assert.ok(modulo.includes("chave: 'coleta'"),
    'L4: conferência da coleta em uma linha no resumo');
  assert.ok(!modulo.includes('slice(0, 60)'),
    'público nomeado sem corte escondido');
  assert.ok(modulo.includes('Prévia de quem assina'));
  assert.ok(modulo.includes('Mostrar signatários na lista coletiva'));
  assert.ok(modulo.includes('Exigir motivo de recusa'));
  assert.ok(modulo.includes('Baixar cópia'));
  assert.ok(modulo.includes('Abrir o assinador do Gov'));
  assert.ok(modulo.includes('Rascunho salvo às'));
  assert.ok(!modulo.includes('Como assinar: baixar, Gov, subir'),
    'J1: título da caixa de passos fora, instrução uma vez só');
  assert.ok(modulo.includes('Não vou assinar'),
    'recusa discreta no rodapé');
  assert.ok(!modulo.includes('max-h-64 overflow-y-auto'),
    'leitura cheia sem rolagem dupla');
  assert.ok(modulo.includes('Repetir coleta'));
  assert.ok(modulo.includes('Duplicar como rascunho'));
  assert.ok(modulo.includes('Verificar código'));
  assert.ok(modulo.includes("get('verificar')"),
    'caminho curto ?verificar= do PDF');
  assert.ok(modulo.includes('PUBLICO_TEXTO.comoFuncionaAssinaturas'),
    'e-mail desligado declarado no Como funciona do seletor');
  assert.ok(texto('lib/publico.ts').includes('E-mail de aviso'));
  const pdf = texto('lib/assinaturas-pdf.ts');
  assert.ok(pdf.includes('?verificar='),
    'código no PDF aponta para a verificação');
  assert.ok(pdf.includes('Verificar código'));
});

check('J1 a J3 na janela de assinar: direta, sem perder função', () => {
  const modulo = texto('components/modules/assinaturas.tsx');
  assert.ok(modulo.includes('=== EXTERNAL_PDF_BODY'),
    'J1: snapshot padrão do PDF externo vira uma linha só');
  assert.ok(modulo.includes('Documento externo em PDF.'));
  assert.ok(modulo.includes('Abrir PDF anexado'));
  assert.ok(!modulo.includes('O preenchimento salva sozinho'),
    'J1: frase de rascunho só com campo e depois de salvar');
  assert.ok(modulo.includes('fields_snapshot.length > 0\n              && (draftSaveError || draftSavedAt)'),
    'J1: estado do rascunho só com campo');
  for (const passo of ['Baixar a cópia', 'Assinar no Gov',
    'Subir o PDF assinado', 'Conta prata ou ouro',
    'Baixar de novo', 'Escolher arquivo',
    'Nenhum arquivo escolhido']) {
    assert.ok(modulo.includes(passo), `J2: passo ${passo}`);
  }
  assert.ok(modulo.includes('href={GOV_BR_ASSINADOR_URL}'),
    'J2: link do Gov mantido');
  assert.ok(modulo.includes('className="sr-only" type="file"'),
    'J2: seletor no padrão da casa, sem controle cru');
  assert.ok(modulo.includes('Detalhes da versão'),
    'J3: resumo e declaração recolhidos');
  assert.ok(!modulo.includes('<li>Documento: {signingRow.campaign.title}</li>'),
    'J3: documento fora do resumo, já é o título');
  assert.ok(modulo.includes('Quem já subiu o assinado ('),
    'J3: signatários recolhidos com contagem');
  assert.ok(!modulo.includes('Fechar e voltar depois'),
    'J3: Fechar curto no rodapé');
  assert.ok(modulo.includes('ACEITE_TEXTO'),
    'aceite por extenso mantido');
});

check('carga usa a coluna version e aviso só prova migration ausente', () => {
  const modulo = texto('components/modules/assinaturas.tsx');
  assert.ok(modulo.includes(".order('version'"),
    'versões ordenam pela coluna version da 0073');
  assert.ok(!modulo.includes(".order('version_number'"),
    'version_number é nome interno, não coluna do banco');
  assert.equal(assinaturas.isMissingAssinaturas({
    code: 'PGRST205',
    message: "Could not find the table 'public.signature_templates' "
      + 'in the schema cache',
  }), true, 'tabela ausente declara migration');
  assert.equal(assinaturas.isMissingAssinaturas({
    code: 'PGRST202',
    message: 'Could not find the function '
      + 'public.signature_close_expired_campaigns in the schema cache',
  }), true, 'função ausente declara migration');
  assert.equal(assinaturas.isMissingAssinaturas({
    code: '42703',
    message: 'column signature_template_versions.version_number '
      + 'does not exist',
  }), false, 'coluna antiga com nome errado não é migration faltando');
  assert.equal(assinaturas.isMissingAssinaturas({
    code: '42501',
    message: 'permission denied for table signature_templates',
  }), false, 'permissão negada não é migration faltando');
  assert.equal(assinaturas.isMissingAssinaturas({
    code: 'PGRST204',
    message: "Could not find the 'show_signers' column of "
      + "'signature_templates' in the schema cache",
  }), true, 'coluna nova da 0074 ausente declara migration');
  assert.equal(assinaturas.isMissingAssinaturas({
    code: 'PGRST204',
    message: "Could not find the 'downloaded_at' column of "
      + "'signature_participants' in the schema cache",
  }), true, 'coluna nova da 0080 ausente declara migration');
  assert.ok(assinaturas.MISSING_ASSINATURAS.includes('0082'));
  assert.ok(assinaturas.MISSING_ASSINATURAS.includes('0095'));
});

check('0082: criador baixa assinados com trilha, sem comandar', () => {
  const migration = texto(
    'supabase/migrations/0082_assinaturas_criador_le_assinados.sql');
  assert.match(migration, /signature_is_creator/);
  assert.match(migration, /signature_log_signed_download/);
  assert.match(migration, /assinado_baixado/);
  assert.ok(!/create or replace function public\.signature_can_manage_campaign/
    .test(migration), 'comando da coleta nao muda');
  const baseline = texto('supabase/baseline/0000_baseline.sql');
  assert.ok(baseline.includes(
    '-- 0082_assinaturas_criador_le_assinados.sql (anexada a baseline)'));
  const tela = texto('components/modules/assinaturas.tsx');
  assert.match(tela, /signature_log_signed_download/);
  assert.match(tela, /canManageThis/);
  assert.ok(tela.includes("setPeopleFilter('todos')"),
    'lista de pessoas abre em Todos, assinado visivel');
});

console.log(`test-assinaturas: ${passed} verificações ok`);
