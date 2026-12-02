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
