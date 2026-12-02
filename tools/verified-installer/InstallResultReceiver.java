package ru.anviht.vpn.installer;
import android.content.*;
import android.content.pm.PackageInstaller;
import android.os.Build;

public class InstallResultReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context,Intent intent){
        int code=intent.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
        if(code==PackageInstaller.STATUS_PENDING_USER_ACTION){
            Intent confirmation=intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if(confirmation!=null){confirmation.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);context.startActivity(confirmation);}return;
        }
        String message=intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        String result=code==PackageInstaller.STATUS_SUCCESS?"Viht установлен. Нажмите «Открыть Viht».":
            "Samsung отказал в установке.\n"+Build.MODEL+" · Android "+Build.VERSION.RELEASE+"\nСтатус: "+code+"\nПричина Android: "+message;
        context.getSharedPreferences("install",0).edit().putString("result",result).putBoolean("pending",false).apply();
        context.startActivity(new Intent(context,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP));
    }
}
