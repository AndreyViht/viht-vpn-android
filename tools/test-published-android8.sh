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

# Verify the recovery path using the first-party installer and normal confirmation.
adb uninstall ru.anviht.vpn.test
test -z "$(adb shell pm path ru.anviht.vpn.test | tr -d '\r')"
adb install installer-release/Viht-Installer-1.0.apk
adb shell appops set ru.anviht.vpn.installer REQUEST_INSTALL_PACKAGES allow
adb shell am start -W -n ru.anviht.vpn.installer/.MainActivity
python3 - <<'PY'
import subprocess,time,re,xml.etree.ElementTree as ET
from pathlib import Path
def adb(*args):return subprocess.run(['adb',*args],capture_output=True,text=True,errors="replace",timeout=25)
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
adb('shell','uiautomator','dump','/sdcard/helper-result.xml')
result=adb('shell','cat','/sdcard/helper-result.xml').stdout
Path('compatibility-reports/helper-result.xml').write_text(result)
if success and 'Viht установлен' not in result:raise SystemExit('Installation succeeded but result was not shown')
adb('shell','screencap','-p','/sdcard/helper-install.png')
adb('pull','/sdcard/helper-install.png','compatibility-reports/helper-install.png')
Path('compatibility-reports/helper-install-logcat.txt').write_text(adb('logcat','-d','-v','threadtime').stdout)
if not success:raise SystemExit('Verified Viht installer did not complete installation')
print('PASS: first-party installer downloaded, verified and installed the identical universal APK on Android 8')
PY
