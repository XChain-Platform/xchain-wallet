// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned03.cannotEditOutsideOwner': 'La lista #{oldIndex} pertenece a {owner}, que no es una dirección de esta cartera. Esta cartera no puede editarla.',
    'screen.pinned03.cannotShareOutsideOwner': 'Esta lista pertenece a una dirección que no está en esta cartera, por lo que la cartera no puede compartirla.',
    'screen.pinned03.editPublished': 'Edición publicada',
    'screen.pinned03.forkCopyHelp': 'Introduce un {itemKindState, select, list {índice de lista de origen} token {token} other {dirección}} por línea. No eres propietario de la lista #{oldIndex}, por lo que la bifurcación es una lista nueva con estos miembros, cuya propietaria es tu dirección de origen; la lista #{oldIndex} no cambia.{addressNotice, select, yes { Las direcciones añadidas se convierten en datos públicos permanentes en la cadena cuando se publica la bifurcación, igual que al crear una lista nueva.} other {}}',
    'screen.pinned03.items': 'Elementos',
    'screen.pinned03.invalidMemoCharacters': 'La nota no puede contener los caracteres | ni ;.',
    'screen.pinned03.loading': 'Cargando…',
    'screen.pinned03.notActiveNetwork': 'No pertenece a la red activa.',
    'screen.pinned03.notOnList': 'No está en la lista #{oldIndex}, por lo que no se puede eliminar: {items}.',
    'screen.pinned03.notSelectedNetwork': 'No pertenece a la red seleccionada.',
    'screen.pinned03.publishEdit': 'Publicar edición',
    'screen.pinned03.reconcileBlocked': 'La lista publicada contiene {count, plural, one {1 dirección} other {# direcciones}} que no enviaste: {addresses}. Este airdrop {count, plural, one {le pagaría} other {les pagaría}}, por lo que se ha bloqueado la firma. Inicia otro airdrop para publicar una lista corregida o elige una lista que hayas comprobado en Lista existente.',
    'screen.pinned03.removalUnsupported': 'Esta lista guarda esa dirección en un formato que las reglas actuales de la red no permiten eliminar. Si firmas ahora, pagarías una comisión sin cambiar la lista.',
    'screen.pinned03.repointInactiveWarning': 'La lista #{oldIndex} seguirá activa en todos los lugares donde se utilice hasta que redirijas cada consumidor manualmente. La cartera no puede confirmar si ya se ha hecho, por lo que este aviso se muestra independientemente de lo que hagas a continuación.',
    'screen.pinned03.repointUnknownWarning': 'A menos que la resolución de ediciones de listas esté activa en esta red, la lista #{oldIndex} seguirá activa en todos los lugares donde se utilice hasta que redirijas cada consumidor manualmente.',
    'screen.pinned03.reviewListEdit': 'Revisar edición de lista',
    'screen.pinned03.reviewRemove': 'Revisar eliminación',
    'screen.pinned03.semicolonNotAllowed': 'No puede contener el carácter ;.',
    'screen.pinned03.shareOutsideOwner': 'El propietario actual, {owner}, no es una dirección de esta cartera. La red rechazará una compartición firmada por otra dirección, por lo que esta cartera no puede compartir la lista.',
    'screen.pinned03.singleHyphenNotAllowed': 'No se permite un único guion -.',
    'screen.pinned03.transferOutsideOwner': 'El propietario actual, {owner}, no es una dirección de esta cartera. La red rechazará una transferencia firmada por otra dirección, por lo que esta cartera no puede transferir la lista.',
    'screen.pinned03.unionListCannotCount': 'Combina otras listas, que esta cartera no puede contar.',
    'screen.pinned03.unionListUnsupported': 'Esta lista combina otras listas, por lo que esta cartera no puede contar sus destinatarios. Elige una lista simple de direcciones o tokens.',
    'screen.pinned03.waitingForFork': 'Esperando a que se indexe la bifurcación',
};

export default messages;
