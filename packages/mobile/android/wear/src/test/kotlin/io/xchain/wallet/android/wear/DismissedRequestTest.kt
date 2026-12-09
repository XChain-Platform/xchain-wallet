package io.xchain.wallet.android.wear

import android.content.Context
import io.xchain.wallet.android.wear.data.DismissedRequest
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
class DismissedRequestTest {
    private lateinit var context: Context

    @Before
    fun clearPreferences() {
        context = RuntimeEnvironment.getApplication()
        context.deleteSharedPreferences(DismissedRequest.PREFS_NAME)
    }

    @Test
    fun requestWaitsWhenNothingHasBeenDismissed() {
        val dismissedRequest = DismissedRequest(context)

        assertTrue(dismissedRequest.isWaiting("req-01"))
        assertEquals(1, dismissedRequest.waitingCount("req-01"))
        assertNull(dismissedRequest.dismissedId)
    }

    @Test
    fun missingRequestNeverWaits() {
        val dismissedRequest = DismissedRequest(context)

        assertFalse(dismissedRequest.isWaiting(null))
        assertEquals(0, dismissedRequest.waitingCount(null))
        assertFalse(dismissedRequest.isWaiting(""))
        assertEquals(0, dismissedRequest.waitingCount(""))
    }

    @Test
    fun dismissedRequestStaysDismissedUntilANewIdArrives() {
        val dismissedRequest = DismissedRequest(context)
        dismissedRequest.dismiss("req-01")

        assertFalse(dismissedRequest.isWaiting("req-01"))
        assertEquals("req-01", DismissedRequest(context).dismissedId)
        assertTrue(dismissedRequest.isWaiting("req-02"))
        assertEquals(1, dismissedRequest.waitingCount("req-02"))
        assertEquals("req-01", dismissedRequest.dismissedId)
    }

    @Test
    fun blankDismissalLeavesStoredIdUnchanged() {
        val dismissedRequest = DismissedRequest(context)
        dismissedRequest.dismiss("req-01")
        dismissedRequest.dismiss(" ")

        assertEquals("req-01", dismissedRequest.dismissedId)
    }

    @Test
    fun companionRuleComparesRequestAndDismissedIds() {
        assertTrue(DismissedRequest.isWaiting("req-01", null))
        assertFalse(DismissedRequest.isWaiting("req-01", "req-01"))
        assertFalse(DismissedRequest.isWaiting(null, null))
        assertTrue(DismissedRequest.isWaiting("req-02", "req-01"))
    }
}
