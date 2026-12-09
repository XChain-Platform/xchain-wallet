// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'contacts.profile.kind.postal': 'Endereço postal',
    'contacts.profile.kind.birthday': 'Data de nascimento',
    'contacts.profile.label.mobile': 'Celular',
    'contacts.profile.label.home': 'Residencial',
    'contacts.profile.label.work': 'Trabalho',
    'contacts.profile.label.shipping': 'Entrega',
    'contacts.profile.label.billing': 'Cobrança',
    'contacts.profile.label.other': 'Outro',
    'contacts.profile.postal.recipient': 'Destinatário',
    'contacts.profile.postal.street': 'Rua',
    'contacts.profile.postal.extended': 'Apartamento, conjunto ou andar',
    'contacts.profile.postal.locality': 'Cidade',
    'contacts.profile.postal.region': 'Estado ou região',
    'contacts.profile.postal.postalCode': 'CEP',
    'contacts.profile.postal.country': 'País',
    'contacts.profile.birthday.day': 'Dia',
    'contacts.profile.birthday.month': 'Mês',
    'contacts.profile.birthday.year': 'Ano',
    'contacts.profile.help.website': 'Digite o endereço do site deste contato.',
    'contacts.profile.help.birthdayDay': 'Escolha o dia de nascimento deste contato.',
    'contacts.profile.help.birthdayMonth': 'Escolha o mês de nascimento deste contato.',
    'contacts.profile.help.birthdayYear': 'Digite o ano de nascimento deste contato ou deixe em branco.',
    'contacts.profile.help.postalType': 'Escolha como este endereço postal é classificado.',
    'contacts.profile.help.postalLine': 'Digite esta parte do endereço postal deste contato.',
    'contacts.profile.help.postalCountry': 'Escolha o país deste endereço postal.',
    'contacts.profile.help.valueType': 'Escolha como este telefone ou endereço de e-mail é classificado.',
    'contacts.profile.help.value': 'Digite o telefone ou endereço de e-mail deste contato.',
    'contacts.profile.addField': 'Adicionar campo',
    'contacts.profile.addFieldHelp':
        'Adiciona um telefone, e-mail, endereço postal, site ou data de nascimento. Cada item pode ser removido depois.',
    'contacts.profile.remove':
        'Remover {kind, select, phone {telefone} email {e-mail} postal {endereço postal} website {site} birthday {data de nascimento} other {campo}}',
    'contacts.profile.error.phone': 'Digite um número de telefone com pelo menos 3 dígitos.',
    'contacts.profile.error.email': 'Digite um endereço de e-mail como name@example.com.',
    'contacts.profile.error.website': 'Digite um endereço da web que comece com http:// ou https://.',
    'contacts.profile.error.birthday': 'Escolha um dia e um mês que existam.',
    'contacts.profile.error.postalEmpty': 'Preencha pelo menos uma linha deste endereço postal.',
    'contacts.profile.error.tooLong': 'Limite este campo a {max, number} caracteres.',
    'contacts.profile.error.needsDetail': 'Adicione um endereço cripto ou um dado de contato.',
    'contacts.profile.view.contactInfo': 'Informações de contato',
    'contacts.profile.editLine': 'Altere o nome, o ícone, as notas e as informações de contato',
    'contacts.exportCard.action': 'Exportar cartão de contato',
    'contacts.exportCard.actionLine': 'Salve este contato como um arquivo vCard',
    'contacts.exportCard.title': 'Exportar cartão de contato',
    'contacts.exportCard.includeCrypto': 'Incluir endereços cripto',
    'contacts.exportCard.includeCryptoLine': 'Outros aplicativos ignoram esses endereços; esta carteira os lê novamente',
    'contacts.exportCard.notEncrypted':
        'Este arquivo não é criptografado. Qualquer pessoa que o abrir poderá ler todos os campos.',
    'contacts.settings.vcardFile': 'Arquivo vCard',
    'contacts.settings.csvAddressesOnly':
        'O CSV contém apenas nomes e endereços cripto. Escolha vCard ou JSON para manter telefones, e-mails e endereços postais.',
    'contacts.settings.exportRowLine': 'Como JSON, CSV ou vCard',
    'contacts.settings.importRowLine': 'Arquivo JSON, CSV ou vCard',
    'contacts.import.title': 'Revisar importação',
    'contacts.import.summary':
        '{found, plural, one {# contato encontrado} other {# contatos encontrados}}: novos: {added, number}; para mesclar: {merged, number}; já salvos: {saved, number}.',
    'contacts.import.fields':
        '{kept, plural, one {# campo mantido} other {# campos mantidos}}, descartados: {dropped, number}.',
    'contacts.import.status.new': 'Novo',
    'contacts.import.status.merge': 'Mesclar',
    'contacts.import.status.duplicate': 'Duplicado',
    'contacts.import.include': 'Importar este contato',
    'contacts.import.mergeInto': 'Mesclar com {name}',
    'contacts.import.keepBoth': 'Manter ambos',
    'contacts.import.addsAddress': 'Adiciona endereço cripto',
    'contacts.import.addsFields': 'Adiciona {count, plural, one {# campo} other {# campos}}',
    'contacts.import.photos': 'Fotos dos contatos',
    'contacts.import.photosLine': 'Manter a foto incluída em cada contato',
    'contacts.import.submit': 'Importar contatos',
    'contacts.import.done':
        '{count, plural, one {# contato importado.} other {# contatos importados.}}',
    'contacts.import.couldNotSave':
        '{count, plural, one {Não foi possível salvar # contato.} other {Não foi possível salvar # contatos.}}',
    'contacts.import.tooMany':
        'Este arquivo contém mais de {max, number} contatos. Divida-o e importe cada parte.',
    'contacts.import.noneFound': 'Nenhum contato foi encontrado neste arquivo.',
    'contacts.import.refused':
        '{count, plural, one {Não foi possível ler # cartão.} other {Não foi possível ler # cartões.}}',
    'contacts.import.unreadable': 'Não foi possível ler este contato.',
    'contacts.picker.open': 'Escolher nos contatos do telefone',
};

export default messages;
