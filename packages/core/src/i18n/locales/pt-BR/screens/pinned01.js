// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.ParallelComposer.actionUnavailableOnChain': 'Linha {row}: {action} não está disponível em {chain}.',
    'screen.ParallelComposer.actionUnavailableInBuild': 'Linha {row}: {action} não está disponível nesta compilação.',
    'screen.ParallelComposer.backToComposer': 'Voltar ao compositor',
    'screen.ParallelComposer.batchStepUnavailableInBuild': 'Linha {row}: uma etapa BATCH não está disponível nesta compilação.',
    'screen.ParallelComposer.noRollbackLabel': 'Sem reversão:',
    'screen.ParallelComposer.rawActionHelp': 'A ação bruta enviada por esta linha. Cada linha é uma transação independente, assinada e transmitida uma após a outra; a fila não é atômica, portanto uma falha posterior não desfaz uma transação anterior.',
    'screen.ParallelComposer.resumePartWay': 'A execução anterior parou no meio. {sent} {sent, plural, one {linha já foi transmitida e não será enviada novamente} other {linhas já foram transmitidas e não serão enviadas novamente}}. {unsent} {unsent, plural, one {linha ainda não foi enviada} other {linhas ainda não foram enviadas}}.',
    'screen.ParallelComposer.rowTitle': 'Linha {row}',
    'screen.SweepForm.invalidAddress': 'Este não é um endereço {chainName} válido. Verifique se há erros de digitação.',
    'screen.SweepForm.memoInvalidCharacters': 'O memorando não pode conter "|" nem ";".',
    'screen.SweepForm.recoverKeysFailed': 'Não foi possível recuperar as chaves de desbloqueio. Verifique sua conexão e tente novamente.',
    'screen.SweepForm.sweepDetails': 'Detalhes da varredura',
    'screen.AdvancedActionsForm.signerModeUnavailable': 'Esta carteira está no modo de assinatura, portanto a ação avançada não está disponível. Use Assinar transação para assinar uma transação não assinada de uma carteira somente para visualização. O modo da carteira aparece em Detalhes da carteira.',
};

export default messages;
