// CalangoGPT, lógica pura e testável. OR7: a implementação vive em
// cali-base, cali-ferramentas, cali-escrita e cali-apresentacao;
// este arquivo só re-exporta. Nada aqui chama rede, lê ambiente ou
// conhece chave: provedor é servidor e chave nunca chega aqui.
// Regras inegociáveis: modo local identificado sem provedor, acesso
// no máximo o de quem pergunta, sensível de membro fora de contexto,
// ferramenta, memória e log, documento como dado não confiável e
// escrita só com prévia, confirmação e idempotência.
export * from './cali-base';
export * from './cali-ferramentas';
export * from './cali-escrita';
export * from './cali-apresentacao';
export * from './cali-cobertura';
export * from './cali-visual';
