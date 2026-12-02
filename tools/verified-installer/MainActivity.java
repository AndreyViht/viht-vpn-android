package ru.anviht.vpn.installer;

import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;

public class MainActivity extends Activity {
    static final String APP = "ru.anviht.vpn.test";
    static final String URL = "https://anviht.ru/download/VihtVPN-Android-2.0.0.25.apk";
    static final String HASH = "c2f5c7f80c9cfca489b8dec125af625bd60b78a9182a270018e4c64f7ccc14de";
    static final String CERT = "d0b6089540fa9af2a4a0a6b99140ca7f168c70e05df849b5abef4bed51fb1d66";
    static final long SIZE = 136857420L;
    private TextView status;
    private Button install;
    private volatile boolean busy;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(10,17,29));
        getWindow().setNavigationBarColor(Color.rgb(10,17,29));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(24),dp(32),dp(24),dp(24));
        content.setBackgroundColor(Color.rgb(10,17,29));
        TextView title = text("Установка Viht",26);
        content.addView(title);
        content.addView(text("Общий APK 2.0.0.25\nПроверка загрузки и причины отказа установки. Данные приложения не удаляются.",16));
        status = text("Готово к проверке.",16);
        status.setTextIsSelectable(true);
        status.setPadding(0,dp(24),0,dp(24));
        content.addView(status);
        install = new Button(this); install.setText("Проверить и установить Viht");
        install.setOnClickListener(v -> begin()); content.addView(install);
        Button copy = new Button(this); copy.setText("Скопировать результат");
        copy.setOnClickListener(v -> ((android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE))
            .setPrimaryClip(ClipData.newPlainText("Установка Viht",status.getText())));
        content.addView(copy);
        Button open = new Button(this); open.setText("Открыть Viht");
        open.setOnClickListener(v -> { Intent i=getPackageManager().getLaunchIntentForPackage(APP);
            if(i!=null) startActivity(i); else show("Viht пока не установлен."); });
        content.addView(open);
        ScrollView scroll=new ScrollView(this); scroll.setFillViewport(true); scroll.addView(content);setContentView(scroll);
    }
    @Override public void onResume() {
        super.onResume();
        readResult();
    }
    @Override public void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); readResult(); }
    private void readResult() {
        String result=getSharedPreferences("install",0).getString("result",null);
        if(result!=null) { busy=false; install.setEnabled(true); show(result); }
        else if(getSharedPreferences("install",0).getBoolean("pending",false)) {
            busy=true; install.setEnabled(false); show("Файл проверен. Ожидается результат системной установки Viht.");
        }
    }
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private TextView text(String value,int size){TextView t=new TextView(this);t.setText(value);t.setTextSize(size);t.setTextColor(Color.WHITE);t.setPadding(0,dp(8),0,dp(8));return t;}
    private void show(String value){runOnUiThread(() -> status.setText(value));}
    static String hex(byte[] value){StringBuilder s=new StringBuilder();for(byte b:value)s.append(String.format(java.util.Locale.ROOT,"%02x",b&255));return s.toString();}
    private void begin(){
        if(busy)return;
        if(Build.VERSION.SDK_INT>=26 && !getPackageManager().canRequestPackageInstalls()){
            show("Разрешите установку из этого источника. Затем вернитесь и нажмите «Проверить и установить Viht».");
            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())));return;
        }
        busy=true;install.setEnabled(false);getSharedPreferences("install",0).edit().remove("result").putBoolean("pending",false).apply();
        new Thread(() -> {
            File apk=new File(getCacheDir(),"viht-verified.apk");int sessionId=-1;
            try{
                show("Проверка телефона: "+Build.MODEL+", Android "+Build.VERSION.RELEASE+".\nСкачивание проверенного APK…");
                MessageDigest digest=MessageDigest.getInstance("SHA-256");long bytes=0,last=0;
                HttpURLConnection connection=(HttpURLConnection)new java.net.URL(URL).openConnection();
                connection.setConnectTimeout(20000);connection.setReadTimeout(30000);
                connection.setRequestProperty("Accept-Encoding","identity");
                try{
                    if(connection.getResponseCode()!=200)throw new IOException("HTTP "+connection.getResponseCode());
                    try(InputStream in=connection.getInputStream();FileOutputStream out=new FileOutputStream(apk)){
                        byte[] buffer=new byte[65536];int n;
                        while((n=in.read(buffer))!=-1){bytes+=n;if(bytes>SIZE)throw new IOException("Неожиданный размер APK");digest.update(buffer,0,n);out.write(buffer,0,n);
                            if(SystemClock.elapsedRealtime()-last>500){show("Скачивание Viht: "+bytes*100/SIZE+"%\n"+bytes/1048576+" / "+SIZE/1048576+" МБ");last=SystemClock.elapsedRealtime();}}
                        out.getFD().sync();
                    }
                }finally{connection.disconnect();}
                if(bytes!=SIZE || !hex(digest.digest()).equals(HASH))throw new IOException("Файл загрузился не полностью или повреждён. Установка не запускалась; повторите загрузку.");
                PackageInfo archive=getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(),PackageManager.GET_SIGNATURES);
                if(archive==null || !APP.equals(archive.packageName) || archive.signatures==null || archive.signatures.length!=1 ||
                    !hex(MessageDigest.getInstance("SHA-256").digest(archive.signatures[0].toByteArray())).equals(CERT))throw new IOException("Android не подтвердил пакет или исходную подпись Viht.");
                try{
                    PackageInfo existing=getPackageManager().getPackageInfo(APP,PackageManager.GET_SIGNATURES);
                    if(existing.signatures==null || existing.signatures.length!=1 || !hex(MessageDigest.getInstance("SHA-256").digest(existing.signatures[0].toByteArray())).equals(CERT))
                        throw new IOException("CONFLICT_SIGNATURE: на телефоне уже есть Viht с другой подписью. Данные не удалены.");
                    if(existing.versionCode>archive.versionCode)throw new IOException("VERSION_DOWNGRADE: на телефоне уже установлена более новая версия Viht. Она не изменена.");
                }catch(PackageManager.NameNotFoundException absent){}
                PackageInstaller manager=getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params=new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(APP);params.setSize(SIZE);params.setInstallLocation(PackageInfo.INSTALL_LOCATION_INTERNAL_ONLY);
                sessionId=manager.createSession(params);
                try(PackageInstaller.Session session=manager.openSession(sessionId)){
                    try(InputStream in=new FileInputStream(apk);OutputStream out=session.openWrite("base.apk",0,SIZE)){
                        byte[] buffer=new byte[65536];int n;while((n=in.read(buffer))!=-1)out.write(buffer,0,n);session.fsync(out);
                    }
                    Intent result=new Intent(this,InstallResultReceiver.class);
                    int flags=PendingIntent.FLAG_UPDATE_CURRENT;if(Build.VERSION.SDK_INT>=31)flags|=0x02000000;
                    PendingIntent pending=PendingIntent.getBroadcast(this,sessionId,result,flags);
                    show("Размер, SHA-256 и подпись подтверждены.\nПодтвердите установку в системном окне Samsung.");
                    getSharedPreferences("install",0).edit().putBoolean("pending",true).commit();
                    session.commit(pending.getIntentSender());sessionId=-1;
                }
            }catch(Exception e){
                String result="Установка не завершена.\n"+Build.MODEL+" · Android "+Build.VERSION.RELEASE+"\n"+e.getClass().getSimpleName()+": "+e.getMessage();
                getSharedPreferences("install",0).edit().putString("result",result).putBoolean("pending",false).apply();show(result);
                if(sessionId!=-1)try{getPackageManager().getPackageInstaller().abandonSession(sessionId);}catch(Exception ignored){}
            }finally{apk.delete();runOnUiThread(() -> {
                busy=getSharedPreferences("install",0).getBoolean("pending",false);install.setEnabled(!busy);
            });}
        },"Viht-verified-install").start();
    }
}
