// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Contacts
import Foundation

@main
struct PickedContactMapperJsonCheck {
    static func main() throws {
        let contact = CNMutableContact()
        contact.givenName = "Ada"
        contact.familyName = "Lovelace"
        contact.phoneNumbers = [
            CNLabeledValue(
                label: CNLabelPhoneNumberMobile,
                value: CNPhoneNumber(stringValue: "+1 202 555 0100")
            ),
        ]
        contact.emailAddresses = [
            CNLabeledValue(label: CNLabelWork, value: "ada@example.com" as NSString),
        ]

        let home = CNMutablePostalAddress()
        home.street = "1 Main St"
        home.city = "Town"
        home.state = "CA"
        home.postalCode = "90210"
        home.country = "United States"
        home.isoCountryCode = "us"
        let shipping = CNMutablePostalAddress()
        shipping.street = "2 Dock Rd"
        shipping.city = "Port"
        shipping.state = "ON"
        shipping.postalCode = "K1A 0B1"
        shipping.country = "Canada"
        shipping.isoCountryCode = "ca"
        contact.postalAddresses = [
            CNLabeledValue(label: CNLabelHome, value: home.copy() as! CNPostalAddress),
            CNLabeledValue(label: "Shipping", value: shipping.copy() as! CNPostalAddress),
        ]
        contact.urlAddresses = [
            CNLabeledValue(label: CNLabelURLAddressHomePage, value: "https://example.com" as NSString),
        ]
        contact.birthday = DateComponents(month: 4, day: 12)

        let record = PickedContactMapper.record(from: contact, isKeyAvailable: contact.isKeyAvailable)
        let data = try JSONSerialization.data(withJSONObject: record, options: [.sortedKeys])
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data("\n".utf8))
    }
}
