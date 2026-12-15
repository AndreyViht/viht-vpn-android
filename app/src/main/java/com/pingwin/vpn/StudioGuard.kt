package com.pingwin.vpn

import android.app.KeyguardManager
import android.graphics.Color
import android.os.*
import android.view.*
import android.widget.*
import androidx.activity.result.contract.ActivityResultContracts
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat

class StudioGuard(private val c: MainActivity) {
    @Volatile private var cover:Button?=null
    private var stopped=0L
    private var asking=false
    private var passed=false
    private val request=c.registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()){ }
    fun requestWifi(){request.launch(arrayOf(android.Manifest.permission.ACCESS_COARSE_LOCATION,android.Manifest.permission.ACCESS_FINE_LOCATION))}
    private val prompt by lazy {
        BiometricPrompt(c,ContextCompat.getMainExecutor(c),object:BiometricPrompt.AuthenticationCallback(){
            override fun onAuthenticationSucceeded(result:BiometricPrompt.AuthenticationResult){
                asking=false;passed=true;stopped=0
                cover?.let{(it.parent as? ViewGroup)?.removeView(it)}
                cover=null
                c.window.decorView.findViewById<android.view.View>(android.R.id.content)?.let { root -> (root as? android.view.ViewGroup)?.getChildAt(0)?.visibility=View.VISIBLE }
                applyPrivacy()
            }
            override fun onAuthenticationError(errorCode:Int,errString:CharSequence){
                asking=false
                cover?.text="Viht ID\n\n"+errString+"\n\nРазблокировать"
            }
        })
    }
    fun applyPrivacy(){
        val o=Studio.config(c)
        val secure=o.optBoolean("secure")||cover!=null
        if(secure)c.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) else c.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        if(Build.VERSION.SDK_INT>=33)c.setRecentsScreenshotEnabled(!o.optBoolean("recent")&&!secure&&!o.optBoolean("lock"))
        else if(o.optBoolean("recent")||o.optBoolean("lock"))c.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }
    fun covered()=cover!=null
    fun stop(){if(!asking)stopped=SystemClock.elapsedRealtime()}
    fun resume(){
        applyPrivacy()
        val o=Studio.config(c)
        if(!o.optBoolean("lock")){passed=false;return}
        if(!c.getSystemService(KeyguardManager::class.java).isDeviceSecure){
            if(cover==null){
                cover=Button(c).apply{
                    text="Для входа восстановите блокировку экрана Android"
                    setBackgroundColor(Color.rgb(9,23,37));setTextColor(Color.WHITE)
                    setOnClickListener{c.startActivity(android.content.Intent(android.provider.Settings.ACTION_SECURITY_SETTINGS))}
                    c.window.decorView.findViewById<ViewGroup>(android.R.id.content)?.getChildAt(0)?.visibility=View.INVISIBLE
                c.addContentView(this,ViewGroup.LayoutParams(-1,-1))
                }
            }
            passed=false;return
        }
        if(!passed||stopped>0L&&SystemClock.elapsedRealtime()-stopped>=o.optInt("lockDelay",30)*1000L)show()
        stopped=0L
    }
    fun show(){
        if(asking)return
        if(!c.getSystemService(KeyguardManager::class.java).isDeviceSecure){
            android.widget.Toast.makeText(c,"Сначала включите защиту экрана Android",android.widget.Toast.LENGTH_LONG).show()
            return
        }
        passed=false
        if(cover==null){
            cover=Button(c).apply{
                text="❄  Viht ID\n\nРазблокировать"
                isAllCaps=false;textSize=19f;setTextColor(Color.WHITE);setBackgroundColor(Color.rgb(9,23,37))
                setOnClickListener{show()}
                c.window.decorView.findViewById<ViewGroup>(android.R.id.content)?.getChildAt(0)?.visibility=View.INVISIBLE
                c.addContentView(this,ViewGroup.LayoutParams(-1,-1))
                requestFocus()
            }
        }
        cover?.setOnClickListener{show()}
        applyPrivacy()
        asking=true
        runCatching{
            prompt.authenticate(BiometricPrompt.PromptInfo.Builder().setTitle("Вход в Viht ID")
                .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL).build())
        }.onFailure{asking=false;cover?.text="Повторить вход в Viht ID"}
    }
}
