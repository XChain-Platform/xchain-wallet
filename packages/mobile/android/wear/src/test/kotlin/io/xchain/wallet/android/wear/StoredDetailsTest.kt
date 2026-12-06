// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import io.xchain.wallet.android.wear.data.Detail
import io.xchain.wallet.android.wear.data.StoredDetails
import kotlinx.serialization.json.Json
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class StoredDetailsTest {
    @get:Rule
    val temporaryFolder = TemporaryFolder()

    @Test
    fun readsValidDetailsByFileNameAndSkipsUndecodableFiles() {
        val fixture = checkNotNull(javaClass.classLoader?.getResource("detail-native.json")).readText()
        val details = temporaryFolder.newFolder("watch", "details")
        details.resolve("bitcoin-mainnet:T01").writeText(fixture)
        details.resolve("invalid").writeText("not json")

        val stored = StoredDetails.read(temporaryFolder.root)

        assertEquals(setOf("bitcoin-mainnet:T01"), stored.keys)
        assertEquals(Json.decodeFromString<Detail>(fixture), stored["bitcoin-mainnet:T01"])
    }

    @Test
    fun missingDirectoryIsEmpty() {
        assertEquals(emptyMap<String, Detail>(), StoredDetails.read(temporaryFolder.root))
    }

    @Test
    fun readsArtworkByHash() {
        val hash = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
        val bytes = byteArrayOf(1, 2, 3)
        temporaryFolder.newFolder("watch", "images").resolve(hash).writeBytes(bytes)
        val artwork = StoredDetails.artwork(temporaryFolder.root)

        assertNull(artwork("unknown"))
        assertArrayEquals(bytes, artwork(hash))
    }

    @Test
    fun savingDetailAdvancesObservableRevision() {
        val before = StoredDetails.revision.value
        val fixture = checkNotNull(javaClass.classLoader?.getResource("detail-native.json")).readBytes()

        val saved = StoredDetails.save(temporaryFolder.root, "bitcoin-mainnet:T01", fixture)

        assertEquals(true, saved)
        assertEquals(before + 1, StoredDetails.revision.value)
        assertEquals(setOf("bitcoin-mainnet:T01"), StoredDetails.read(temporaryFolder.root).keys)
    }
}
