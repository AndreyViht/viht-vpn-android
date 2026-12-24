package com.pingwin.vpn

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import org.json.JSONArray
import org.json.JSONObject
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URLEncoder
import java.util.concurrent.atomic.AtomicLong

class AndroidVihtBridge(private val activity: MainActivity, private val webView: WebView) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val operation = AtomicLong(0)
    private val connectLock = Mutex()
    private var permission: CompletableDeferred<Boolean>? = null
    private var connectingJob: Job? = null
    private val updates = AndroidUpdateBridge(activity) { data -> emit("update-progress", data) }
    @Volatile private var closed = false
    private val preferences get() = activity.getSharedPreferences("viht_ui_settings", Context.MODE_PRIVATE)

    private fun respond(id: String, data: Any) {
        val encoded = when(data) { is JSONObject, is JSONArray -> data.toString(); is String -> JSONObject.quote(data); else -> data.toString() }
        activity.runOnUiThread {
            if (!closed && activity.isTrustedPage) webView.evaluateJavascript("window.__vihtNativeCallback?.(" + JSONObject.quote(id) + "," + encoded + ");", null)
        }
    }
    fun emit(type: String, data: JSONObject, sessionEpoch: Long? = null) {
        activity.runOnUiThread {
            if (!closed && activity.isTrustedPage && (sessionEpoch==null||sessionEpoch==AndroidSessionStore.sessionEpoch())) webView.evaluateJavascript("window.__vihtNativeEvent?.(" + JSONObject.quote(type) + "," + data.toString() + ");", null)
        }
    }
    private fun ok() = JSONObject().put("ok", true)
    private fun error(message: String) = JSONObject().put("ok", false).put("error", message)

    @JavascriptInterface fun request(id: String, method: String, arguments: String) {
        if (closed || !activity.isTrustedPage || id.length > 160 || arguments.length > 256_000) return
        val requestEpoch = AndroidSessionStore.sessionEpoch()
        scope.launch {
            try {
                val args = JSONArray(arguments)
                val result: Any = when(method) {
                    "studio" -> Studio.handle(activity,args.getString(0),args.optJSONObject(1)?:JSONObject(),updates)
                    "scanInvite" -> activity.scanInvite(args.optJSONObject(0)?.optString("purpose") ?: "guest")
                    "ackScanResult" -> {AndroidSessionStore.acknowledgeScan(activity,args.getString(0));ok()}
                    "guestInvite" -> {
                        val result=GuestInviteApi.request(activity,args.getString(0),args.getString(1))
                        if(args.getString(0)=="accept"){
                            preferences.edit().putString("provider","guest").apply()
                            emit("auth-success",JSONObject().put("token",result.getString("token")).put("originalToken",result.getString("token")).put("provider","guest"))
                            result.remove("token")
                        };result
                    }
                    "inviteQr" -> {
                        val text = args.getString(0)
                        val guestInvite = text.startsWith("https://anviht.ru/join#") && text.length < 120
                        val incyInvite = text.startsWith("incy://crypt1/") && text.length < 2048
                        val vpnetInvite = Regex("https://anviht\\.ru/api/device-invite\\?ios_token=[a-f0-9]{64}").matches(text)
                        require(guestInvite || incyInvite || vpnetInvite) { "Некорректная ссылка приглашения" }
                        val matrix=com.google.zxing.qrcode.QRCodeWriter().encode(text,com.google.zxing.BarcodeFormat.QR_CODE,600,600)
                        val bitmap=android.graphics.Bitmap.createBitmap(600,600,android.graphics.Bitmap.Config.ARGB_8888)
                        val pixels=IntArray(360000){i->if(matrix[i%600,i/600])android.graphics.Color.BLACK else android.graphics.Color.WHITE}
                        bitmap.setPixels(pixels,0,600,0,0,600,600)
                        val stream=java.io.ByteArrayOutputStream();bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,stream);bitmap.recycle()
                        ok().put("dataUrl","data:image/png;base64,"+android.util.Base64.encodeToString(stream.toByteArray(),android.util.Base64.NO_WRAP))
                    }
                    "getSystemInfo" -> JSONObject().put("platform", "android").put("deviceModel", VihtPreferences.getDeviceModel()).put("hwid", VihtPreferences.getHwid(activity)).put("manualConnectOnly", false)
                    "getAppVersion" -> BuildConfig.VERSION_NAME
                    "getVpnEngineInfo" -> {
                        val settings = JSONObject(preferences.getString("vpnSettings", "{}") ?: "{}")
                        val connected = VpnStatus.state.value == VpnConnectionState.CONNECTED
                        val xray = XrayHevRuntime.active != null
                        ok().put("engine", if (connected) XrayHevRuntime.lastEngine else "Xray 26.10.31 · резервное ядро автоматически")
                            .put("adapter", if (!connected) "Android VpnService · выбирается при подключении" else if (xray) "hev-socks5-tunnel 2.19.3" else "Android VpnService / gVisor")
                    }
                    "getAnnouncements" -> AppAnnouncements.refresh(activity,false)
                    "readAnnouncement" -> AppAnnouncements.read(activity,args.getString(0),args.getString(1))
                    "getUiSnapshot" -> ok().put("snapshot",AndroidSessionStore.uiSnapshot(activity) ?: JSONObject.NULL).put("vpn",VpnStatus.snapshot())
                    "cacheUiSnapshot" -> { AndroidSessionStore.cacheUi(activity,args.getJSONObject(0)); ok() }
                    "getInstalledApps" -> AndroidInstalledApps.list(activity)
                    "getAppIcon" -> AndroidInstalledApps.icon(activity,args.getString(0))
                    "getVpnNotificationSettings" -> ok().put("enabled",VpnNotification.enabled(activity)).put("tileAdded",preferences.getBoolean("tileAdded",false))
                    "openVpnNotificationSettings" -> { val manager=activity.getSystemService(android.app.NotificationManager::class.java); val intent=Intent(if(manager.areNotificationsEnabled()) Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS else Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,activity.packageName).putExtra(Settings.EXTRA_CHANNEL_ID,VpnNotification.CHANNEL); openIntent(intent); ok() }
                    "getVpnStatus" -> VpnStatus.snapshot()
                    "getOwnerSession" -> {
                        val options = args.optJSONObject(0) ?: JSONObject()
                        try { ok().put("token", AndroidSessionStore.getToken(activity, options.optString("rejectedToken"))) }
                        catch (failure: SessionFailure) { error(failure.message ?: "Войдите заново").put("unauthorized", failure.unauthorized) }
                    }
                    "getStoredOwnerSession" -> AndroidSessionStore.storedSession(activity)
                    "clearOwnerSession" -> { AuthCallbackServer.stop(); AndroidSessionStore.clear(activity); ok() }
                    "startNativeYandex" -> {
                        if (!BuildConfig.YANDEX_NATIVE_LOGIN) JSONObject().put("available", false)
                        else {
                            AndroidBrowserAuth.cancel(activity)
                            withContext(Dispatchers.Main) { activity.launchNativeYandex() }
                            ok().put("available", true)
                        }
                    }
                    "startNativeVk" -> {
                        AndroidBrowserAuth.cancel(activity)
                        withContext(Dispatchers.Main) { activity.launchNativeVk() }
                        ok().put("available", true)
                    }
                    "startAuthServer" -> {
                        val provider = args.getString(0)
                        AuthCallbackServer.stop()
                        val callback = AndroidBrowserAuth.start(activity.applicationContext, provider)
                        preferences.edit().putString("provider", provider).apply()
                        JSONObject().put("callbackUrl", callback)
                    }
                    "cancelAuthServer" -> { AuthCallbackServer.stop(); AndroidBrowserAuth.cancel(activity); ok() }
                    "cabinetRequest" -> AndroidCabinetApi.request(activity, args.getJSONObject(0))
                    "fetchSubscription" -> {
                        val token = args.getString(0)
                        require(token.isNotBlank() && token.length < 512) { "Не найдена подписка" }
                        val access=AndroidSessionStore.getToken(activity)
                        if(access.startsWith("vg_")){
                            val reply=VihtHttp.request("https://anviht.ru/api/cabinet-api?action=guest-config",headers=mapOf("Authorization" to "Bearer $access","x-hwid" to VihtPreferences.getHwid(activity)),readTimeoutMs=60_000)
                            val state=GuestSessionPolicy.state(reply.status,reply.body)
                            if(state.isNotBlank())AndroidSessionStore.recordGuestAccess(activity,access,state)
                            if(reply.status in 200..299)ok().put("body",reply.body) else error(runCatching{JSONObject(reply.body).optString("error")}.getOrDefault("").ifBlank{"Не удалось загрузить гостевую подписку: HTTP "+reply.status}).put("guestAccessState",state)
                        }else {
                        val url = "https://anviht.ru/api/subscription-link?format=json&token=" + URLEncoder.encode(token, "UTF-8")
                        val reply = VihtHttp.request(url, headers = mapOf("Accept" to "application/json, text/plain", "User-Agent" to "VihtVPN-Android/" + BuildConfig.VERSION_NAME,
                            "x-hwid" to VihtPreferences.getHwid(activity), "x-device-model" to VihtPreferences.getDeviceModel(), "x-device-os" to "Android", "x-app-name" to "Viht Android", "x-app-version" to BuildConfig.VERSION_NAME))
                        if (reply.status in 200..299) {
                            ok().put("body", reply.body)
                        } else {
                            val code = runCatching { JSONObject(reply.body).optString("error_code") }.getOrNull()
                            error(when (code) {
                                "device_limit" -> "Все слоты заняты. Проверьте список в разделе «Устройства»."
                                "device_deleted" -> "Телефон удалён из подписки. Восстановите его в разделе «Устройства»."
                                "device_disabled" -> "Доступ для этого телефона отключён владельцем."
                                "device_binding_expired" -> "Срок привязки истёк. Подключите устройство заново."
                                "device_subscription_inactive" -> "Срок подписки истёк."
                                else -> "Не удалось загрузить подписку: HTTP " + reply.status
                            })
                        }
                    }
                    }
                    "syncServers" -> { syncServers(args.getJSONArray(0)); ok() }
                    "vpnConnect" -> connect(args.getJSONObject(0), args.optJSONObject(1) ?: JSONObject())
                    "vpnDisconnect" -> { disconnect(); ok() }
                    "vpnUpdateSettings" -> applySettings(args.getJSONObject(0))
                    "checkVpnConnection" -> withContext(Dispatchers.IO) { VpnDiagnostics.check(activity, args.optJSONObject(0)) }
                    "vpnHaptic" -> {
                        withContext(Dispatchers.Main) { activity.window.decorView.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY) }
                        ok()
                    }
                    "pingServers" -> ping(args.getJSONArray(0))
                    "exportDebugLog" -> VpnPerformanceSnapshot.capture(activity) + "\n" + DiagnosticLogStore.entries(activity).joinToString("\n").takeLast(350000)
                    "setDesktopPreferences" -> {
                        val value = args.getJSONObject(0)
                        if(value.has("notifyNews")||value.has("autoReconnect")||value.has("sendDiagnostics")) {
                            val settings=JSONObject(preferences.getString("vpnSettings","{}") ?: "{}")
                            for(key in listOf("notifyNews","autoReconnect","sendDiagnostics"))if(value.has(key))settings.put(key,value.getBoolean(key))
                            check(preferences.edit().putString("vpnSettings",settings.toString()).commit())
                            AppAnnouncements.schedule(activity)
                        }
                        if (value.has("notifyUpdate")) { preferences.edit().putBoolean("notifyUpdate", value.getBoolean("notifyUpdate")).apply(); UpdateSettingsStore.setAutoCheckEnabled(activity, value.getBoolean("notifyUpdate")); UpdateScheduler.sync(activity) }
                        ok()
                    }
                    "getDesktopPreferences" -> JSONObject().put("notifyUpdate", preferences.getBoolean("notifyUpdate", true))
                    "getLoginItemSettings" -> JSONObject().put("openAtLogin", false).put("startMinimized", false)
                    "setLoginItemSettings" -> error("Автозапуск Windows недоступен на Android")
                    "copyText" -> { withContext(Dispatchers.Main) {
                        val value=args.getString(0); require(value.length <= 400000)
                        val clip=android.content.ClipData.newPlainText("Viht",value)
                        if (Build.VERSION.SDK_INT >= 33) clip.description.extras=android.os.PersistableBundle().apply { putBoolean(android.content.ClipDescription.EXTRA_IS_SENSITIVE,true) }
                        (activity.getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager).setPrimaryClip(clip)
                    }; ok() }
                    "addQuickTile" -> withContext(Dispatchers.Main) { activity.addQuickTile() }
                    "openBatterySettings" -> { openIntent(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + activity.packageName))); ok() }
                    "openVpnSettings" -> { openIntent(Intent(Settings.ACTION_VPN_SETTINGS)); ok() }
                    "openNotificationSettings" -> { openIntent(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)); ok() }
                    "paymentTelemetry" -> { AndroidPaymentTelemetry.report(activity, args.getJSONObject(0), requestEpoch); ok() }
                    "openPayment" -> {
                        val url = args.getString(0)
                        require(PlategaCheckout.isEntry(url)) { "Недопустимая ссылка оплаты" }
                        val attemptId = args.optString(2).takeIf(AndroidPaymentTelemetry::validAttempt).orEmpty()
                        openIntent(Intent(activity, PaymentActivity::class.java).putExtra("paymentUrl", url)
                            .putExtra("paymentLabel", args.optString(1)).putExtra("paymentAttempt", attemptId)
                            .putExtra("paymentEpoch", requestEpoch)); ok()
                    }
                    "openExternal" -> {
                        val url = Uri.parse(args.getString(0)); require(url.scheme in setOf("https", "http")) { "Недопустимая ссылка" }
                        openIntent(Intent(Intent.ACTION_VIEW, url)); ok()
                    }
                    "checkForUpdates" -> updates.check()
                    "getUpdateStatus" -> updates.status()
                    "downloadUpdate" -> updates.download(args.getJSONObject(0))
                    "applyUpdateAndRestart" -> updates.install(args.getJSONObject(0))
                    else -> error("Недоступный метод Android: " + method)
                }
                respond(id, result)
            } catch (_: CancellationException) { if (!closed) respond(id, error("Операция отменена").put("cancelled", true)) }
            catch (failure: Exception) { respond(id, error(failure.message ?: "Не удалось выполнить действие")) }
        }
    }
    private suspend fun openIntent(intent: Intent) = withContext(Dispatchers.Main) { activity.startActivity(intent) }
    fun onVpnPermissionResult(granted: Boolean) { permission?.complete(granted); permission = null }
    private suspend fun connect(server: JSONObject, settings: JSONObject): JSONObject {
        if (!connectLock.tryLock()) return error("Подключение уже выполняется")
        val epoch = operation.incrementAndGet()
        connectingJob = currentCoroutineContext()[Job]
        var serviceDispatched = false
        try {
            if (VpnStatus.state.value == VpnConnectionState.CONNECTED || VpnStatus.state.value == VpnConnectionState.CONNECTING) return error("Сначала отключите текущее VPN-подключение")
            val guestSession=AndroidSessionStore.storedSession(activity)
            if(guestSession.optString("token").startsWith("vg_")) {
                val allowed=AndroidCabinetApi.request(activity,JSONObject().put("action","profile"))
                if(DeviceAccessPolicy.denied(allowed)||!allowed.optBoolean("ok"))return error(allowed.optString("error").ifBlank{"Доступ к VPN отключён владельцем подписки"})
                val profile=allowed.optJSONObject("data")?.optJSONObject("profile")
                if(profile==null||!SubscriptionPolicy.active(profile))return error("Подписка владельца не активна")
            }
            val link = server.optString("vless_uri").ifBlank { server.optString("vlessUri") }
            require(link.isNotBlank()) { "Нет актуального ключа. Синхронизируйте подписку." }
            val profile = ConnectionProfileParser.parse(link)
            val config = VihtVpnConfig.build(profile, settings)
            check(XrayConfigBuilder.supported(config)) { "Новое ядро поддерживает VLESS, VMess, Trojan и Shadowsocks" }
            val intent = VpnService.prepare(activity)
            if (intent != null) {
                val waiting = CompletableDeferred<Boolean>(); permission = waiting
                withContext(Dispatchers.Main) { activity.launchVpnPermission(intent) }
                if (!withTimeout(60_000) { waiting.await() }) {
                    VpnStatus.fail("Разрешение на VPN не получено", false)
                    return error("Разрешение на VPN не получено")
                }
            }
            if (epoch != operation.get()) return error("Подключение отменено").put("cancelled", true)
            val id = server.getString("id")
            val saved = ConnectionStore.loadAll(activity).filterNot { it.id == id } + SavedConnection(id, server.optString("name", "Viht"), link)
            ConnectionStore.saveAll(activity, saved); ConnectionStore.select(activity, id)
            preferences.edit().putString("vpnSettings", settings.toString()).apply()
            activity.ensureNotificationPermission()
            VpnStatus.set(VpnConnectionState.CONNECTING)
            AutoVlessVpnService.start(activity, config, id)
            serviceDispatched = true
            val state = withTimeout(30_000) { VpnStatus.state.first { (it == VpnConnectionState.CONNECTED && VpnStatus.activeConnectionId.value == id) || it == VpnConnectionState.ERROR } }
            return if (state == VpnConnectionState.CONNECTED) ok() else error(VpnStatus.lastError ?: "Не удалось подключиться")
        } catch (failure: TimeoutCancellationException) {
            AutoVlessVpnService.stop(activity)
            VpnStatus.fail("Время подключения истекло. Повторите попытку.", false)
            return error("Время подключения истекло. Повторите попытку.")
        } catch (failure: CancellationException) {
            if (!serviceDispatched && epoch == operation.get()) { AutoVlessVpnService.stop(activity); VpnStatus.set(VpnConnectionState.DISCONNECTED) }
            throw failure
        } catch (failure: Exception) {
            AutoVlessVpnService.stop(activity)
            VpnStatus.fail(failure.message ?: "Не удалось запустить VPN", false)
            return error(VpnStatus.lastError ?: "Не удалось запустить VPN")
        } finally { permission = null; connectingJob = null; connectLock.unlock() }
    }
    private suspend fun disconnect() {
        VpnStatus.markManualStop()
        operation.incrementAndGet(); permission?.complete(false); permission = null
        connectingJob?.takeIf { it != currentCoroutineContext()[Job] }?.cancel()
        AutoVlessVpnService.stop(activity)
        withTimeout(15_000) { VpnStatus.state.first { it == VpnConnectionState.DISCONNECTED || it == VpnConnectionState.ERROR } }
    }
    private suspend fun applySettings(settings: JSONObject): JSONObject {
        VpnBypassSettings.domains(settings); VpnBypassSettings.packages(settings)
        val previous = JSONObject(preferences.getString("vpnSettings", "{}") ?: "{}")
        DiagnosticLogStore.setDetailedEnabled(activity, settings.optBoolean("detailedLogs",false))
        Studio.dns(settings)
        val changed = previous.optJSONObject("bypassRules")?.optString("mode")!=settings.optJSONObject("bypassRules")?.optString("mode") || listOf("dnsServer","appMode","performance").any{previous.optString(it)!=settings.optString(it)} || previous.optBoolean("legacyVpnCore", false) != settings.optBoolean("legacyVpnCore", false) || listOf("bypassRussia", "dnsAdblock", "allowLan", "detailedLogs").any { previous.optBoolean(it, true) != settings.optBoolean(it, true) } || VpnBypassSettings.domains(previous)!=VpnBypassSettings.domains(settings) || VpnBypassSettings.packages(previous)!=VpnBypassSettings.packages(settings)
        val state=VpnStatus.state.value
        if(changed && state==VpnConnectionState.CONNECTING) return error("Дождитесь завершения подключения")
        if(!changed || state in setOf(VpnConnectionState.DISCONNECTED,VpnConnectionState.ERROR)) {
            preferences.edit().putString("vpnSettings",settings.toString()).apply();AppAnnouncements.schedule(activity);return ok()
        }
        val selected=ConnectionStore.selected(activity) ?: return error("Не найден текущий ключ")
        val server=JSONObject().put("id",selected.id).put("name",selected.name).put("vless_uri",selected.link)
        disconnect()
        val result=connect(server,settings)
        if(!result.optBoolean("ok")) {
            preferences.edit().putString("vpnSettings",previous.toString()).apply()
            runCatching { connect(server,previous) }
        }
        return result
    }
    private fun syncServers(array: JSONArray) {
        val saved = (0 until array.length()).mapNotNull { index ->
            val server = array.optJSONObject(index) ?: return@mapNotNull null
            val link = server.optString("vless_uri").ifBlank { server.optString("vlessUri") }
            if (link.isBlank()) null else SavedConnection(server.getString("id"), server.optString("name", "Viht"), link)
        }
        ConnectionStore.saveAll(activity, saved)
    }
    private suspend fun ping(array: JSONArray): JSONObject = coroutineScope {
        val manager = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
        // Use one physical network for the entire round so Wi-Fi and LTE results remain comparable.
        val network = PhysicalNetworks.ranked(manager).firstOrNull()
        val values = (0 until minOf(array.length(), 32)).map { index -> async {
            val server = array.getJSONObject(index)
            val value = runCatching {
                if (network == null) return@runCatching null
                val uri = java.net.URI(server.getString("vless_uri"))
                val host = server.optString("host").ifBlank { uri.host }
                val port = server.optInt("port", if (uri.port < 0) 443 else uri.port)
                val timeout = server.optInt("timeoutMs", 1200).coerceIn(900, 1500)
                network.getAllByName(host).take(2).firstNotNullOfOrNull { address ->
                    runCatching {
                        PhysicalNetworks.socket(manager, network).use { socket ->
                            val start = System.nanoTime()
                            socket.connect(InetSocketAddress(address, port), timeout)
                            maxOf(1, ((System.nanoTime() - start) / 1_000_000).toInt())
                        }
                    }.getOrNull()
                }
            }.getOrNull()
            server.getString("id") to value
        } }.awaitAll()
        JSONObject().apply { values.forEach { (id, value) -> put(id, value ?: JSONObject.NULL) } }
    }
    @Volatile private var pendingInvite: String? = null
    private fun deliverInvite(){if(!activity.isUiReady)return;val value=pendingInvite?:return;pendingInvite=null;emit("invite-open",JSONObject().put("invite",value))}
    fun failNativeYandex(cancelled: Boolean = false) {
        emit("auth-error", error("Не удалось войти через Яндекс ID.").put("cancelled", cancelled).put("yandexNative", true))
    }

    fun failNativeVk(cancelled: Boolean = false) {
        emit("auth-error", error("Не удалось войти через VK ID.").put("cancelled", cancelled).put("nativeProvider", "vk"))
    }

    fun completeNativeYandex(oauthToken: String) {
        completeNativeSignIn("yandex", mapOf("Authorization" to "OAuth $oauthToken"), JSONObject(), ::failNativeYandex)
    }

    fun completeNativeVk(code: String, deviceId: String, verifier: String, state: String) {
        val body = JSONObject().put("code", code).put("deviceId", deviceId)
            .put("verifier", verifier).put("state", state)
        completeNativeSignIn("vk", emptyMap(), body, ::failNativeVk)
    }

    private fun completeNativeSignIn(
        provider: String,
        headers: Map<String, String>,
        body: JSONObject,
        onFailure: (Boolean) -> Unit,
    ) {
        scope.launch {
            try {
                val reply = VihtHttp.request(
                    "https://anviht.ru/api/$provider-android-session",
                    "POST",
                    headers,
                    body.toString(),
                    readTimeoutMs = if (provider == "vk") 40_000 else 15_000,
                )
                if (reply.status !in 200..299) {
                    val reason = when (reply.status) {
                        409 -> "Подтвердите аккаунт через сайт."
                        401, 403 -> "Не удалось подтвердить вход. Начните заново."
                        429 -> "Слишком много попыток. Попробуйте позже."
                        else -> "Сервис входа Viht недоступен (HTTP ${reply.status})."
                    }
                    throw SessionFailure(reason)
                }
                val session = JSONObject(reply.body)
                val accepted = AndroidSessionStore.accept(activity, session.getString("access_token"), session.getString("refresh_token"), provider)
                preferences.edit().putString("provider", provider).apply()
                emit("auth-success", JSONObject().put("token", accepted).put("originalToken", accepted).put("provider", provider))
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (e: SessionFailure) {
                emit("auth-error", error(e.message ?: "Повторите вход").put("nativeProvider", provider))
            } catch (e: java.io.IOException) {
                emit("auth-error", error(VihtHttp.loginError(e)).put("nativeProvider", provider))
            } catch (_: Exception) {
                onFailure(false)
            }
        }
    }

    fun completeBrowserAuth(uri: Uri?) {
        if(uri?.scheme=="vihtvpn"&&uri.host=="join"){val invite=uri.getQueryParameter("invite");if(invite!=null&&Regex("[a-f0-9]{64}").matches(invite)){pendingInvite=invite;deliverInvite()};return}
        if (uri?.scheme != "vihtvpn" || uri.host != "auth" || uri.path != "/callback") return
        scope.launch {
            try {
                val (token, provider) = AndroidBrowserAuth.complete(activity.applicationContext, uri)
                emit("auth-success", JSONObject().put("token", token).put("originalToken", token).put("provider", provider))
            } catch (_: CancellationException) { }
            catch (failure: Exception) { emit("auth-error", error(failure.message ?: "Не удалось завершить вход. Начните вход заново.")) }
        }
    }
    fun requestQuickConnect() { emit("quick-connect", JSONObject()) }
    private var lastUpdateCheck = 0L
    fun deliverPendingScans(){if(!activity.isUiReady)return;scope.launch{AndroidSessionStore.pendingScan(activity)?.let{emit(if(it.optString("purpose")=="owner-pair")"owner-pair-scan" else "guest-scan-result",it)}}}
    fun pageReady() {
        emit("app-visibility", JSONObject().put("background", !AppVisibility.isForeground()))
        deliverPendingScans()
        deliverInvite()
        scope.launch {AndroidSessionStore.pendingGuest(activity)?.let { pending -> runCatching { GuestInviteApi.request(activity,"accept",pending.getString("invite")) }.getOrNull()?.let { accepted -> preferences.edit().putString("provider","guest").apply();emit("auth-success",JSONObject().put("token",accepted.getString("token")).put("provider","guest")) } }}
        if (activity.consumeTileConnect()) requestQuickConnect()
        if (activity.consumeOpenUpdates()) emit("open-updates", JSONObject())
        activity.consumeOpenAnnouncement()?.let { emit("announcement-open",JSONObject().put("id",it)) }
        if (preferences.getBoolean("notifyUpdate", true) && System.currentTimeMillis() - lastUpdateCheck > 3_600_000) {
            lastUpdateCheck = System.currentTimeMillis()
            scope.launch { runCatching { updates.check() }.getOrNull()?.let { if (it.optBoolean("hasUpdate")) emit("update-available", it.getJSONObject("releaseInfo")) } }
        }
        emit("app-resumed",JSONObject())
        emit("vpn-state", VpnStatus.snapshot().put("snapshot",true))
        scope.launch {
            runCatching { AndroidSessionStore.storedSession(activity) }.getOrNull()?.takeIf{it.optBoolean("hasSession")}?.let { saved ->
                val token=saved.getString("token")
                emit("auth-success",JSONObject().put("token",token).put("originalToken",token).put("provider",saved.getString("provider")).put("restore",true),saved.getLong("epoch"))
            }
        }
    }
    fun close() { closed = true; permission?.complete(false); scope.cancel() }
}

