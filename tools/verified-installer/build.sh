#!/usr/bin/env bash
set -euo pipefail
src=tools/verified-installer
mkdir -p installer-build/classes installer-build/dex installer-release
platform=$(find "$ANDROID_HOME/platforms" -name android.jar | sort -V | tail -1)
tools=$(find "$ANDROID_HOME/build-tools" -name aapt2 | sort -V | tail -1)
tools=$(dirname "$tools")
test -f "$tools/core-lambda-stubs.jar"
javac -source 8 -target 8 -bootclasspath "$platform:$tools/core-lambda-stubs.jar" -d installer-build/classes "$src"/*.java
"$tools/d8" --lib "$platform" --min-api 21 --output installer-build/dex $(find installer-build/classes -name '*.class')
"$tools/aapt2" link --manifest "$src/AndroidManifest.xml" -I "$platform" -o installer-build/unsigned.apk
zip -j installer-build/unsigned.apk installer-build/dex/classes.dex
"$tools/zipalign" -f 4 installer-build/unsigned.apk installer-build/aligned.apk
test -n "$VIHT_TEST_SIGNING_KEYSTORE"
printf '%s' "$VIHT_TEST_SIGNING_KEYSTORE" | base64 --decode > installer-build/signing.keystore
chmod 600 installer-build/signing.keystore
trap 'rm -f installer-build/signing.keystore' EXIT
actual=$(keytool -exportcert -keystore installer-build/signing.keystore -storepass android -alias androiddebugkey | sha256sum | cut -d ' ' -f1)
test "$actual" = d0b6089540fa9af2a4a0a6b99140ca7f168c70e05df849b5abef4bed51fb1d66
"$tools/apksigner" sign --ks installer-build/signing.keystore --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --out installer-release/Viht-Installer-1.0.apk installer-build/aligned.apk
"$tools/apksigner" verify --verbose --print-certs --min-sdk-version 21 installer-release/Viht-Installer-1.0.apk > installer-release/signature.txt
"$tools/zipalign" -c -v 4 installer-release/Viht-Installer-1.0.apk > installer-release/alignment.txt
sha256sum installer-release/Viht-Installer-1.0.apk > installer-release/SHA256SUMS.txt
