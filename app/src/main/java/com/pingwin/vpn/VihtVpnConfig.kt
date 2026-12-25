package com.pingwin.vpn

import org.json.JSONArray
import org.json.JSONObject

object VihtVpnConfig {
    fun build(profile: ConnectionProfile, settings: JSONObject): String {
        val excluded = VpnBypassSettings.domains(settings)
        val routing = RoutingSettings(bypassRussiaSites = settings.optBoolean("bypassRussia", true))
        val config = JSONObject(ConnectionConfigBuilder.build(profile, routing, false))
        val outbounds = config.getJSONArray("outbounds")
        for (index in 0 until outbounds.length()) {
            val outbound = outbounds.getJSONObject(index)
            if (outbound.has("server")) outbound.put("tcp_keep_alive", "30s").put("tcp_keep_alive_interval", "10s").put("connect_timeout", "10s")
        }
        val bootstrap = JSONObject().put("type", "udp").put("tag", "bootstrap").put("server", "1.1.1.1")
        val remote = JSONObject().put("type", "udp")
            .put("tag", "remote").put("server", Studio.dns(settings)).put("detour", "proxy")
        val dnsRules = JSONArray()
        val directIps = excluded.filter { it.matches(Regex("[0-9]+(\\.[0-9]+){3}")) }
        val idDomains = if (routing.bypassRussiaSites) listOf("yandex.com","yandex.net","ya.ru","yandex.ru","yastatic.net","yastat.net","captcha-api.yandex.ru","smartcaptcha.yandexcloud.net","yandex.st","yandexcdn.net","yandex.by","yandex.kz","yandex.uz") else emptyList()
        val directDomains = (idDomains + excluded.filterNot { it in directIps } + if(routing.bypassRussiaSites) VpnBypassSettings.russianDomains else emptyList()).distinct()
        if(directDomains.isNotEmpty()) dnsRules.put(JSONObject().put("domain_suffix",JSONArray(directDomains)).put("server","bootstrap"))
        config.put("dns", JSONObject().put("servers", JSONArray().put(bootstrap).put(remote)).put("rules", dnsRules).put("final", "remote").put("strategy", "prefer_ipv4").put("reverse_mapping",true))
        val tun = config.getJSONArray("inbounds").getJSONObject(0)
        tun.put("address", JSONArray(listOf("172.19.0.1/30", "fdfe:dcba:9876::1/126"))).put("mtu", 1400)
        val route = config.getJSONObject("route")
        route.put("default_domain_resolver", "bootstrap")
        val previous = route.optJSONArray("rules") ?: JSONArray()
        val rules = JSONArray().put(JSONObject().put("action","sniff")).put(JSONObject().put("protocol", "dns").put("action", "hijack-dns"))
        if (routing.bypassRussiaSites) {
            // SDKs may reuse cached DNS results or open QUIC before SNI is available.
            val authAddresses = listOf("93.158.134.39","87.250.251.227","87.250.254.120","77.88.21.24","213.180.193.115","5.45.196.9","84.201.151.229").map { "$it/32" } +
                listOf("2a02:6b8::d6","2a02:6b8::15e","2a02:6b8::127","2a02:6b8::5:24","2a02:6b8::115","2a02:6b8::5a8","2a0d:d6c1:0:1a::20e").map { "$it/128" }
            rules.put(JSONObject().put("ip_cidr", JSONArray(authAddresses)).put("port", JSONArray(listOf(80,443))).put("action","route").put("outbound","direct"))
        }
        if(directIps.isNotEmpty()) rules.put(JSONObject().put("ip_cidr",JSONArray(directIps.map { "$it/32" })).put("action","route").put("outbound","direct"))
        if(directDomains.isNotEmpty()) rules.put(JSONObject().put("domain_suffix",JSONArray(directDomains)).put("action","route").put("outbound","direct"))
        rules.put(JSONObject().put("ip_is_private", true).put("action", if (settings.optBoolean("allowLan", true)) "route" else "reject").apply {
            if (settings.optBoolean("allowLan", true)) put("outbound", "direct")
        })
        for (index in 0 until previous.length()) { val rule=previous.getJSONObject(index); if(rule.optString("action")!="sniff") rules.put(rule) }
        route.put("rules", rules)
        PaymentNetworkPolicy.apply(config)
        return config.toString()
    }
}
