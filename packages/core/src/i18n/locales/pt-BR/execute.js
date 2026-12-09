// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'execute.review.title': 'Revisar chamada de contrato',
    'execute.loadingAddresses': 'Carregando endereços…',
    'execute.success': 'Chamada de método transmitida.',
    'execute.contract': 'Contrato',
    'execute.contractName': 'Nome do contrato',
    'execute.title': 'Executar contrato',
    'execute.contractHelp': 'O contrato cujo método será chamado. Use o ícone de lista para escolher outro contrato.',
    'execute.pickContract': 'Escolher outro contrato',
    'execute.deposit': 'Depósito',
    'execute.tokenLabel': 'Token',
    'execute.method': 'Método',
    'execute.params': 'Argumentos',
    'execute.protocolFee': 'Taxa de protocolo',
    'execute.tokenToDeposit': 'Token a depositar',
    'execute.callContract': 'Chamar contrato',
    'execute.caller': 'De',
    'execute.callerHelp': 'O endereço que chama o contrato, paga as taxas de rede e da chamada e assina.',
    'execute.methodHelp': 'O método do contrato a chamar, entre os métodos declarados pelo contrato.',
    'execute.paramHelp': 'O argumento {name}, do tipo {type}, passado ao método.',
    'execute.methodsLoading': 'Carregando os métodos do contrato…',
    'execute.methodsLoadFailed': 'Não foi possível carregar os métodos deste contrato. Confira sua conexão e tente novamente.',
    'execute.noMethods': 'Este contrato não declara nenhum método que possa ser chamado.',
    'execute.chooseMethod': 'Escolha um método.',
    'execute.linkUnknownMethod': 'Este link indica o método {method}, mas este contrato não o declara. Escolha um método da lista.',
    'execute.linkTooManyArgs': 'Este link passa mais argumentos do que {method} aceita ({count}). Escolha um método da lista.',
    'execute.noDeposit': 'Sem depósito',
    'execute.depositTokenHelp': 'Um token opcional enviado ao contrato na mesma transação, antes da execução do método. Deixe em branco para chamar o método sem depósito.',
    'execute.depositAmount': 'Valor do depósito',
    'execute.depositHint': 'Enviado ao contrato nº {contract} na mesma transação, antes da chamada. Somente tokens da rede {chain} podem ser depositados.',
    'execute.balanceAvailable': '{amount} {tick} disponíveis',
    'execute.removeDeposit': 'Remover depósito',
    'execute.networkHelp': 'A rede na qual o contrato é executado, definida pelo contrato que você está chamando.',
};

export default messages;
