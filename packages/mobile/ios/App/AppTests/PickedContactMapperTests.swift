// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Contacts
import XCTest
@testable import App

private final class PickedContactFixture: CNMutableContact {
    override var thumbnailImageData: Data? { imageData }
}

final class PickedContactMapperTests: XCTestCase {
    func testMapsEveryAvailablePickedContactField() throws {
        let record = PickedContactMapper.record(from: fixture()) { _ in true }

        XCTAssertEqual(record["name"] as? String, "Ada Lovelace")
        XCTAssertEqual(
            try XCTUnwrap(record["phones"] as? [[String: String]]),
            [["label": CNLabelPhoneNumberMobile, "value": "+1 555 0100"]]
        )
        XCTAssertEqual(
            try XCTUnwrap(record["emails"] as? [[String: String]]),
            [["label": CNLabelHome, "value": "ada@example.test"]]
        )
        XCTAssertEqual(
            try XCTUnwrap(record["postalAddresses"] as? [[String: String]]),
            [[
                "label": CNLabelWork,
                "street": "1 Analytical Engine Way",
                "extended": "Suite 2",
                "locality": "London",
                "region": "Greater London",
                "postalCode": "SW1A 1AA",
                "country": "United Kingdom",
                "countryCode": "GB",
            ]]
        )
        XCTAssertEqual(
            try XCTUnwrap(record["urls"] as? [[String: String]]),
            [["label": CNLabelURLAddressHomePage, "value": "https://example.test"]]
        )
        XCTAssertEqual(record["birthday"] as? [String: Int], ["year": 1815, "month": 12, "day": 10])
        XCTAssertEqual(
            try XCTUnwrap(record["image"] as? [String: String]),
            ["type": "image/jpeg", "base64": Data([0xff, 0xd8, 0xff, 0xd9]).base64EncodedString()]
        )
    }

    func testReadsOnlyKeysAllowedByThePredicate() throws {
        let contact = fixture()
        let cases: [(String, (String) -> Bool, (String, Any) -> Void)] = [
            (CNContactGivenNameKey, { $0 != CNContactGivenNameKey }, { XCTAssertEqual($1 as? String, "Lovelace") }),
            (CNContactFamilyNameKey, { $0 != CNContactFamilyNameKey }, { XCTAssertEqual($1 as? String, "Ada") }),
            (CNContactPhoneNumbersKey, { $0 != CNContactPhoneNumbersKey }, { XCTAssertTrue(($1 as? [Any])?.isEmpty == true) }),
            (CNContactEmailAddressesKey, { $0 != CNContactEmailAddressesKey }, { XCTAssertTrue(($1 as? [Any])?.isEmpty == true) }),
            (CNContactPostalAddressesKey, { $0 != CNContactPostalAddressesKey }, { XCTAssertTrue(($1 as? [Any])?.isEmpty == true) }),
            (CNContactUrlAddressesKey, { $0 != CNContactUrlAddressesKey }, { XCTAssertTrue(($1 as? [Any])?.isEmpty == true) }),
            (CNContactBirthdayKey, { $0 != CNContactBirthdayKey }, { XCTAssertTrue($1 is NSNull) }),
            (CNContactThumbnailImageDataKey, { $0 != CNContactThumbnailImageDataKey }, { XCTAssertTrue($1 is NSNull) }),
        ]

        for (key, predicate, assertValue) in cases {
            let record = PickedContactMapper.record(from: contact, isKeyAvailable: predicate)
            let outputKey = outputKey(for: key)
            assertValue(outputKey, try XCTUnwrap(record[outputKey]))
        }
    }

    func testMapsBirthdayWithoutInventingAYear() {
        let contact = fixture()
        contact.birthday = DateComponents(month: 4, day: 12)

        let record = PickedContactMapper.record(from: contact) { _ in true }

        XCTAssertEqual(record["birthday"] as? [String: Int], ["month": 4, "day": 12])
    }

    private func outputKey(for key: String) -> String {
        switch key {
        case CNContactGivenNameKey, CNContactFamilyNameKey: return "name"
        case CNContactPhoneNumbersKey: return "phones"
        case CNContactEmailAddressesKey: return "emails"
        case CNContactPostalAddressesKey: return "postalAddresses"
        case CNContactUrlAddressesKey: return "urls"
        case CNContactBirthdayKey: return "birthday"
        default: return "image"
        }
    }

    private func fixture() -> CNMutableContact {
        let contact = PickedContactFixture()
        contact.givenName = "Ada"
        contact.familyName = "Lovelace"
        contact.phoneNumbers = [CNLabeledValue(label: CNLabelPhoneNumberMobile, value: CNPhoneNumber(stringValue: "+1 555 0100"))]
        contact.emailAddresses = [CNLabeledValue(label: CNLabelHome, value: "ada@example.test" as NSString)]

        let address = CNMutablePostalAddress()
        address.street = "1 Analytical Engine Way"
        address.subLocality = "Suite 2"
        address.city = "London"
        address.state = "Greater London"
        address.postalCode = "SW1A 1AA"
        address.country = "United Kingdom"
        address.isoCountryCode = "GB"
        contact.postalAddresses = [CNLabeledValue(label: CNLabelWork, value: address)]
        contact.urlAddresses = [CNLabeledValue(label: CNLabelURLAddressHomePage, value: "https://example.test" as NSString)]
        contact.birthday = DateComponents(year: 1815, month: 12, day: 10)
        contact.imageData = Data([0xff, 0xd8, 0xff, 0xd9])
        return contact
    }
}
