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
        if(s.optJSONObject("bypassRules")?.optString("mode")=="only"){
            val allowed=VpnBypassSettings.packages(s).filterNot{it==context.packageName||it=="ru.oneme.app"}
            var found=false
            for(pkg in allowed)try{builder.addAllowedApplication(pkg);found=true}catch(_:android.content.pm.PackageManager.NameNotFoundException){}
            require(found){"Выберите хотя бы одно установленное приложение для VPN"}
            return
        }
        for (pkg in directPackages) {
            try { builder.addDisallowedApplication(pkg) } catch (_: android.content.pm.PackageManager.NameNotFoundException) { /* uninstalled application */ }
        }
    }
}
