// Compatibilidade (OR7): os painéis do CalangoGPT vivem em arquivos
// próprios, um por aba, para cada aba baixar só o seu chunk. Este
// arquivo só re-exporta; código novo importa do arquivo do painel.
export { CaliMemoryPanel } from './cali-memory-panel';
export { CaliDraftsPanel } from './cali-drafts-panel';
export { CaliKnowledgePanel } from './cali-knowledge-panel';
export { CaliControlPanel } from './cali-control-panel';
