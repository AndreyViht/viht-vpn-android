package com.pingwin.vpn

import android.content.*
import android.content.pm.*
import android.app.*
import android.net.VpnService
import android.appwidget.*
import android.net.*
import java.net.InetAddress
import android.content.pm.ShortcutManager
import android.os.*
import android.widget.RemoteViews
import androidx.work.*
import org.json.*
import java.util.Calendar
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*

object Studio {
    fun prefs(c: Context) = c.getSharedPreferences("viht_studio",Context.MODE_PRIVATE)
    fun config(c: Context) = JSONObject(prefs(c).getString("options","{}") ?: "{}")
    fun vpn(c: Context) = JSONObject(c.getSharedPreferences("viht_ui_settings",0).getString("vpnSettings","{}") ?: "{}")
    fun dns(s: JSONObject): String {
        val ip=s.optString("dnsServer")
        if(ip.isEmpty())return if(s.optBoolean("dnsAdblock",true))"94.140.14.14" else "1.1.1.1"
        require(ip.split('.').let { parts -> parts.size==4 && parts.all{part->part.toIntOrNull()?.let{it in 0..255 && it.toString()==part}==true} && parts.first()!="0" })
        return ip
    }
    fun wifi(c:Context):Boolean {
        val cm=c.getSystemService(ConnectivityManager::class.java)
        return cm.allNetworks.any { val cap=cm.getNetworkCapabilities(it)
            cap!=null && cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) && !cap.hasTransport(NetworkCapabilities.TRANSPORT_VPN) }
    }
    @Volatile private var trusted: Network?=null
    private fun currentWifi(c:Context):Network?{
        val cm=c.getSystemService(ConnectivityManager::class.java)
        return cm.allNetworks.singleOrNull { val cap=cm.getNetworkCapabilities(it)
            cap!=null&&cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)&&cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)&&!cap.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
        }
    }
    private fun isTrusted(c:Context):Boolean{
        val current=currentWifi(c)
        if(current!=trusted)trusted=null
        return current!=null&&current==trusted
    }
    fun quiet(c:Context):Boolean {
        val o=config(c)
        if(!o.optBoolean("quiet"))return false
        val now=Calendar.getInstance().let{it.get(Calendar.HOUR_OF_DAY)*60+it.get(Calendar.MINUTE)}
        val a=o.optInt("quietStart",1320);val b=o.optInt("quietEnd",480)
        return if(a<b)now in a until b else now>=a||now<b
    }
    fun plan(c:Context,key:String,at:Long) {
        val wm=WorkManager.getInstance(c)
        if(at<=0L){wm.cancelUniqueWork("viht-"+key);return}
        val job=OneTimeWorkRequestBuilder<StudioJob>().setInitialDelay((at-System.currentTimeMillis()).coerceAtLeast(0L),TimeUnit.MILLISECONDS)
            .setInputData(workDataOf("task" to key,"at" to at)).build()
        wm.enqueueUniqueWork("viht-"+key,ExistingWorkPolicy.REPLACE,job)
    }
    fun schedule(c:Context) {
        val o=config(c)
        for((k,m) in listOf("start" to o.optInt("from",480),"stop" to o.optInt("until",1380))){
            val time=Calendar.getInstance().apply{
                set(Calendar.HOUR_OF_DAY,m/60);set(Calendar.MINUTE,m%60);set(Calendar.SECOND,0);set(Calendar.MILLISECOND,0)
                if(timeInMillis<=System.currentTimeMillis())add(Calendar.DAY_OF_MONTH,1)
            }
            plan(c,k,if(o.optBoolean("schedule"))time.timeInMillis else 0L)
        }
    }
    fun connect(c:Context) {
        if(VpnStatus.state.value in listOf(VpnConnectionState.CONNECTED,VpnConnectionState.CONNECTING))return
        if(VpnService.prepare(c)==null && AndroidSessionStore.hasSession(c) && ConnectionStore.selected(c)!=null)AutoVlessVpnService.startFromTile(c)
    }
    fun stop(c:Context) {
        if(VpnStatus.state.value in listOf(VpnConnectionState.CONNECTING,VpnConnectionState.CONNECTED)){
            VpnStatus.markManualStop()
            AutoVlessVpnService.stop(c)
        }
    }
    @Synchronized fun sample(c:Context,closing:Boolean=false){
        val p=prefs(c)
        if(!config(c).optBoolean("record",true))return
        val t=VpnStatus.traffic.value
        val start=VpnStatus.connectedAt
        val now=System.currentTimeMillis()
        if(start<=0||VpnStatus.state.value!=VpnConnectionState.CONNECTED)return
        val history=JSONArray(p.getString("history","[]")?:"[]")
        val item=history.optJSONObject(history.length()-1)?.takeIf{it.optLong("id")==start}
            ?:JSONObject().put("id",start).put("at",now).put("name",VpnStatus.activeConnectionName?:"Viht").also{history.put(it)}
        val bytes=t.optLong("bytesSent")+t.optLong("bytesReceived")
        val speed=t.optDouble("speedDown",0.0)+t.optDouble("speedUp",0.0)
        if(t.optLong("sampledAt")>=start){
            item.put("bytes",maxOf(item.optLong("bytes"),bytes-item.optLong("base")))
            if(speed.isFinite())item.put("peak",maxOf(item.optDouble("peak",0.0),speed))
        }
        item.put("end",now)
        if(history.length()>256)history.remove(0)
        p.edit().putString("history",history.toString()).apply()
    }
    @Synchronized fun baseline(c:Context){
        if(VpnStatus.state.value!=VpnConnectionState.CONNECTED)return
        val p=prefs(c)
        val a=JSONArray(p.getString("history","[]")?:"[]")
        val t=VpnStatus.traffic.value
        val at=System.currentTimeMillis()
        if(a.optJSONObject(a.length()-1)?.optLong("id")==VpnStatus.connectedAt)a.getJSONObject(a.length()-1).put("id",-at)
        a.put(JSONObject().put("id",VpnStatus.connectedAt).put("at",at).put("end",at).put("name",VpnStatus.activeConnectionName?:"Viht").put("base",t.optLong("bytesSent")+t.optLong("bytesReceived")))
        if(a.length()>256)a.remove(0)
        p.edit().putString("history",a.toString()).apply()
    }
    @Synchronized fun clearStats(c:Context){
        val t=VpnStatus.traffic.value
        val arr=JSONArray()
        if(VpnStatus.state.value==VpnConnectionState.CONNECTED&&config(c).optBoolean("record",true)){
            val now=System.currentTimeMillis()
            arr.put(JSONObject().put("id",VpnStatus.connectedAt).put("at",now).put("end",now).put("name",VpnStatus.activeConnectionName?:"Viht").put("base",t.optLong("bytesSent")+t.optLong("bytesReceived")))
        }
        prefs(c).edit().putString("history",arr.toString()).apply()
    }
    fun widget(c:Context){
        val manager=AppWidgetManager.getInstance(c)
        val ids=manager.getAppWidgetIds(ComponentName(c,VihtWidget::class.java))
        if(ids.isEmpty())return
        val online=VpnStatus.state.value==VpnConnectionState.CONNECTED
        val expiry=prefs(c).getLong("expiry",0)
        val days=kotlin.math.ceil((expiry-System.currentTimeMillis())/86400000.0).toInt().coerceAtLeast(0)
        val view=RemoteViews(c.packageName,R.layout.viht_widget)
        view.setTextViewText(R.id.viht_state,if(online)"Viht  ·  В сети" else "Viht VPN")
        view.setTextViewText(R.id.viht_days,if(expiry>0&&!config(c).optBoolean("lock")&&AndroidSessionStore.hasSession(c))"Подписка · $days дн." else "Открыть Viht")
        val pi=PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        view.setOnClickPendingIntent(R.id.viht_days,PendingIntent.getActivity(c,510,Intent(c,MainActivity::class.java),pi))
        view.setTextViewText(R.id.viht_toggle,if(online)"Отключить" else "Подключить")
        view.setOnClickPendingIntent(R.id.viht_toggle,PendingIntent.getBroadcast(c,511,Intent(c,VihtWidget::class.java).setAction("viht.toggle"),pi))
        manager.updateAppWidget(ids,view)
    }
    fun toggle(c:Context){
        if(c.getSystemService(KeyguardManager::class.java).isKeyguardLocked||config(c).optBoolean("lock")||VpnService.prepare(c)!=null||!AndroidSessionStore.hasSession(c)||ConnectionStore.selected(c)==null){
            c.startActivity(Intent(c,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }else if(VpnStatus.state.value in listOf(VpnConnectionState.CONNECTED,VpnConnectionState.CONNECTING))stop(c) else connect(c)
    }
    suspend fun handle(c:MainActivity,key:String,o:JSONObject,updates:AndroidUpdateBridge):JSONObject{
        val p=prefs(c)
        val ok=JSONObject().put("ok",true)
        when(key){
            "network"->{
                val cm=c.getSystemService(ConnectivityManager::class.java)
                val cell=cm.allNetworks.any{val cap=cm.getNetworkCapabilities(it);cap!=null&&cap.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)&&cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)}
                val w=wifi(c)
                ok.put("online",w||cell).put("mobile",cell).put("wifi",w).put("networkId",currentWifi(c)?.networkHandle?.toString()?:"").put("trusted",isTrusted(c))
            }
            "read"->{
                sample(c)
                val active=c.getSystemService(ConnectivityManager::class.java)
                return ok.put("config",config(c)).put("history",JSONArray(p.getString("history","[]")?:"[]")).put("timer",p.getLong("timer",0))
                    .put("trusted",isTrusted(c)).put("networkId",currentWifi(c)?.networkHandle?.toString()?:"").put("wifi",wifi(c)).put("online",active.getNetworkCapabilities(active.activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)==true)
                    .put("vpn",VpnService.prepare(c)==null).put("battery",c.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(c.packageName))
                    .put("notices",c.getSystemService(NotificationManager::class.java).areNotificationsEnabled())
                    .put("apk",UpdateInstaller.getDownloadFile(c).length())
            }
            "save"->{
                check(!c.guard.covered()){"Сначала разблокируйте приложение"}
                val old=config(c)
                if(o.optBoolean("lock"))require(c.getSystemService(KeyguardManager::class.java).isDeviceSecure){"Настройте блокировку экрана Android"}
                check(p.edit().putString("options",o.toString()).commit())
                try {
                    if(listOf("from","until","schedule").any{old.opt(it)!=o.opt(it)})schedule(c)
                    withContext(Dispatchers.Main){c.guard.applyPrivacy()};runCatching{widget(c)}
                    if(!old.optBoolean("record",true)&&o.optBoolean("record",true))baseline(c)
                }catch(e:Exception){p.edit().putString("options",old.toString()).apply();schedule(c);throw e}
            }
            "lock"->withContext(Dispatchers.Main){c.guard.show()}
            "trust"->{
                if(o.optBoolean("on")){
                    val net=currentWifi(c)
                    require(net!=null&&net.networkHandle.toString()==o.optString("networkId")){"Сеть изменилась. Откройте настройки заново."}
                    trusted=net
                }else trusted=null
            }
            "stats"->clearStats(c)
            "timer"->{
                val minutes=o.getInt("minutes").coerceIn(0,1440)
                val at=if(minutes==0)0L else System.currentTimeMillis()+minutes*60000L
                plan(c,"timer",at);p.edit().putLong("timer",at).apply()
            }
            "widget"->withContext(Dispatchers.Main){
                val manager=AppWidgetManager.getInstance(c)
                check(manager.isRequestPinAppWidgetSupported&&manager.requestPinAppWidget(ComponentName(c,VihtWidget::class.java),null,null)){"Удерживайте рабочий стол → Виджеты → Viht"}
            }
            "expiry"->{p.edit().putLong("expiry",o.optLong("at",0)).apply();widget(c)}
            "shortcut"->withContext(Dispatchers.Main){
                val manager=c.getSystemService(ShortcutManager::class.java)
                val shortcuts=listOf("servers" to "Серверы","devices" to "Устройства","settings" to "Настройки").map{(id,title)->
                    ShortcutInfo.Builder(c,id).setShortLabel(title).setIcon(android.graphics.drawable.Icon.createWithResource(c,R.drawable.ic_viht_tile))
                      .setIntent(Intent(c,MainActivity::class.java).setAction("viht.tab."+id)).build()
                }
                check(manager.setDynamicShortcuts(if(o.optBoolean("on"))shortcuts else emptyList())){"Повторите позже"}
            }
            "icon"->{
                val pm=c.packageManager
                val winter=o.optBoolean("winter")
                val enable=ComponentName(c.packageName,"com.pingwin.vpn.Launcher"+if(winter)"Green" else "Blue")
                val disable=ComponentName(c.packageName,"com.pingwin.vpn.Launcher"+if(winter)"Blue" else "Green")
                pm.setComponentEnabledSetting(enable,PackageManager.COMPONENT_ENABLED_STATE_ENABLED,PackageManager.DONT_KILL_APP)
                pm.setComponentEnabledSetting(disable,PackageManager.COMPONENT_ENABLED_STATE_DISABLED,PackageManager.DONT_KILL_APP)
            }
            "tab"->withContext(Dispatchers.Main){
                val a=c.intent?.action.orEmpty()
                if(a.startsWith("viht.tab.")){ok.put("tab",a.removePrefix("viht.tab."));c.intent.action=Intent.ACTION_MAIN}
            }
            "apk"->{check(!updates.status().optBoolean("downloading")){"Дождитесь загрузки"};UpdateInstaller.cancelCurrentDownload(c);c.getSharedPreferences("viht_direct_update",0).edit().clear().apply()}
            "sound"->withContext(Dispatchers.Main){
                if(c.getSystemService(android.media.AudioManager::class.java).ringerMode==android.media.AudioManager.RINGER_MODE_NORMAL){
                    val tone=android.media.ToneGenerator(android.media.AudioManager.STREAM_NOTIFICATION,32)
                    tone.startTone(if(o.optBoolean("up"))android.media.ToneGenerator.TONE_PROP_ACK else android.media.ToneGenerator.TONE_PROP_NACK,135)
                    Handler(Looper.getMainLooper()).postDelayed({tone.release()},250)
                }
            }
            "apps"->withContext(Dispatchers.Main){c.startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+c.packageName)))}
            "ip"->{
                val port=VpnStatus.healthPort
                check(port>0&&VpnStatus.state.value==VpnConnectionState.CONNECTED){"Сначала подключитесь к VPN"}
                val proxy=java.net.Proxy(java.net.Proxy.Type.HTTP,java.net.InetSocketAddress("127.0.0.1",port))
                val con=java.net.URL("https://api64.ipify.org?format=json").openConnection(proxy) as java.net.HttpURLConnection
                try{
                    con.connectTimeout=5000;con.readTimeout=5000;con.instanceFollowRedirects=false
                    val ip=con.inputStream.bufferedReader().use{JSONObject(it.readText()).getString("ip")}
                    check(android.util.Patterns.IP_ADDRESS.matcher(ip).matches()||ip.matches(Regex("[a-fA-F0-9:]{3,45}")))
                    check(port==VpnStatus.healthPort&&VpnStatus.state.value==VpnConnectionState.CONNECTED)
                    ok.put("ip",ip)
                }finally{con.disconnect()}
            }
            "probe"->{
                val host="anviht.ru"
                val started=android.os.SystemClock.elapsedRealtime()
                InetAddress.getAllByName(host)
                ok.put("dnsMs",android.os.SystemClock.elapsedRealtime()-started)
                val con=java.net.URL("https://anviht.ru/download/android-test-latest.json").openConnection() as java.net.HttpURLConnection
                try{con.connectTimeout=6000;con.readTimeout=6000;ok.put("status",con.responseCode).put("ms",android.os.SystemClock.elapsedRealtime()-started)}finally{con.disconnect()}
            }
            else->error("Неизвестная команда")
        }
        return ok
    }
}

class StudioJob(c:Context,p:androidx.work.WorkerParameters):androidx.work.Worker(c,p){
    override fun doWork():Result{
        val c=applicationContext
        val task=inputData.getString("task")?:""
        val at=inputData.getLong("at",0)
        if(task=="timer"){
            if(Studio.prefs(c).getLong("timer",0)==at){
                Studio.stop(c);Studio.prefs(c).edit().remove("timer").apply()
            }
        }else if(Studio.config(c).optBoolean("schedule")){
            try{if(System.currentTimeMillis()-at<3600000){if(task=="start")Studio.connect(c) else Studio.stop(c)}}
            finally{Studio.schedule(c)}
        }
        return Result.success()
    }
}
class VihtWidget:AppWidgetProvider(){
    override fun onUpdate(c:Context,m:AppWidgetManager,ids:IntArray){Studio.widget(c)}
    override fun onReceive(c:Context,i:Intent){
        if(i.action=="viht.toggle")runCatching{Studio.toggle(c)} else super.onReceive(c,i)
    }
}
