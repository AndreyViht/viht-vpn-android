package com.pingwin.vpn

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Test
import org.junit.Assert.*
import org.junit.runner.RunWith
import java.io.File
import java.lang.reflect.Proxy

/** Starts the actual packaged core with local-only inbounds. Never creates a VPN/TUN. */
@RunWith(AndroidJUnit4::class)
class CoreStartupTest {
    @Test fun exportedPerformanceSnapshotReadsPackagedCoreWithoutStartingVpn() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val snapshot = VpnPerformanceSnapshot.capture(context)
        assertFalse(snapshot, snapshot.startsWith("Performance snapshot unavailable"))
        assertTrue(snapshot.contains("Process CPU cumulative ms:"))
        assertTrue(snapshot.contains("Process PSS KiB:"))
        assertTrue(snapshot.contains("Core: "))
    }

    @Test fun expiredOwnerSessionRestoresLocallyWithoutRefreshOrBrowserStorage() {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        assertFalse("Use only the empty emulator fixture",AndroidSessionStore.hasSession(context))
        val prefs=context.getSharedPreferences("viht_secure_owner",android.content.Context.MODE_PRIVATE)
        val token="eyJhbGciOiJIUzI1NiJ9."+android.util.Base64.encodeToString("{\"sub\":\"restore-test\",\"exp\":1}".toByteArray(),android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING)+".fixture"
        val method=AndroidSessionStore::class.java.getDeclaredMethod("write",android.content.Context::class.java,JSONObject::class.java,String::class.java).apply{isAccessible=true}
        try{
            method.invoke(AndroidSessionStore,context,JSONObject().put("accessToken",token).put("refreshToken","fixture-do-not-send").put("ownerId","restore-test").put("provider","vk"),"owner_session")
            AndroidSessionStore.cancelPending()
            val reopened=context.createPackageContext(context.packageName,0)
            val result=kotlinx.coroutines.runBlocking{AndroidSessionStore.storedSession(reopened)}
            assertTrue(result.getBoolean("hasSession"));assertEquals(token,result.getString("token"));assertEquals("vk",result.getString("provider"))
            assertTrue(AndroidSessionStore.hasSession(reopened))
        }finally{prefs.edit().clear().commit()}
    }
    @Test fun missingEncryptionKeyDoesNotRecreateKeyOrEraseSavedSession() {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        assertFalse("Use only the empty emulator fixture",AndroidSessionStore.hasSession(context))
        val prefs=context.getSharedPreferences("viht_secure_owner",android.content.Context.MODE_PRIVATE)
        val method=AndroidSessionStore::class.java.getDeclaredMethod("write",android.content.Context::class.java,JSONObject::class.java,String::class.java).apply{isAccessible=true}
        try{
            method.invoke(AndroidSessionStore,context,JSONObject().put("accessToken","fixture").put("ownerId","restore-test").put("provider","vk"),"owner_session")
            val envelope=prefs.getString("owner_session",null)
            val keyStore=java.security.KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
            keyStore.deleteEntry("viht.owner.session.v1")
            try{kotlinx.coroutines.runBlocking{AndroidSessionStore.storedSession(context)};fail("Missing key must report retryable failure")}
            catch(failure:SessionFailure){assertFalse(failure.unauthorized)}
            assertTrue(AndroidSessionStore.hasSession(context));assertEquals(envelope,prefs.getString("owner_session",null));assertFalse(keyStore.containsAlias("viht.owner.session.v1"))
        }finally{prefs.edit().clear().commit()}
    }
    @Test fun systemBackClosesWebDialogInsteadOfMinimizingTheApplication() {
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val context=instrumentation.targetContext
        val activity=instrumentation.startActivitySync(android.content.Intent(context,MainActivity::class.java).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        fun browser(view: android.view.View): android.webkit.WebView? {
            if(view is android.webkit.WebView)return view
            if(view is android.view.ViewGroup)for(i in 0 until view.childCount)browser(view.getChildAt(i))?.let{return it}
            return null
        }
        fun evaluate(script: String): String? {
            val latch=java.util.concurrent.CountDownLatch(1);var result:String?=null
            instrumentation.runOnMainSync { browser(activity.findViewById(android.R.id.content))!!.evaluateJavascript(script){result=it;latch.countDown()} }
            assertTrue(latch.await(10,java.util.concurrent.TimeUnit.SECONDS));return result
        }
        try {
            val deadline=System.currentTimeMillis()+30000
            while(System.currentTimeMillis()<deadline && evaluate("document.readyState==='complete'&&!!document.querySelector('.fluent-window')")!="true")android.os.SystemClock.sleep(300)
            assertTrue(activity.isTrustedPage)
            assertEquals("true",evaluate("(function(){var d=document.createElement('dialog');d.id='back-test';d.innerHTML='<button>Close</button>';document.body.appendChild(d);d.showModal();return d.open;})()"))
            instrumentation.runOnMainSync { activity.onBackPressedDispatcher.onBackPressed() }
            val end=System.currentTimeMillis()+5000
            while(System.currentTimeMillis()<end && evaluate("!document.querySelector('#back-test').open")!="true")android.os.SystemClock.sleep(100)
            assertEquals("true",evaluate("!document.querySelector('#back-test').open"))
        } finally { instrumentation.runOnMainSync{activity.finish()};instrumentation.waitForIdleSync() }
    }

    @Test fun paymentScreenIsRegisteredPrivateAndLaunches() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val component = android.content.ComponentName(context, PaymentActivity::class.java)
        val info = context.packageManager.getActivityInfo(component, 0)
        assertFalse(info.exported)
        assertEquals(PaymentActivity::class.java.name, info.name)
        // Isolated Platega surface: no transaction or transfer is created.
        val intent = android.content.Intent(context, PaymentActivity::class.java)
            .putExtra("paymentUrl", "https://pay.platega.io/sbp-qr/p/viht-window-smoke-no-transfer")
            .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        val activity = instrumentation.startActivitySync(intent)
        try {
            assertTrue(activity is PaymentActivity)
            assertFalse(activity.isFinishing)
            fun webView(view: android.view.View): android.webkit.WebView? {
                if (view is android.webkit.WebView) return view
                if (view is android.view.ViewGroup) for (i in 0 until view.childCount) webView(view.getChildAt(i))?.let { return it }
                return null
            }
            val latch = java.util.concurrent.CountDownLatch(1)
            instrumentation.runOnMainSync {
                val browser = webView(activity.findViewById(android.R.id.content))
                assertNotNull(browser)
                assertTrue(browser!!.settings.javaScriptEnabled)
                assertFalse(browser.settings.allowFileAccess)
                assertFalse(browser.settings.allowContentAccess)
                assertEquals(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW, browser.settings.mixedContentMode)
                // Deterministic provider document; live checkout creation is covered separately.
                browser.webViewClient = object : android.webkit.WebViewClient() {
                    override fun onPageFinished(view: android.webkit.WebView?, url: String?) {
                        if (url == "https://pay.platega.io/") view?.evaluateJavascript("document.body.innerText === 'Platega payment surface' && typeof window.VihtNative === 'undefined'") { value -> if (value == "true") latch.countDown() }
                    }
                }
                browser.loadDataWithBaseURL("https://pay.platega.io/", "<html><body>Platega payment surface</body></html>", "text/html", "UTF-8", null)
            }
            assertTrue("Payment WebView must render its isolated provider document", latch.await(10, java.util.concurrent.TimeUnit.SECONDS))

        } finally {
            instrumentation.runOnMainSync { activity.finish() }
            instrumentation.waitForIdleSync()
        }
    }

    @Test fun applicationInventoryIncludesPackagesWithoutLauncherAndSuppliesIcons() {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val entries=AndroidInstalledApps.list(context)
        assertTrue(entries.length()>0)
        val launcher=context.packageManager.queryIntentActivities(android.content.Intent(android.content.Intent.ACTION_MAIN).addCategory(android.content.Intent.CATEGORY_LAUNCHER),0).map{it.activityInfo.packageName}.toSet()
        assertTrue((0 until entries.length()).any{!launcher.contains(entries.getJSONObject(it).getString("packageName"))})
        assertTrue((0 until entries.length()).none{entries.getJSONObject(it).getString("packageName")==context.packageName})
        assertTrue(AndroidInstalledApps.icon(context,context.packageName).startsWith("data:image/png;base64,"))
        assertTrue(NetworkTrafficSampler.enrich(context,org.json.JSONObject().put("speedDown",0.25)).has("displaySpeedDown"))
    }

    private fun stub(type: Class<*>): Any = Proxy.newProxyInstance(type.classLoader, arrayOf(type)) { _, method, _ ->
        when (method.name) {
            "openTun" -> error("This test must never create a TUN")
            "toString" -> "CoreStartupTestPlatform"
            "hashCode" -> 1
            "equals" -> false
            else -> when (method.returnType) {
                java.lang.Boolean.TYPE -> false
                java.lang.Integer.TYPE -> 0
                java.lang.Long.TYPE -> 0L
                java.lang.Void.TYPE -> null
                String::class.java -> ""
                else -> if (method.returnType.isInterface) stub(method.returnType) else null
            }
        }
    }
    @Test fun quickTileLongPressResolvesToMainActivity() {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val intent=android.content.Intent("android.service.quicksettings.action.QS_TILE_PREFERENCES").setPackage(context.packageName)
        assertEquals(MainActivity::class.java.name,context.packageManager.resolveActivity(intent,0)?.activityInfo?.name)
    }
    @Test fun backgroundServiceAndQuickTileAreDeclaredCorrectly() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val service = context.packageManager.getServiceInfo(android.content.ComponentName(context, AutoVlessVpnService::class.java), 0)
        assertEquals(0, service.flags and android.content.pm.ServiceInfo.FLAG_STOP_WITH_TASK)
        val tile = context.packageManager.getServiceInfo(android.content.ComponentName(context, VihtTileService::class.java), 0)
        assertEquals("android.permission.BIND_QUICK_SETTINGS_TILE", tile.permission)
        assertTrue(tile.exported)
        VpnRunStore.start(context, "fixture-only")
        assertTrue(VpnRunStore.desired(context))
        VpnRunStore.stop(context)
        assertFalse(VpnRunStore.desired(context))
        assertNull(VpnRunStore.restore(context))
    }
    @Test fun decryptsBrowserReturnOnAndroid() {
        val context = InstrumentationRegistry.getInstrumentation().context
        val vector = context.assets.open("browser-auth-vector.json").bufferedReader().use { JSONObject(it.readText()) }
        fun decode(name: String) = android.util.Base64.decode(vector.getString(name), android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP)
        val privateKey = android.util.Base64.decode(vector.getString("privateKey"), android.util.Base64.DEFAULT)
        val result = JSONObject(BrowserAuthCrypto.decrypt(privateKey, decode("key"), decode("iv"), decode("payload"), vector.getString("state")))
        assertEquals("fixture.access.token", result.getString("token"))
    }
    @Test fun authValidationAndRefreshUseOwnDomain() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val config = context.assets.open("auth-config.json").bufferedReader().use { JSONObject(it.readText()) }
        val base = config.getString("authUrl")
        assertEquals("https://anviht.ru/auth", base)
        val headers = mapOf("apikey" to config.getString("anonKey"), "Connection" to "close")
        val user = VihtHttp.request(base + "/user", headers = headers)
        assertEquals(403, user.status)
        assertEquals("bad_jwt", JSONObject(user.body).getString("error_code"))
        val refresh = VihtHttp.request(base + "/token?grant_type=refresh_token", "POST", headers,
            JSONObject().put("refresh_token", "invalid-connectivity-probe").toString())
        assertEquals(400, refresh.status)
        assertTrue(JSONObject(refresh.body).has("error_code"))
    }
    @Test fun completedDirectDownloadIsFoundByInstallerAndStillRejectsUnsignedApk() {
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val context=instrumentation.targetContext
        val auto=UpdateSettingsStore.isAutoCheckEnabled(context)
        UpdateSettingsStore.setAutoCheckEnabled(context,false)
        val ui=context.getSharedPreferences("viht_ui_settings",android.content.Context.MODE_PRIVATE)
        val notify=ui.getBoolean("notifyUpdate",true);ui.edit().putBoolean("notifyUpdate",false).commit()
        val releasePrefs=context.getSharedPreferences("viht_update_release",android.content.Context.MODE_PRIVATE)
        val directPrefs=context.getSharedPreferences("viht_direct_update",android.content.Context.MODE_PRIVATE)
        val activity=instrumentation.startActivitySync(android.content.Intent(context,MainActivity::class.java).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        try {
            val bytes="not a signed APK".toByteArray()
            val sha=java.security.MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it)}
            val release=UpdateRelease("99.0.0-test","https://anviht.ru/download/VihtVPN-Android-99.0.0-test.apk","https://help.anviht.ru/android","test",sha,bytes.size.toLong())
            UpdateInstaller.prepareDirectDownload(context,sha,false)
            UpdateInstaller.getDownloadFile(context).writeBytes(bytes)
            directPrefs.edit().putString("sha",sha).putInt("status",android.app.DownloadManager.STATUS_SUCCESSFUL).commit()
            releasePrefs.edit().putString("available",UpdateReleaseCache.encode(release)).commit()
            val bridge=AndroidUpdateBridge(activity){}
            val failure=runCatching{kotlinx.coroutines.runBlocking{bridge.install(JSONObject().put("version",release.version))}}.exceptionOrNull()
            assertNotNull("An unsigned APK must never launch the installer",failure)
            assertTrue("Installer must find the direct download and reject its signature, rather than report it missing: "+failure?.message,failure?.message?.contains("APK")==true)
            assertTrue(UpdateInstaller.getDownloadFile(context).exists())
        } finally {
            releasePrefs.edit().clear().commit();directPrefs.edit().clear().commit()
            context.getSharedPreferences("pingwin_update_download",android.content.Context.MODE_PRIVATE).edit().clear().commit()
            UpdateInstaller.getDownloadFile(context).delete()
            ui.edit().putBoolean("notifyUpdate",notify).commit()
            UpdateSettingsStore.setAutoCheckEnabled(context,auto)
            instrumentation.runOnMainSync{activity.finish()}
        }
    }

    @Test fun coldInvitationSurvivesWebViewInitialization() {
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val context=instrumentation.targetContext
        val uri=android.net.Uri.parse("vihtvpn://join?invite="+"0".repeat(64))
        val activity=instrumentation.startActivitySync(android.content.Intent(android.content.Intent.ACTION_VIEW,uri,context,MainActivity::class.java).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        fun browser(view: android.view.View): android.webkit.WebView? {
            if(view is android.webkit.WebView)return view
            if(view is android.view.ViewGroup)for(i in 0 until view.childCount)browser(view.getChildAt(i))?.let{return it}
            return null
        }
        try {
            var shown=false
            val deadline=System.currentTimeMillis()+60000
            while(System.currentTimeMillis()<deadline&&!shown){
                val latch=java.util.concurrent.CountDownLatch(1)
                instrumentation.runOnMainSync{browser(activity.findViewById(android.R.id.content))!!.evaluateJavascript("!!document.querySelector('[aria-label=\"Подключиться к подписке\"]')"){result->shown=result=="true";latch.countDown()}}
                // Cold WebView startup can exceed one probe on a loaded emulator.
                // Keep the overall deadline and require the actual confirmation dialog.
                latch.await(5,java.util.concurrent.TimeUnit.SECONDS)
                if(!shown)android.os.SystemClock.sleep(250)
            }
            assertTrue("A cold deep link must open invitation confirmation after the WebView is ready",shown)
        }finally{instrumentation.runOnMainSync{activity.finish()}}
    }

    @Test fun ownerScanResultSurvivesActivityRecreationAndIsAcknowledged() {
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val context=instrumentation.targetContext
        var activity=instrumentation.startActivitySync(android.content.Intent(context,MainActivity::class.java).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        kotlinx.coroutines.runBlocking{AndroidSessionStore.beginScan(context,"owner-pair")}
        val previous=activity
        instrumentation.runOnMainSync{previous.recreate()}
        val recreatedUntil=System.currentTimeMillis()+15000
        while(System.currentTimeMillis()<recreatedUntil){
            instrumentation.runOnMainSync{
                val resumed=androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(androidx.test.runner.lifecycle.Stage.RESUMED).filterIsInstance<MainActivity>().firstOrNull()
                if(resumed!=null)activity=resumed
            }
            if(activity!==previous)break
            android.os.SystemClock.sleep(200)
        }
        assertNotSame(previous,activity)
        kotlinx.coroutines.runBlocking{AndroidSessionStore.finishScan(context,"https://anviht.ru/pair#"+"0".repeat(64))}
        val field=MainActivity::class.java.getDeclaredField("bridge").apply{isAccessible=true}
        (field.get(activity) as AndroidVihtBridge).deliverPendingScans()
        fun browser(view: android.view.View): android.webkit.WebView? {
            if(view is android.webkit.WebView)return view
            if(view is android.view.ViewGroup)for(i in 0 until view.childCount)browser(view.getChildAt(i))?.let{return it}
            return null
        }
        try{
            var shown=false
            val until=System.currentTimeMillis()+30000
            while(System.currentTimeMillis()<until&&!shown){
                val latch=java.util.concurrent.CountDownLatch(1)
                instrumentation.runOnMainSync{browser(activity.findViewById(android.R.id.content))!!.evaluateJavascript("!!document.querySelector('[aria-label=\"Подключение компьютера\"]')"){result->shown=result=="true";latch.countDown()}}
                assertTrue(latch.await(5,java.util.concurrent.TimeUnit.SECONDS))
                if(!shown)android.os.SystemClock.sleep(250)
            }
            assertTrue("Scanner result must open the global owner confirmation after recreation",shown)
            val ackUntil=System.currentTimeMillis()+5000
            while(System.currentTimeMillis()<ackUntil&&kotlinx.coroutines.runBlocking{AndroidSessionStore.pendingScan(context)}!=null)android.os.SystemClock.sleep(100)
            assertNull(kotlinx.coroutines.runBlocking{AndroidSessionStore.pendingScan(context)})
        }finally{instrumentation.runOnMainSync{activity.finish()}}
    }

}
