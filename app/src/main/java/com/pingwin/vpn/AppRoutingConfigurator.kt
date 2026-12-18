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
        // Viht's isolated payment WebView and control-plane requests must use the
        // physical network. Other applications remain captured by the VPN.
        val settings=org.json.JSONObject(raw)
        val direct=PaymentNetworkPolicy.directPackages(context.packageName,settings).toMutableSet()
        if(settings.optBoolean("winkDirect",true)) direct.add(WinkRemote.APP)
        for(pkg in direct) {
            try { builder.addDisallowedApplication(pkg) } catch (_: android.content.pm.PackageManager.NameNotFoundException) { /* uninstalled application */ }
        }
    }
}
