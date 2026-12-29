// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned03.cannotEditOutsideOwner': 'A lista nº {oldIndex} pertence a {owner}, que não é um endereço desta carteira. Esta carteira não pode editá-la.',
    'screen.pinned03.cannotShareOutsideOwner': 'Esta lista pertence a um endereço que não está nesta carteira, portanto a carteira não pode compartilhá-la.',
    'screen.pinned03.editPublished': 'Edição publicada',
    'screen.pinned03.forkCopyHelp': 'Insira um {itemKindState, select, list {índice de lista de origem} token {token} other {endereço}} por linha. Você não é o proprietário da lista nº {oldIndex}, então a bifurcação será uma nova lista com esses membros, pertencente ao seu endereço de origem; a lista nº {oldIndex} não será alterada.{addressNotice, select, yes { Os endereços adicionados se tornam dados públicos permanentes na blockchain quando a bifurcação é publicada, assim como na criação de uma nova lista.} other {}}',
    'screen.pinned03.items': 'Itens',
    'screen.pinned03.invalidMemoCharacters': 'O memorando não pode conter os caracteres | nem ;.',
    'screen.pinned03.loading': 'Carregando…',
    'screen.pinned03.notActiveNetwork': 'Não pertence à rede ativa.',
    'screen.pinned03.notOnList': 'Não está na lista nº {oldIndex}, portanto não pode ser removido: {items}.',
    'screen.pinned03.notSelectedNetwork': 'Não pertence à rede selecionada.',
    'screen.pinned03.publishEdit': 'Publicar edição',
    'screen.pinned03.reconcileBlocked': 'A lista publicada contém {count, plural, one {1 endereço} other {# endereços}} que você não enviou: {addresses}. Este airdrop pagaria {count, plural, one {a ele} other {a eles}}, portanto a assinatura foi bloqueada. Inicie outro airdrop para publicar uma lista corrigida ou escolha uma lista verificada em Lista existente.',
    'screen.pinned03.removalUnsupported': 'Esta lista guarda esse endereço em um formato que as regras atuais da rede não permitem remover. Assinar agora pagaria uma taxa sem alterar a lista.',
    'screen.pinned03.repointInactiveWarning': 'A lista nº {oldIndex} permanece ativa em todos os locais em que é referenciada até que você redirecione manualmente cada consumidor. A carteira não pode confirmar se isso já foi feito, portanto este aviso é exibido independentemente do que você fizer em seguida.',
    'screen.pinned03.repointUnknownWarning': 'A menos que a resolução de edições de lista esteja ativa nesta rede, a lista nº {oldIndex} permanece ativa em todos os locais em que é referenciada até que você redirecione manualmente cada consumidor.',
    'screen.pinned03.reviewListEdit': 'Revisar edição da lista',
    'screen.pinned03.reviewRemove': 'Revisar remoção',
    'screen.pinned03.semicolonNotAllowed': 'Não pode conter o caractere ;.',
    'screen.pinned03.shareOutsideOwner': 'O proprietário atual, {owner}, não é um endereço desta carteira. A rede recusará um compartilhamento assinado por outro endereço, portanto esta carteira não pode compartilhar a lista.',
    'screen.pinned03.singleHyphenNotAllowed': 'Não é permitido usar apenas um hífen -.',
    'screen.pinned03.transferOutsideOwner': 'O proprietário atual, {owner}, não é um endereço desta carteira. A rede recusará uma transferência assinada por outro endereço, portanto esta carteira não pode transferir a lista.',
    'screen.pinned03.unionListCannotCount': 'Ela combina outras listas que esta carteira não consegue contar.',
    'screen.pinned03.unionListUnsupported': 'Esta lista combina outras listas, portanto a carteira não consegue contar seus destinatários. Escolha uma lista simples de endereços ou tokens.',
    'screen.pinned03.waitingForFork': 'Aguardando a indexação da bifurcação',
};

export default messages;
