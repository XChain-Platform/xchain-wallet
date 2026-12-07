// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import XCTest
@testable import WatchApp

final class WatchContractChangeTests: XCTestCase {
    func testDecodesOptionalRowAndTotalChanges() throws {
        let row = try decode(
            """
            {
              "id":"bitcoin-mainnet:BTC","chainId":"bitcoin-mainnet","tick":"BTC",
              "displayName":"Bitcoin","amountText":"0.50 BTC","fiatText":"$20,000.00",
              "changeText":"+4.75%","up":true,"noPrice":false,"pendingText":"",
              "unavailable":false,"iconHash":"","tickerColor":"#F7931A","hasDetail":true
            }
            """,
            as: SnapshotRow.self
        )
        let totals = try decode(
            """
            {"fiatText":"$20,000.00","unitsText":"Balances","changeText":"-2.10%","up":false}
            """,
            as: SnapshotTotals.self
        )

        XCTAssertEqual(row.changeText, "+4.75%")
        XCTAssertEqual(row.up, true)
        XCTAssertEqual(totals.changeText, "-2.10%")
        XCTAssertEqual(totals.up, false)
    }

    func testDecodesOlderContractWithoutChanges() throws {
        let row = try decode(
            """
            {
              "id":"bitcoin-mainnet:BTC","chainId":"bitcoin-mainnet","tick":"BTC",
              "displayName":"Bitcoin","amountText":"0.50 BTC","fiatText":"$20,000.00",
              "noPrice":false,"pendingText":"","unavailable":false,"iconHash":"",
              "tickerColor":"#F7931A","hasDetail":true
            }
            """,
            as: SnapshotRow.self
        )
        let totals = try decode(
            """
            {"fiatText":"$20,000.00","unitsText":"Balances"}
            """,
            as: SnapshotTotals.self
        )

        XCTAssertNil(row.changeText)
        XCTAssertNil(row.up)
        XCTAssertNil(totals.changeText)
        XCTAssertNil(totals.up)
    }

    private func decode<Value: Decodable>(_ json: String, as type: Value.Type) throws -> Value {
        try JSONDecoder().decode(type, from: Data(json.utf8))
    }
}
