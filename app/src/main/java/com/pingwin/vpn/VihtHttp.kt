package com.pingwin.vpn

import okhttp3.MediaType.Companion.toMediaType
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.SystemClock
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL

data class HttpReply(val status: Int, val body: String)

object VihtHttp {
    // Only the first-party login API. Keep the hostname for TLS, SNI and verification.
    private val loginClient by lazy {
        okhttp3.OkHttpClient.Builder()
            .dns(object : okhttp3.Dns {
                override fun lookup(hostname: String): List<java.net.InetAddress> {
                    if (!hostname.equals("anviht.ru", true)) return okhttp3.Dns.SYSTEM.lookup(hostname)
                    val fallback = java.net.InetAddress.getByAddress(hostname, byteArrayOf(138.toByte(), 249.toByte(), 18, 74))
                    val resolved = try { okhttp3.Dns.SYSTEM.lookup(hostname) }
                        catch (_: java.net.UnknownHostException) { emptyList() }
                    return (resolved + fallback).distinct()
                }
            })
            .connectTimeout(5, java.util.concurrent.TimeUnit.SECONDS)
            .followRedirects(false).followSslRedirects(false)
            .build()
    }

    fun loginError(e: java.io.IOException): String = when {
        e is javax.net.ssl.SSLException -> "Не удалось проверить защищённое соединение с Viht."
        e is java.net.UnknownHostException -> "Сеть не нашла адрес Viht."
        e is java.io.InterruptedIOException -> "Истекло время ожидания ответа Viht."
        e.message?.contains("EPERM") == true -> "Android запретил приложению доступ к сети."
        else -> "Нет соединения с Viht. Проверьте доступ приложения к интернету."
    }

    private fun login(url: String, method: String, headers: Map<String, String>, body: String?, timeout: Int): HttpReply {
        val request = okhttp3.Request.Builder().url(url)
        headers.forEach { (k,v) -> request.header(k,v) }
        request.header("Cache-Control", "no-store")
        val payload = body?.let { text ->
            object : okhttp3.RequestBody() {
                private val bytes = text.toByteArray(Charsets.UTF_8)
                override fun contentType() = "application/json".toMediaType()
                override fun contentLength() = bytes.size.toLong()
                override fun isOneShot() = true
                override fun writeTo(sink: okio.BufferedSink) { sink.write(bytes) }
            }
        }
        val client = loginClient.newBuilder()
            .readTimeout(timeout.toLong(), java.util.concurrent.TimeUnit.MILLISECONDS)
            .callTimeout(timeout.toLong() + 10000, java.util.concurrent.TimeUnit.MILLISECONDS).build()
        client.newCall(request.method(method,payload).build()).execute().use { reply ->
            val source = reply.body?.source()
            if (source != null && source.request(4194305L)) throw java.io.IOException("Response too large")
            return HttpReply(reply.code, source?.readUtf8().orEmpty())
        }
    }

    @Volatile private var connectivity: ConnectivityManager? = null

    fun initialize(context: Context) {
        connectivity = context.applicationContext.getSystemService(ConnectivityManager::class.java)
    }

    fun request(url: String, method: String = "GET", headers: Map<String, String> = emptyMap(), body: String? = null, readTimeoutMs: Int = ServiceRequestPolicy.DEFAULT_READ_TIMEOUT_MS): HttpReply {
        val endpoint = URL(url)
        require(endpoint.protocol == "https") { "Only HTTPS service requests are allowed" }
        if (endpoint.host.equals("anviht.ru", true) && endpoint.path in setOf(
            "/api/yandex-android-session", "/api/vk-android-session", "/auth/user", "/auth/token"
        )) return login(url, method, headers, body, readTimeoutMs)
        val manager = connectivity
        if (!endpoint.host.equals("anviht.ru", ignoreCase = true) || manager == null) {
            return send(endpoint, method, headers, body, readTimeoutMs, null)
        }
        // Viht's own UID is excluded from its TUN by AppRoutingConfigurator.
        // Let Android route service traffic, including sign-in POSTs. Only try
        // another validated network for a failed read if the default didn't change.
        val initial = manager.activeNetwork
        var first = true
        try {
            return ServiceRequestPolicy.execute<Network, HttpReply>(method, readTimeoutMs,
                networks = {
                    if (first || initial == null || initial != manager.activeNetwork) {
                        first = false
                        emptyList()
                    } else {
                        val available = PhysicalNetworks.ranked(manager)
                        if (initial !in available) emptyList() else available.filter {
                            it != initial && manager.getNetworkCapabilities(it)
                                ?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
                        }.take(1)
                    }
                }, clock = SystemClock::elapsedRealtime,
            ) { network, connectTimeout, readTimeout, deadline ->
                send(endpoint, method, headers, body, readTimeout, network, connectTimeout, deadline)
            }
        } catch (failure: java.io.IOException) {
            if (failure.message?.contains("EPERM") == true) {
                throw java.io.IOException("Android запретил доступ к сети. Повторите подключение после смены сети.", failure)
            }
            throw failure
        }
    }

    private fun send(url: URL, method: String, headers: Map<String, String>, body: String?, readTimeoutMs: Int, network: Network?, connectTimeoutMs: Int = 10_000, deadline: Long? = null): HttpReply {
        require(url.protocol == "https") { "Only HTTPS service requests are allowed" }
        val connection = (network?.openConnection(url) ?: url.openConnection()) as HttpURLConnection
        return try {
            connection.requestMethod = method
            connection.connectTimeout = connectTimeoutMs
            connection.readTimeout = readTimeoutMs.coerceIn(1000, 120000)
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.setRequestProperty("Cache-Control", "no-cache")
            headers.forEach { (key, value) -> connection.setRequestProperty(key, value) }
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.use {
                val output = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (true) {
                    if (deadline != null) {
                        val remaining = deadline - SystemClock.elapsedRealtime()
                        if (remaining <= 0) throw SocketTimeoutException("Service response deadline exceeded")
                        connection.readTimeout = minOf(readTimeoutMs.toLong(), remaining).toInt().coerceAtLeast(1)
                    }
                    val count = it.read(buffer)
                    if (count < 0) break
                    check(output.size() + count <= 4 * 1024 * 1024) { "Ответ сервиса слишком большой" }
                    output.write(buffer, 0, count)
                }
                output.toString("UTF-8")
            }.orEmpty()
            HttpReply(status, response)
        } finally { connection.disconnect() }
    }
}
