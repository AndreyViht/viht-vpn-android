#!/usr/bin/env bash
set -euo pipefail
# This harness removes fixture installations only on the dedicated Android 8 emulator.
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1
test "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" = 26
mkdir -p app/build/reports/installability/android8 app/build/install-fixture/classes app/build/install-fixture/dex
exec > >(tee app/build/reports/installability/android8/install.log) 2>&1
apk=app/build/outputs/apk/distribution/app-distribution.apk
analyzer=$(find "$ANDROID_HOME" -path '*/bin/apkanalyzer' | head -1)
version=$("$analyzer" manifest version-name "$apk")
"$analyzer" manifest print "$apk" > app/build/reports/installability/android8/manifest.xml
if grep -E 'android:(testOnly|debuggable)="true"' app/build/reports/installability/android8/manifest.xml; then exit 1; fi
grep -E 'installLocation="(internalOnly|1)"' app/build/reports/installability/android8/manifest.xml
tools=$(dirname "$(find "$ANDROID_HOME/build-tools" -name aapt2 | sort -V | tail -1)")
platform=$(find "$ANDROID_HOME/platforms" -name android.jar | sort -V | tail -1)
javac -source 8 -target 8 -bootclasspath "$platform:$tools/core-lambda-stubs.jar" -d app/build/install-fixture/classes tools/legacy-install-fixture/*.java
"$tools/d8" --lib "$platform" --min-api 26 --output app/build/install-fixture/dex $(find app/build/install-fixture/classes -name '*.class')
"$tools/aapt2" link --manifest tools/legacy-install-fixture/AndroidManifest.xml -I "$platform" -o app/build/install-fixture/unsigned.apk
zip -j app/build/install-fixture/unsigned.apk app/build/install-fixture/dex/classes.dex
"$tools/zipalign" -f 4 app/build/install-fixture/unsigned.apk app/build/install-fixture/aligned.apk
"$tools/apksigner" sign --ks "$VIHT_TEST_KEYSTORE" --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --out app/build/install-fixture/driver.apk app/build/install-fixture/aligned.apk
"$tools/apksigner" verify --min-sdk-version 26 --max-sdk-version 26 --verbose "$apk" > app/build/reports/installability/android8/signature.txt
adb install app/build/install-fixture/driver.apk
adb shell pm grant ru.anviht.installtest android.permission.READ_EXTERNAL_STORAGE
adb shell appops set ru.anviht.installtest REQUEST_INSTALL_PACKAGES allow
adb shell mkdir -p /sdcard/Download
adb push "$apk" /sdcard/Download/Viht-final.apk
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard

install_from_gui() {
  adb shell am start -S -n ru.anviht.installtest/.LaunchInstaller
  python3 - <<'PY'
import subprocess,time,re,xml.etree.ElementTree as ET
from pathlib import Path
report=Path('app/build/reports/installability/android8')
def adb(*args):return subprocess.run(['adb',*args],capture_output=True,text=True,errors='replace',timeout=25)
success=False
for attempt in range(50):
 time.sleep(2)
 adb('shell','uiautomator','dump','/sdcard/installer.xml')
 xml=adb('shell','cat','/sdcard/installer.xml').stdout
 (report/'installer-last.xml').write_text(xml)
 try:nodes=list(ET.fromstring(xml).iter('node'))
 except ET.ParseError:continue
 texts=[n.attrib.get('text','') for n in nodes];print('PackageInstaller:',texts,flush=True)
 if any('App not installed' in t or 'problem parsing' in t for t in texts):break
 if any(t=='App installed.' or t=='App installed' for t in texts):
  success=True
  done=next((n for n in nodes if n.attrib.get('text','').upper()=='DONE' and n.attrib.get('enabled')=='true'),None)
  if done is not None:
   b=list(map(int,re.findall(r'\d+',done.attrib['bounds'])))
   adb('shell','input','tap',str((b[0]+b[2])//2),str((b[1]+b[3])//2))
  break
 action=next((n for n in nodes if n.attrib.get('text','').upper() in ['INSTALL','NEXT'] and n.attrib.get('enabled')=='true'),None)
 if action is not None:
  b=list(map(int,re.findall(r'\d+',action.attrib['bounds'])))
  adb('shell','input','tap',str((b[0]+b[2])//2),str((b[1]+b[3])//2))
adb('shell','screencap','-p','/sdcard/installer-result.png')
adb('pull','/sdcard/installer-result.png',str(report/'installer-result.png'))
(report/'logcat.txt').write_text(adb('logcat','-d','-v','threadtime').stdout)
if not success:raise SystemExit('Stock PackageInstaller did not report successful installation')
print('PASS: stock Android 8 GUI PackageInstaller reported App installed')
PY
  adb shell dumpsys package ru.anviht.vpn.test | grep -F "versionName=$version"
  adb shell input keyevent KEYCODE_HOME
}
install_from_gui
adb uninstall ru.anviht.vpn.test
curl --fail --location --retry 3 --max-time 180 -o app/build/previous26.apk https://github.com/AndreyViht/viht-vpn-android/releases/download/v2.0.0.26/VihtVPN-Android-2.0.0.26.apk
echo 'f86280e7acfa720bcfc011fc0aed4f55dfd10a2b810a5945136d289770b966de  app/build/previous26.apk' | sha256sum --check
adb install app/build/previous26.apk
install_from_gui
echo 'PASS: final APK fresh install and signed upgrade through Android 8 GUI installer'
