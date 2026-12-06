// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import android.content.Context
import io.xchain.wallet.android.wear.data.SnapshotFile
import io.xchain.wallet.android.wear.data.SnapshotStore
import io.xchain.wallet.android.wear.data.WatchAge
import io.xchain.wallet.android.wear.data.WatchPrefs
import java.io.File
import java.nio.file.Files
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class SnapshotStoreTest {
    private lateinit var context: Context
    private lateinit var directory: File

    @Before
    fun setUp() {
        context = RuntimeEnvironment.getApplication()
        context.deleteSharedPreferences(WatchPrefs.PREFS_NAME)
        File(context.filesDir, SnapshotStore.DIRECTORY_NAME).deleteRecursively()
        directory = Files.createTempDirectory("snapshot-store-").toFile()
    }

    @After
    fun tearDown() {
        directory.deleteRecursively()
    }

    @Test
    fun savesLatestSnapshotAndRestoresItFromPrivateStorage() {
        val data = fixture("snapshot-empty.json")
        val store = SnapshotStore(directory)

        assertNull(store.latest)
        assertNull(store.snapshots.value)
        assertTrue(store.save(data))
        assertEquals("Daily wallet", store.latest?.get("walletName")?.jsonPrimitive?.content)
        assertEquals(store.latest, store.snapshots.value)
        assertTrue(directory.resolve(SnapshotFile.FILE_NAME).isFile)
        assertEquals(store.latest, SnapshotStore(directory).latest)
    }

    @Test
    fun computesAgeFromTheSnapshotBalanceTime() {
        val store = SnapshotStore(directory)
        assertTrue(store.save(fixture("snapshot-stale.json")))
        val balancesAt = store.latest!!.getValue("balancesAt").jsonPrimitive.content.toLong()

        val now = balancesAt + 16 * 60_000L
        assertEquals(WatchAge.of(balancesAt, now), store.age(now))
    }

    @Test
    fun keepsSnapshotDataWhenThePhoneIsLocked() {
        val store = SnapshotStore(directory)
        assertTrue(store.save(fixture("snapshot-empty.json")))
        assertTrue(store.save(fixture("snapshot-locked.json")))

        val latest = store.latest!!
        assertEquals("locked", latest.getValue("session").jsonPrimitive.content)
        assertEquals(1, latest.getValue("rows").jsonArray.size)
        assertEquals(latest, SnapshotStore(directory).latest)
    }

    @Test
    fun disabledSnapshotWipesMemoryAndDisk() {
        val store = SnapshotStore(directory)
        assertTrue(store.save(fixture("snapshot-empty.json")))

        assertTrue(store.save(fixture("snapshot-disabled.json")))
        assertNull(store.latest)
        assertNull(store.snapshots.value)
        assertFalse(directory.resolve(SnapshotFile.FILE_NAME).exists())
        assertNull(SnapshotStore(directory).latest)
    }

    @Test
    fun disabledSnapshotPersistsWatchPreferenceWithoutBalanceData() {
        val store = SnapshotStore(context)

        assertTrue(store.save(fixture("snapshot-disabled.json")))

        assertNull(SnapshotStore(context).latest)
        assertFalse(WatchPrefs(context).watchEnabled)
    }

    @Test
    fun malformedSnapshotDoesNotReplaceLatest() {
        val store = SnapshotStore(directory)
        assertTrue(store.save(fixture("snapshot-empty.json")))
        val latest = store.latest

        assertFalse(store.save("{\"session\":\"locked\"}".toByteArray()))
        assertEquals(latest, store.latest)
        assertEquals(latest, SnapshotStore(directory).latest)
    }

    @Test
    fun wipePublishesNullToTheObservable() {
        val store = SnapshotStore(directory)
        assertTrue(store.save(fixture("snapshot-empty.json")))
        assertEquals(store.latest, store.snapshots.value)

        assertTrue(store.wipe())

        assertNull(store.snapshots.value)
    }

    private fun fixture(name: String): ByteArray =
        checkNotNull(javaClass.classLoader?.getResourceAsStream(name)) { "Missing fixture $name" }
            .use { it.readBytes() }
}
