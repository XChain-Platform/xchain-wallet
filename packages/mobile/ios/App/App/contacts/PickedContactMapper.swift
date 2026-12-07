// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Contacts
import Foundation

enum PickedContactMapper {
    static func record(
        from contact: CNContact,
        isKeyAvailable: (String) -> Bool
    ) -> [String: Any] {
        var record: [String: Any] = [
            "name": formattedName(from: contact, isKeyAvailable: isKeyAvailable),
            "phones": [],
            "emails": [],
            "postalAddresses": [],
            "urls": [],
            "birthday": NSNull(),
            "image": NSNull(),
        ]

        if isKeyAvailable(CNContactPhoneNumbersKey) {
            record["phones"] = contact.phoneNumbers.map {
                ["label": $0.label ?? "", "value": $0.value.stringValue]
            }
        }
        if isKeyAvailable(CNContactEmailAddressesKey) {
            record["emails"] = contact.emailAddresses.map {
                ["label": $0.label ?? "", "value": $0.value as String]
            }
        }
        if isKeyAvailable(CNContactPostalAddressesKey) {
            record["postalAddresses"] = contact.postalAddresses.map {
                let value = $0.value
                return [
                    "label": $0.label ?? "",
                    "street": value.street,
                    "extended": value.subLocality,
                    "locality": value.city,
                    "region": value.state,
                    "postalCode": value.postalCode,
                    "country": value.country,
                    "countryCode": value.isoCountryCode,
                ]
            }
        }
        if isKeyAvailable(CNContactUrlAddressesKey) {
            record["urls"] = contact.urlAddresses.map {
                ["label": $0.label ?? "", "value": $0.value as String]
            }
        }
        if isKeyAvailable(CNContactBirthdayKey),
           let birthday = contact.birthday,
           let month = birthday.month,
           let day = birthday.day {
            var components: [String: Int] = ["month": month, "day": day]
            if let year = birthday.year { components["year"] = year }
            record["birthday"] = components
        }
        if isKeyAvailable(CNContactThumbnailImageDataKey), let data = contact.thumbnailImageData {
            record["image"] = [
                "type": "image/jpeg",
                "base64": data.base64EncodedString(),
            ]
        }

        return record
    }

    private static func formattedName(
        from contact: CNContact,
        isKeyAvailable: (String) -> Bool
    ) -> String {
        let name = CNMutableContact()
        if isKeyAvailable(CNContactGivenNameKey) { name.givenName = contact.givenName }
        if isKeyAvailable(CNContactFamilyNameKey) { name.familyName = contact.familyName }
        return CNContactFormatter.string(from: name, style: .fullName) ?? ""
    }
}
