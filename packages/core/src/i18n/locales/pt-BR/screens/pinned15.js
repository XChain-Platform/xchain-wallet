// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.PreflightPanel.partialBatchApproval': 'A rede aceitou esta transação, mas NÃO confirmou todos os comandos nela ({accepted} de {total} confirmados). Os demais não têm aprovação da rede.',
    'screen.PreflightPanel.networkVerdictUnavailable': 'Não foi possível obter uma decisão da rede, então apenas as verificações locais foram executadas. Isso não é uma aprovação da rede.',
    'screen.PreflightPanel.commandUnjudged': 'A rede não avaliou este comando, então apenas as verificações locais o abrangem. Isso não é uma aprovação da rede para ele.',
    'screen.PreflightPanel.oracleFeesUnverified': 'Este lote deve taxas de uso do oráculo, e a verificação preliminar não consegue confirmar se elas estão cobertas. Confirme os valores abaixo antes de assinar.',
    'screen.issueTokenForm.initialMintExceedsSupply': 'A cunhagem inicial não pode ser maior que o fornecimento máximo.',
    'screen.issueTokenForm.maxMintAddressBelowTransaction': 'A cunhagem máxima por endereço não pode ser menor que a cunhagem máxima por transação.',
    'screen.issueTokenForm.invalidOwnershipAddress': 'O endereço de transferência de propriedade não é válido para a rede ativa.',
    'screen.issueTokenForm.invalidInitialMintDestination': 'O destino da cunhagem inicial não é válido para a rede ativa.',
    'screen.issueTokenForm.parentOwnershipUnconfirmed': 'Não foi possível confirmar que {parent} é um token desta carteira. Confira o ticker e a conexão e tente novamente.',
    'screen.issueTokenForm.parentNotOwned': 'Esta carteira não possui {parent}. Um subtoken só pode ser criado pelo proprietário do token pai.',
    'screen.BridgeMoveForm.loadAddressesError': 'Não foi possível carregar seus endereços. Tente novamente.',
    'screen.BridgeMoveForm.destinationUnsupported': 'Este token não pode ser movido para a rede de destino selecionada.',
    'screen.BridgeMoveForm.sourceBalanceError': 'Você tem {balance} {token} no endereço de origem. Uma movimentação pela ponte não pode ser financiada parcialmente: reduza o valor ou mova outro token.',
    'screen.BridgeMoveForm.noRequiredDestinationAddress': 'Esta carteira ainda não tem um endereço na rede de destino necessária. Use Receber para criar um primeiro: esta cópia transferida pela ponte só pode voltar para a rede de origem, e a liberação não pode ser redirecionada depois de aplicada.',
    'screen.BridgeMoveForm.noOtherNetworkAddress': 'Você ainda não tem um endereço em outra rede. Use Receber para criar um primeiro: uma transferência pela ponte credita um endereço que você controla, e o crédito não pode ser redirecionado depois de aplicado.',
    'screen.BridgeMoveForm.destinationNetworkHelp': 'A rede que recebe o token. Ele é creditado no endereço de recebimento abaixo, que você controla, e o crédito não pode ser redirecionado depois de aplicado.',
    'screen.MessagingInbox.partialLoadWarningOne': 'Não foi possível carregar as mensagens de {count} endereço porque o serviço de rede não respondeu. Tente novamente.',
    'screen.MessagingInbox.partialLoadWarningMany': 'Não foi possível carregar as mensagens de {count} endereços porque o serviço de rede não respondeu. Tente novamente.',
    'screen.MessagingInbox.searchMessages': 'Pesquisar mensagens',
    'screen.MessagingInbox.replyInputLabel': 'Responda e pressione Enter para enviar',
    'screen.MessagingInbox.decryptionFailed': '🔒 Não foi possível descriptografar esta mensagem criptografada. Ela pode estar danificada ou endereçada a outra chave.',
};

export default messages;
