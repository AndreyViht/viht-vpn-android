#!/usr/bin/env bash
set -euo pipefail
# Never uninstall or seed fixtures on a physical/user device.
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = "1"
test "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" = "33"
mkdir -p app/build/reports/installability
exec > >(tee app/build/reports/installability/android13-install-upgrade.log) 2>&1
abis=$(adb shell getprop ro.product.cpu.abilist | tr -d '\r')
echo "Android 13 device ABIs: $abis"
abi=""
case ",$abis," in
  *,x86,*) abi=x86 ;;
  *,armeabi-v7a,*) abi=armeabi-v7a ;;
esac
echo "Installation ABI override: ${abi:-system-default (no 32-bit ABI advertised)}"
apk=app/build/outputs/apk/distribution/app-distribution.apk
previous=app/build/previous-universal-22.apk
curl --fail --location --retry 3 --max-time 180 -o "$previous" https://github.com/AndreyViht/viht-vpn-android/releases/download/v2.0.0.22/VihtVPN-Android-2.0.0.22.apk
echo "1d4aaa88daa298141047739191b136135b1104a72a713dad31190d875bcaa125  $previous" | sha256sum --check
install_apk() {
  local mode=$1 file=$2
  local args=(adb install)
  if [ "$mode" = update ]; then args+=(-r); fi
  if [ -n "$abi" ]; then args+=(--abi "$abi"); fi
  args+=("$file")
  "${args[@]}"
}
run_test() {
  local class=$1
  local out
  local args=(adb shell am instrument -w -r)
  if [ -n "$abi" ]; then args+=(--abi "$abi"); fi
  args+=(-e upgradeFromVersion "${oldVersion:-2.0.0.22}" -e installScenario true -e class "$class" ru.anviht.vpn.test.test/androidx.test.runner.AndroidJUnitRunner)
  out=$("${args[@]}")
  printf '%s\n' "$out"
  grep -F 'OK (1 test)' <<< "$out"
  if grep -F 'INSTRUMENTATION_STATUS_CODE: -3' <<< "$out"; then return 1; fi
}
adb uninstall ru.anviht.vpn.test
install_apk fresh "$apk"
run_test com.pingwin.vpn.InstallationUpgradeTest#finalApkInstallsAndActivityStarts
if [ -n "$abi" ]; then
  run_test com.pingwin.vpn.Native32BitInstallTest
fi
for oldVersion in 2.0.0.22 2.0.0.26; do
  if [ "$oldVersion" = 2.0.0.26 ]; then
    previous=app/build/previous-universal-26.apk
    curl --fail --location --retry 3 --max-time 180 -o "$previous" https://github.com/AndreyViht/viht-vpn-android/releases/download/v2.0.0.26/VihtVPN-Android-2.0.0.26.apk
    echo "f86280e7acfa720bcfc011fc0aed4f55dfd10a2b810a5945136d289770b966de  $previous" | sha256sum --check
  fi
  adb uninstall ru.anviht.vpn.test
  install_apk fresh "$previous"
  run_test com.pingwin.vpn.InstallationUpgradeTest#writeOldVersionMarker
  install_apk update "$apk"
  run_test com.pingwin.vpn.InstallationUpgradeTest#upgradePreservesExistingAppData
  run_test com.pingwin.vpn.InstallationUpgradeTest#finalApkInstallsAndActivityStarts
done
echo 'PASS: final distribution APK fresh install and signed updates from 2.0.0.22 and 2.0.0.26 with preserved data'
