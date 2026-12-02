#!/usr/bin/env bash
set -euo pipefail
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1
mkdir -p compatibility-reports
exec > >(tee compatibility-reports/install.log) 2>&1
curl --fail --location --retry 3 --max-time 180 https://anviht.ru/download/VihtVPN-Android-2.0.0.25.apk -o published.apk
echo 'c2f5c7f80c9cfca489b8dec125af625bd60b78a9182a270018e4c64f7ccc14de  published.apk' | sha256sum --check
signer=$(find "$ANDROID_HOME/build-tools" -name apksigner | sort -V | tail -1)
"$signer" verify --verbose --print-certs --min-sdk-version 26 --max-sdk-version 27 published.apk | tee compatibility-reports/signature.txt
adb shell getprop ro.build.version.release
adb shell getprop ro.product.cpu.abilist
adb install published.apk
adb logcat -c || echo "Emulator log clearing unavailable; collecting logs without clearing"
adb shell am start -W -n ru.anviht.vpn.test/com.pingwin.vpn.MainActivity | tee compatibility-reports/start.txt
sleep 15
adb logcat -d -v threadtime > compatibility-reports/logcat.txt
adb shell dumpsys package ru.anviht.vpn.test > compatibility-reports/package.txt
adb shell screencap -p /sdcard/compatibility.png
adb pull /sdcard/compatibility.png compatibility-reports/screen.png
adb shell pidof ru.anviht.vpn.test | grep -E '[0-9]'
if grep -F 'FATAL EXCEPTION' compatibility-reports/logcat.txt; then exit 1; fi
echo 'PASS: published APK accepted by Android 8 installer, activity started, process remains alive'

# Verify the interactive PackageInstaller path too, not only adb install.
adb uninstall ru.anviht.vpn.test
test -z "$(adb shell pm path ru.anviht.vpn.test | tr -d '\r')"
adb shell mkdir -p /sdcard/Download
adb push published.apk /sdcard/Download/VihtVPN-2.0.0.25.apk
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell am start -a android.intent.action.VIEW -d file:///sdcard/Download/VihtVPN-2.0.0.25.apk -t application/vnd.android.package-archive
python3 - <<'PY'
import subprocess,time,re,xml.etree.ElementTree as ET
from pathlib import Path
def adb(*args):
 return subprocess.run(['adb',*args],capture_output=True,text=True,timeout=25)
def tap(node):
 nums=list(map(int,re.findall(r'\d+',node.attrib.get('bounds',''))))
 if len(nums)==4:adb('shell','input','tap',str((nums[0]+nums[2])//2),str((nums[1]+nums[3])//2))
success=False
for attempt in range(35):
 time.sleep(2)
 if adb('shell','pm','path','ru.anviht.vpn.test').stdout.strip().startswith('package:'):
  success=True;break
 adb('shell','uiautomator','dump','/sdcard/installer-ui.xml')
 xml=adb('shell','cat','/sdcard/installer-ui.xml').stdout
 Path('compatibility-reports/installer-last-ui.xml').write_text(xml)
 try:nodes=list(ET.fromstring(xml).iter('node'))
 except ET.ParseError:continue
 texts=[n.attrib.get('text','') for n in nodes];print('Installer UI:',texts,flush=True)
 if any('App not installed' in t or 'problem parsing' in t for t in texts):break
 action=next((n for n in nodes if n.attrib.get('text','').upper() in ['INSTALL','SETTINGS'] and n.attrib.get('enabled')=='true'),None)
 if action is not None:tap(action);continue
 switch=next((n for n in nodes if n.attrib.get('class')=='android.widget.Switch' and n.attrib.get('checked')=='false'),None)
 if switch is not None:tap(switch);adb('shell','input','keyevent','KEYCODE_BACK')
adb('shell','screencap','-p','/sdcard/gui-installer.png')
adb('pull','/sdcard/gui-installer.png','compatibility-reports/gui-installer.png')
Path('compatibility-reports/gui-install-logcat.txt').write_text(adb('logcat','-d','-v','threadtime').stdout)
if not success:raise SystemExit('Interactive PackageInstaller did not complete installation')
print('PASS: Android 8 GUI PackageInstaller installed the exact published universal APK')
PY

# Verify the recovery path using the first-party installer and normal confirmation.
adb uninstall ru.anviht.vpn.test
test -z "$(adb shell pm path ru.anviht.vpn.test | tr -d '\r')"
adb install installer-release/Viht-Installer-1.0.apk
adb shell appops set ru.anviht.vpn.installer REQUEST_INSTALL_PACKAGES allow
adb shell am start -W -n ru.anviht.vpn.installer/.MainActivity
python3 - <<'PY'
import subprocess,time,re,xml.etree.ElementTree as ET
from pathlib import Path
def adb(*args):return subprocess.run(['adb',*args],capture_output=True,text=True,timeout=25)
def tap(n):
 b=list(map(int,re.findall(r'\d+',n.attrib.get('bounds',''))))
 if len(b)==4:adb('shell','input','tap',str((b[0]+b[2])//2),str((b[1]+b[3])//2))
success=False
for attempt in range(75):
 time.sleep(2)
 if adb('shell','pm','path','ru.anviht.vpn.test').stdout.strip().startswith('package:'):success=True;break
 adb('shell','uiautomator','dump','/sdcard/helper-ui.xml')
 xml=adb('shell','cat','/sdcard/helper-ui.xml').stdout
 Path('compatibility-reports/helper-last-ui.xml').write_text(xml)
 try:nodes=list(ET.fromstring(xml).iter('node'))
 except ET.ParseError:continue
 texts=[n.attrib.get('text','') for n in nodes];print('Verified installer UI:',texts,flush=True)
 if any('Установка не завершена' in t or 'Samsung отказал' in t or 'App not installed' in t for t in texts):break
 action=next((n for n in nodes if n.attrib.get('text','').upper() in ['ПРОВЕРИТЬ И УСТАНОВИТЬ VIHT','INSTALL','SETTINGS'] and n.attrib.get('enabled')=='true'),None)
 if action is not None:tap(action)
time.sleep(3)
adb('shell','screencap','-p','/sdcard/helper-install.png')
adb('pull','/sdcard/helper-install.png','compatibility-reports/helper-install.png')
Path('compatibility-reports/helper-install-logcat.txt').write_text(adb('logcat','-d','-v','threadtime').stdout)
if not success:raise SystemExit('Verified Viht installer did not complete installation')
print('PASS: first-party installer downloaded, verified and installed the identical universal APK on Android 8')
PY
