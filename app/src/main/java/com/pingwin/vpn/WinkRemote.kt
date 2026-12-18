package com.pingwin.vpn

import android.accessibilityservice.AccessibilityService
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONObject

// This component only supplies Android's permission for active media sessions.
class WinkMediaAccess : NotificationListenerService()

class WinkRemote : AccessibilityService() {
    companion object {
        const val APP = "ru.rt.video.app.tv"
        @Volatile var running = false
        @Volatile var status = "idle"
        fun allowed(c:Context):Boolean =
            android.provider.Settings.Secure.getString(c.contentResolver,android.provider.Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)
                ?.split(':')?.any { ComponentName.unflattenFromString(it)==ComponentName(c,WinkRemote::class.java) } == true
        fun access(c: Context) = ComponentName(c,WinkMediaAccess::class.java)
        fun mediaAllowed(c: Context): Boolean = if (android.os.Build.VERSION.SDK_INT >= 27)
            c.getSystemService(NotificationManager::class.java).isNotificationListenerAccessGranted(access(c))
        else android.provider.Settings.Secure.getString(c.contentResolver,"enabled_notification_listeners")
            ?.split(':')?.any { ComponentName.unflattenFromString(it)==access(c) } == true
    }
    private val handler=Handler(Looper.getMainLooper())
    private val steps=WinkSteps()
    private var source:Pair<android.media.session.MediaSession.Token,String>?=null
    private var downTime=0L
    private val hold=Runnable { seek(true) }
    override fun onServiceConnected(){
        super.onServiceConnected()
        running=true
    }
    override fun onUnbind(intent:android.content.Intent?):Boolean {
        running=false
        reset()
        return super.onUnbind(intent)
    }
    override fun onDestroy(){ reset(); running=false; super.onDestroy() }
    override fun onInterrupt(){ reset() }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if(event?.eventType==AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && event.packageName?.toString()!=APP) reset()
    }
    private fun reset(){ handler.removeCallbacks(hold); steps.clear(); source=null }
    private data class Player(val controller: MediaController,val position:Long,val duration:Long,val id:Pair<android.media.session.MediaSession.Token,String>)
    private fun player():Player? {
        if(!getSystemService(android.os.UserManager::class.java).isUserUnlocked)return null
        val raw=getSharedPreferences("viht_ui_settings",MODE_PRIVATE).getString("vpnSettings","{}")
        if(!JSONObject(raw?:"{}").optBoolean("winkSeek",true))return null
        if(!mediaAllowed(this))return null
        val root=rootInActiveWindow ?: return null
        if(root.packageName?.toString()!=APP)return null
        val focus=root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        if(focus!=null && (focus.isEditable || focus.isScrollable || focus.isClickable && focus.className?.toString()?.contains("Player")!=true || focus.className?.toString()?.contains("SeekBar")==true)) return null
        val session=getSystemService(MediaSessionManager::class.java).getActiveSessions(access(this))
            .firstOrNull{it.packageName==APP && it.playbackState?.state==PlaybackState.STATE_PLAYING}
        if(session==null){status="session";return null}
        val state=session.playbackState ?: return null
        val meta=session.metadata ?: run {status="seek";return null}
        if(meta.getLong("android.media.IS_LIVE")==1L || meta.getLong("androidx.media3.session.EXTRAS_KEY_IS_LIVE")==1L)return null
        val duration=meta.getLong(MediaMetadata.METADATA_KEY_DURATION)
        if(duration<=0 || state.position !in 0L..duration || (state.actions and PlaybackState.ACTION_SEEK_TO)==0L){
            status="seek";return null
        }
        val age=if(state.lastPositionUpdateTime>0) (SystemClock.elapsedRealtime()-state.lastPositionUpdateTime).coerceAtLeast(0) else 0
        val pos=(state.position+(age*state.playbackSpeed).toLong()).coerceIn(0L,duration)
        val id=meta.getString(MediaMetadata.METADATA_KEY_MEDIA_ID) ?: duration.toString()
        return Player(session,pos,duration,session.sessionToken to id)
    }
    private fun seek(long:Boolean){
        try {
            val p=player()
            if(p==null || source!=p.id){reset();return}
            val target=steps.jump(SystemClock.elapsedRealtime(),p.position,p.duration,long) ?: return
            p.controller.transportControls.seekTo(target)
            status="sent"
        } catch (_:Exception){status="unavailable";reset()}
    }
    override fun onKeyEvent(event:KeyEvent):Boolean {
        val sign=when(event.keyCode){
            KeyEvent.KEYCODE_DPAD_LEFT -> -1
            KeyEvent.KEYCODE_DPAD_RIGHT -> 1
            else -> {if(event.action==KeyEvent.ACTION_DOWN)reset();return false}
        }
        if(event.action==KeyEvent.ACTION_UP){
            if(steps.direction!=sign || event.downTime!=downTime)return false
            handler.removeCallbacks(hold)
            if(!event.isCanceled) seek(event.eventTime-downTime>=1000)
            steps.up()
            return true
        }
        if(event.action!=KeyEvent.ACTION_DOWN)return false
        if(event.repeatCount>0)return steps.direction==sign && event.downTime==downTime
        handler.removeCallbacks(hold)
        val p=try { player() } catch (_:Exception){null}
        if(p==null){reset();return false}
        if(source!=p.id)reset()
        source=p.id
        downTime=event.downTime
        steps.down(sign)
        handler.postAtTime(hold,downTime+1000)
        return true
    }
}
