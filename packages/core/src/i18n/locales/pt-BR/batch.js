// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'batch.transactionsLabel': 'Transações',
    'batch.transactionNumber': 'Transação {number}',
    'batch.changeSource': 'Alterar a rede e o endereço de origem da transação {number}',
    'batch.actionsOf': 'Ações na transação {number}',
    'batch.actionCount': '{count, plural, one {# ação} other {# ações}}',
    'batch.feeWord': 'taxa',
    'batch.fromOn': 'Origem, em {network}',
    'batch.addAction': 'Adicionar ação',
    'batch.addActionDesc': 'Outra etapa nesta mesma transação',
    'batch.removeAction': 'Remover ação',
    'batch.removeActionDesc': 'Retirar esta etapa da transação',
    'batch.removeTransaction': 'Remover transação',
    'batch.removeTransactionDesc': 'Descartar a transação {number} e suas {actions}',
    'batch.addTransaction': 'Adicionar transação',
    'batch.addTransactionDesc': 'Outra rede ou outro endereço em uma rede',
    'batch.review': '{count, plural, one {Revisar # transação} other {Revisar # transações}}',
    'batch.chooseAction': 'Escolher uma ação',
    'batch.rowSupply': 'oferta de {supply}',
    'batch.editRow': 'Editar ação {number}',
    'batch.pickFrom': 'Transação {number}: escolha um endereço de origem.',
    'batch.duplicate': 'A transação {number} usa a mesma rede e o mesmo endereço de origem que a transação {first}. Adicione as ações dela ali.',
    'batch.notAtomic': 'Estas são {count} transações separadas, assinadas uma após a outra. Cada uma é confirmada de forma independente: se uma transação posterior falhar, as anteriores já terão sido concluídas.',
    'batch.networkFeeFor': 'Taxa de rede: {amount} {ticker}',
    'batch.partialSent': '{sent, plural, one {# transação foi concluída} other {# transações foram concluídas}} antes da interrupção das demais. As outras não foram enviadas.',
    'batch.allSent': '{count, plural, one {# transação enviada} other {# transações enviadas}}',
};

export default messages;
