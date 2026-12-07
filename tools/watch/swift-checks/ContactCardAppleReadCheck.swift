// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Contacts
import Foundation

@main
struct ContactCardAppleReadCheck {
    private static func fail(_ name: String) -> Never {
        FileHandle.standardError.write(Data("failed: \(name)\n".utf8))
        exit(1)
    }

    private static func check(_ condition: @autoclosure () -> Bool, _ name: String) {
        guard condition() else { fail(name) }
    }

    static func main() {
        guard CommandLine.arguments.count > 1 else { fail("card file argument") }
        guard let data = try? Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])) else {
            fail("card file read")
        }
        guard let text = String(data: data, encoding: .utf8) else { fail("card text encoding") }
        check(text.contains("X-XCHAIN-ADDRESS"), "crypto address extension")
        check(text.contains("X-XCHAIN-RECIPIENT"), "recipient extension")

        let contacts: [CNContact]
        do {
            contacts = try CNContactVCardSerialization.contacts(with: data)
        } catch {
            fail("Apple vCard read")
        }
        check(contacts.count == 1, "one contact")
        let contact = contacts[0]
        check(CNContactFormatter.string(from: contact, style: .fullName) == "Ada Lovelace", "full name")
        check(contact.phoneNumbers.count == 1, "one phone")
        check(contact.phoneNumbers[0].label == CNLabelPhoneNumberMobile, "mobile phone label")
        check(contact.phoneNumbers[0].value.stringValue == "+1 202 555 0100", "mobile phone value")
        check(contact.emailAddresses.count == 1, "one email")
        check(contact.emailAddresses[0].label == CNLabelWork, "work email label")
        check(contact.emailAddresses[0].value as String == "ada@example.com", "work email value")
        check(contact.postalAddresses.count == 2, "two postal addresses")

        let home = contact.postalAddresses[0]
        check(home.label == CNLabelHome, "home address label")
        check(home.value.street == "1 Main St", "home street")
        check(home.value.city == "Town", "home city")
        check(home.value.country == "United States", "home country")
        let shipping = contact.postalAddresses[1]
        check(shipping.label == "Shipping", "shipping address label")
        check(shipping.value.street == "2 Dock Rd", "shipping street")
        check(shipping.value.city == "Port", "shipping city")
        check(shipping.value.country == "Canada", "shipping country")
        print("contact card apple read: PASS")
    }
}
