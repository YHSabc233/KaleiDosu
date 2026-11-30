#!/bin/bash
# 在 arm64 Ubuntu 上准备 APK 构建工具链。
# 原因：Google 官方 build-tools 只有 x86_64 二进制，本机跑不了；
# 改用发行版自带的 aapt2 / zipalign / apksigner，d8 用官方 jar（Java 跨架构）。
set -e

SDK=${1:-/root/android-sdk}
DL=${DL:-/tmp/sdkdl}
MIRROR=${MIRROR:-https://mirrors.cloud.tencent.com/AndroidSDK}

mkdir -p "$SDK/android-14" "$SDK/android-34" "$DL"

echo "== 安装原生工具（aapt 包内含 aapt2）=="
apt-get update -qq
apt-get install -y -qq --no-install-recommends aapt zipalign apksigner

echo "== 取 d8（官方 jar）=="
[ -f "$DL/build-tools_r34-linux.zip" ] || curl -sS -o "$DL/build-tools_r34-linux.zip" "$MIRROR/build-tools_r34-linux.zip"
[ -f "$SDK/android-14/lib/d8.jar" ] || unzip -q -o "$DL/build-tools_r34-linux.zip" -d "$SDK"

echo "== 取 android.jar（aapt2 2.19 只认到 API 32）=="
[ -f "$DL/platform-32_r01.zip" ] || curl -sS -o "$DL/platform-32_r01.zip" "$MIRROR/platform-32_r01.zip"
[ -f "$SDK/android-34/android.jar" ] || unzip -q -o -j "$DL/platform-32_r01.zip" android-12/android.jar -d "$SDK/android-34"

echo "== 替换 x86_64 二进制为原生/Java 版本 =="
BT="$SDK/android-14"
ln -sf /usr/bin/aapt2 "$BT/aapt2"
ln -sf /usr/bin/aapt "$BT/aapt"
ln -sf /usr/bin/zipalign "$BT/zipalign"
ln -sf /usr/bin/apksigner "$BT/apksigner"
printf '#!/bin/sh\nexec java -cp "$(dirname "$0")/lib/d8.jar" com.android.tools.r8.D8 "$@"\n' > "$BT/d8"
chmod +x "$BT/d8"

echo "== 自检 =="
"$BT/aapt2" version
"$BT/d8" --version | head -1
"$BT/apksigner" version
ls -lh "$SDK/android-34/android.jar"
