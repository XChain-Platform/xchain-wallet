// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.CreatePollForm.addressHelp': 'O endereço que cria e paga por esta votação. Ele precisa ter parte do token de governança.',
    'screen.CreatePollForm.contractHelp': 'O número do contrato, exibido na página dele no explorador. Quando a votação terminar, a rede chamará este contrato com o resultado. Deixe em branco para manter a votação apenas consultiva.',
    'screen.CreatePollForm.escrowToFundCall': 'Garantia para financiar a chamada',
    'screen.CreatePollForm.extraArguments': 'Argumentos adicionais',
    'screen.CreatePollForm.optionHelp': 'Uma opção que os eleitores podem escolher. Os rótulos das opções não podem conter vírgulas.',
    'screen.CreatePollForm.optionNumber': 'Opção {number}',
    'screen.CreatePollForm.removeOptionNumber': 'Remover opção {number}',
    'screen.SignApproval.coSignActionUnreadable': 'Não foi possível ler a ação nesta solicitação de assinatura conjunta.',
    'screen.SignApproval.coSignActionUnreadableBecause': 'Não foi possível ler a ação nesta solicitação de assinatura conjunta porque {reason}.',
    'screen.SignApproval.coSignUnreadable': 'Não foi possível ler esta solicitação de assinatura conjunta.',
    'screen.SignApproval.coinPaymentUnexplainedOutput': 'Este pagamento em moeda contém uma saída que a carteira não consegue explicar com segurança.',
    'screen.SignApproval.noChainForTransaction': 'Nenhuma cadeia foi especificada. Não é possível decodificar esta transação.',
    'screen.SignApproval.signingAccountUnavailable': 'A conta de assinatura solicitada não está disponível nesta carteira.',
    'screen.SignApproval.transactionUnreadable': 'Não foi possível ler esta transação.',
    'screen.SignApproval.unreadableReason.malformed': 'os dados da ação estão malformados',
    'screen.SignApproval.unreadableReason.unknownType': 'a ação tem um tipo ou uma versão que esta carteira não reconhece',
    'screen.SignApproval.unreadableReason.unsupportedForm': 'a ação está escrita em um formato que esta carteira ainda não consegue ler',
    'screen.SignApproval.xchainActionUnreadable': 'Não foi possível ler a ação XChain nesta transação.',
    'screen.SignApproval.xchainActionUnreadableBecause': 'Não foi possível ler a ação XChain nesta transação porque {reason}.',
};

export default messages;
