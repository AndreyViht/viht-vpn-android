package com.pingwin.vpn

import android.content.Context
import android.net.VpnService

object AppRoutingConfigurator {

    fun apply(
        context: Context,
        builder: VpnService.Builder,
        routing: RoutingSettings
    ) {
        val raw=context.getSharedPreferences("viht_ui_settings",Context.MODE_PRIVATE).getString("vpnSettings","{}") ?: "{}"
        // MAX uses the physical network for all its connections, including calls.
        val directPackages = PaymentNetworkPolicy.directPackages(context.packageName, org.json.JSONObject(raw)).toSet() + "ru.oneme.app"
        val s=org.json.JSONObject(raw)
        // Android hands OAuth to an installed account provider before returning to the caller.
        val providers = if (s.optBoolean("bypassRussia", true)) setOf(
            "ru.yandex.auth", "ru.yandex.passport", "ru.yandex.key", "ru.yandex.searchplugin",
            "com.yandex.searchapp", "com.yandex.browser", "ru.yandex.yandexmaps",
            "ru.yandex.yandexnavi", "ru.yandex.music", "ru.yandex.mail", "ru.yandex.disk",
            "ru.kinopoisk", "ru.yandex.taxi", "ru.yandex.plus", "ru.yandex.go"
        ) else emptySet()
        if(s.optJSONObject("bypassRules")?.optString("mode")=="only"){
            val allowed=VpnBypassSettings.packages(s).filterNot{it==context.packageName||it=="ru.oneme.app"}
            var found=false
            for(pkg in allowed)try{builder.addAllowedApplication(pkg);found=true}catch(_:android.content.pm.PackageManager.NameNotFoundException){}
            require(found){"Выберите хотя бы одно установленное приложение для VPN"}
            return
        }
        for (pkg in directPackages + providers) {
            try { builder.addDisallowedApplication(pkg) } catch (_: android.content.pm.PackageManager.NameNotFoundException) { /* uninstalled application */ }
        }
    }
}
