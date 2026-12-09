// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../store.js';

const messages = {
    'contacts.profile.kind.postal': 'Postal address',
    'contacts.profile.kind.birthday': 'Birthday',
    'contacts.profile.label.mobile': 'Mobile',
    'contacts.profile.label.home': 'Home',
    'contacts.profile.label.work': 'Work',
    'contacts.profile.label.shipping': 'Shipping',
    'contacts.profile.label.billing': 'Billing',
    'contacts.profile.label.other': 'Other',
    'contacts.profile.postal.recipient': 'Recipient',
    'contacts.profile.postal.street': 'Street',
    'contacts.profile.postal.extended': 'Apartment, suite or floor',
    'contacts.profile.postal.locality': 'City',
    'contacts.profile.postal.region': 'State or region',
    'contacts.profile.postal.postalCode': 'Postal code',
    'contacts.profile.postal.country': 'Country',
    'contacts.profile.birthday.day': 'Day',
    'contacts.profile.birthday.month': 'Month',
    'contacts.profile.birthday.year': 'Year',
    'contacts.profile.help.website': 'Enter the website address for this contact.',
    'contacts.profile.help.birthdayDay': 'Choose the day on which the contact was born.',
    'contacts.profile.help.birthdayMonth': 'Choose the month in which the contact was born.',
    'contacts.profile.help.birthdayYear': 'Enter the year in which the contact was born, or leave it empty.',
    'contacts.profile.help.postalType': 'Choose how this postal address is categorized.',
    'contacts.profile.help.postalLine': 'Enter this part of the postal address for this contact.',
    'contacts.profile.help.postalCountry': 'Choose the country for this postal address.',
    'contacts.profile.help.valueType': 'Choose how this phone number or email address is categorized.',
    'contacts.profile.help.value': 'Enter the phone number or email address for this contact.',
    'contacts.profile.addField': 'Add Field',
    'contacts.profile.addFieldHelp':
        'Adds a phone, email, postal address, website or birthday. Each one can be removed again.',
    'contacts.profile.remove':
        'Remove {kind, select, phone {phone} email {email} postal {postal address} website {website} birthday {birthday} other {field}}',
    'contacts.profile.error.phone': 'Enter a phone number with at least 3 digits.',
    'contacts.profile.error.email': 'Enter an email address like name@example.com.',
    'contacts.profile.error.website': 'Enter a web address that starts with http:// or https://.',
    'contacts.profile.error.birthday': 'Pick a day and month that exist.',
    'contacts.profile.error.postalEmpty': 'Fill in at least one line of this postal address.',
    'contacts.profile.error.tooLong': 'Keep this to {max, number} characters.',
    'contacts.profile.error.needsDetail': 'Add an address or a contact detail.',
    'contacts.profile.view.contactInfo': 'Contact info',
    'contacts.profile.editLine': 'Change the name, icon, notes and contact info',
    'contacts.exportCard.action': 'Export contact card',
    'contacts.exportCard.actionLine': 'Save this contact as a vCard file',
    'contacts.exportCard.title': 'Export Contact Card',
    'contacts.exportCard.includeCrypto': 'Include crypto addresses',
    'contacts.exportCard.includeCryptoLine': 'Other apps ignore them; this wallet reads them back',
    'contacts.exportCard.notEncrypted':
        "This file isn't encrypted. Anyone who opens it can read every field in it.",
    'contacts.settings.vcardFile': 'vCard file',
    'contacts.settings.csvAddressesOnly':
        'CSV holds names and crypto addresses only. Choose vCard or JSON to keep phones, emails and postal addresses.',
    'contacts.settings.exportRowLine': 'As JSON, CSV or vCard',
    'contacts.settings.importRowLine': 'JSON, CSV or vCard file',
    'contacts.import.title': 'Review Import',
    'contacts.import.summary':
        '{found, plural, one {# contact} other {# contacts}} found: {added, number} new, {merged, number} to merge, {saved, number} already saved.',
    'contacts.import.fields':
        '{kept, plural, one {# field} other {# fields}} kept, {dropped, number} dropped.',
    'contacts.import.status.new': 'New',
    'contacts.import.status.merge': 'Merge',
    'contacts.import.status.duplicate': 'Duplicate',
    'contacts.import.include': 'Import this contact',
    'contacts.import.mergeInto': 'Merge into {name}',
    'contacts.import.keepBoth': 'Keep both',
    'contacts.import.addsAddress': 'Adds address',
    'contacts.import.addsFields': 'Adds {count, plural, one {# field} other {# fields}}',
    'contacts.import.photos': 'Contact photos',
    'contacts.import.photosLine': 'Keep the photo each contact carries',
    'contacts.import.submit': 'Import Contacts',
    'contacts.import.done': '{count, plural, one {# contact} other {# contacts}} imported.',
    'contacts.import.couldNotSave':
        "{count, plural, one {# contact} other {# contacts}} couldn't be saved.",
    'contacts.import.tooMany':
        'This file holds more than {max, number} contacts. Split it and import each part.',
    'contacts.import.noneFound': 'No contacts were found in this file.',
    'contacts.import.refused':
        "{count, plural, one {# card} other {# cards}} couldn't be read.",
    'contacts.import.unreadable': "This contact couldn't be read.",
    'contacts.picker.open': 'Choose from phone contacts',
};

addEnglish(messages);

export default messages;
