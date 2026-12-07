// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'actionWarnings.title': 'Antes de aprovar',
    'actionWarnings.noUndo.title': 'Não é possível desfazer esta ação',
    'actionWarnings.listTransfer.newOwnerOnly': 'A partir deste bloco, somente o novo proprietário controla esta lista.',
    'actionWarnings.listShare.title': 'O compartilhamento é permanente',
    'actionWarnings.listShare.permanent': 'Não é possível deixar de compartilhar.',
    'actionWarnings.tokenTransfer.newOwnerOnly': 'Após a confirmação, somente o novo proprietário poderá administrar este token.',
    'actionWarnings.tokenLock.permanent': 'Uma configuração bloqueada nunca mais poderá ser alterada.',
    'actionWarnings.destroy.permanent': 'Os tokens destruídos são queimados para sempre.',
    'actionWarnings.addressLock.title': 'Este endereço será bloqueado',
    'actionWarnings.addressLock.noEarlyWake': 'Nada pode remover o bloqueio antes do bloco de retomada.',
    'actionWarnings.tokenPause.title': 'Esta ação pausa o token',
    'actionWarnings.tokenPause.transfersRejected': 'Novas ações da XChain com este token serão rejeitadas até o bloco de retomada.',
    'actionWarnings.sweep.everythingMoves': 'Tudo nas categorias selecionadas será transferido, inclusive itens que não apareceram na prévia.',
    'actionWarnings.controllerBind.title': 'Um contrato controlará este endereço',
    'actionWarnings.controllerBind.gates': 'Ele poderá vetar ou controlar as ações deste endereço para a classe vinculada.',
    'actionWarnings.controllerUnbind.title': 'A política continuará valendo por enquanto',
    'actionWarnings.controllerUnbind.cooldown': 'A política do controlador continuará em vigor até o fim do período de espera.',
    'actionWarnings.dispenserClose.title': 'O fechamento leva uma hora',
    'actionWarnings.dispenserClose.escrowReturns': 'O saldo restante em custódia retorna ao proprietário após o período de fechamento de 1 hora.',
    'actionWarnings.delegationClear.title': 'Seu delegado deixará de votar',
    'actionWarnings.delegationClear.stops': 'Após a confirmação, seu delegado não votará mais com o peso dos seus tokens.',
    'actionWarnings.callback.recallsAll': 'Esta ação recolhe todas as unidades de todos os detentores conforme os termos de recolhimento.',
    'actionWarnings.marketCreate.title': 'Os termos do mercado são definitivos',
    'actionWarnings.marketCreate.oracleDuty': 'Você é o oráculo: resolva ou cancele o mercado, ou os participantes serão reembolsados conforme seu registro.',
    'actionWarnings.marketResolve.paysOut': 'Quem apoia este resultado divide o total, e todas as outras pessoas perdem sua posição.',
    'actionWarnings.marketCancel.refundsAll': 'Todas as posições abertas são reembolsadas integralmente e o mercado é encerrado.',
    'actionWarnings.bridgeMove.noUndo': 'Não é possível redirecionar depois que a ação for aplicada. Confira o endereço e a blockchain.',
    'actionWarnings.orderCancel.title': 'O cancelamento fecha a ordem',
    'actionWarnings.orderCancel.closes': 'Qualquer lado em custódia retorna para você.',
    'actionWarnings.swapCancel.title': 'O cancelamento fecha a oferta de troca',
    'actionWarnings.swapCancel.closes': 'O lado em custódia retorna para você.',
};

export default messages;
