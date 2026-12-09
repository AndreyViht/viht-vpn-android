package com.pingwin.vpn

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.IOException
import java.util.UUID

/** Best effort, fixed first-party destination. Never touches the order state or exposes credentials. */
internal object AndroidPaymentTelemetry {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val idPattern = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
    private val events = setOf("opened", "tariff_selected", "pay_pressed", "closed", "checkout_failed",
        "handoff_sent", "handoff_failed", "returned")
    private val reasons = setOf("tariffs_failed", "invalid_email", "checkout_unavailable", "checkout_error",
        "invalid_checkout", "price_changed", "handoff_unavailable", "handoff_failed",
        "form_load_error", "form_http_error", "form_load_timeout", "browser_unavailable", "bank_app_unavailable")
    fun validAttempt(id: String) = idPattern.matches(id)

    fun clean(value: JSONObject): JSONObject? {
        val attempt = value.optString("attempt_id")
        val eventId = value.optString("event_id")
        val event = value.optString("event")
        if (!validAttempt(attempt) || !validAttempt(eventId) || event !in events) return null
        return JSONObject().put("attempt_id", attempt).put("event_id", eventId)
            .put("event", event).put("channel", "android").apply {
                val kind = value.optString("kind")
                if (kind == "subscription" || kind == "slots" || kind == "custom") put("kind", kind)
                for ((key, max) in listOf("price" to 100000, "days" to 3660)) {
                    val number = value.opt(key) as? Number ?: continue
                    val n = number.toInt()
                    if (n in 1..max && n.toDouble() == number.toDouble()) put(key, n)
                }
                val reason = value.optString("reason")
                if (reason in reasons) put("reason", reason)
            }
    }

    fun report(context: Context, value: JSONObject, epoch: Long) {
        val safe = clean(value) ?: return
        val app = context.applicationContext
        scope.launch {
            repeat(2) { number ->
                if (epoch != AndroidSessionStore.sessionEpoch()) return@launch
                try {
                    val access = AndroidSessionStore.getToken(app)
                    if (epoch != AndroidSessionStore.sessionEpoch() || access.startsWith("vg_")) return@launch
                    val response = VihtHttp.request("https://anviht.ru/api/platega/telemetry", "POST",
                        mapOf("Authorization" to "Bearer $access", "Accept" to "application/json",
                            "User-Agent" to "VihtVPN-Android/" + BuildConfig.VERSION_NAME),
                        safe.toString(), readTimeoutMs = 4000)
                    if (response.status !in 500..599) return@launch
                } catch (e: CancellationException) {
                    throw e
                } catch (_: IOException) {
                    // Same id on reconnect, so a response lost after insert cannot duplicate events.
                } catch (_: Exception) {
                    return@launch
                }
                if (number == 0) delay(1000)
            }
        }
    }

    fun showEvent(context: Context, attempt: String, epoch: Long, event: String, reason: String? = null) {
        if (!validAttempt(attempt) || epoch < 0) return
        report(context, JSONObject().put("attempt_id", attempt)
            .put("event_id", UUID.randomUUID().toString()).put("event", event).put("reason", reason), epoch)
    }
}
