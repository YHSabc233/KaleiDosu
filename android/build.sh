#!/bin/bash
# 只负责编译 APK，参数从环境变量读：
#   VERSION_CODE / VERSION_NAME / OUT
set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
SDK=${ANDSDK:-/tmp/andsdk}
BT=$SDK/android-14
AJAR=$SDK/android-34/android.jar
B=$ROOT/build

export JAVA_HOME=${JAVA_HOME:-/root/.sdkman/candidates/java/current}
export PATH="$JAVA_HOME/bin:$PATH"

: "${VERSION_CODE:?缺少 VERSION_CODE}"
: "${VERSION_NAME:?缺少 VERSION_NAME}"
OUT=${OUT:-$ROOT/osuweb-v${VERSION_NAME}-android.apk}

if [ ! -x "$BT/aapt2" ] || [ ! -f "$AJAR" ]; then
  echo "找不到 Android SDK 工具链：$SDK（可用 ANDSDK 指定）" >&2
  exit 1
fi

cd "$ROOT"
# assets 是构建产物，需先跑 release.sh 同步
if [ ! -f assets/index.html ]; then
  echo "assets/index.html 不存在：先跑 ./release.sh <版本号> 或手动同步 web/" >&2
  exit 1
fi
rm -rf "$B"
mkdir -p "$B/gen" "$B/classes" "$B/dex"

echo "== [1/7] aapt2 compile =="
"$BT/aapt2" compile --dir res -o "$B/res.zip"

echo "== [2/7] aapt2 link =="
"$BT/aapt2" link -o "$B/base.apk" \
  -I "$AJAR" \
  --manifest AndroidManifest.xml \
  -R "$B/res.zip" \
  -A assets \
  --java "$B/gen" \
  --min-sdk-version 21 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  --auto-add-overlay

echo "== [3/7] javac =="
find java "$B/gen" -name '*.java' > "$B/sources.txt"
javac -encoding UTF-8 -source 8 -target 8 \
  -bootclasspath "$AJAR" -classpath "$AJAR" \
  -d "$B/classes" @"$B/sources.txt" > "$B/javac.log" 2>&1 || {
    cat "$B/javac.log"; exit 1;
  }
if grep -aqE "error:|错误:" "$B/javac.log"; then
  echo "javac 有报错，中止"; cat "$B/javac.log"; exit 1
fi

echo "== [4/7] d8 =="
find "$B/classes" -name '*.class' > "$B/classes.txt"
"$BT/d8" --lib "$AJAR" --min-api 21 --output "$B/dex" @"$B/classes.txt" > "$B/d8.log" 2>&1 || {
  cat "$B/d8.log"; exit 1;
}

echo "== [5/7] 插入 classes.dex =="
cp "$B/base.apk" "$B/unsigned.apk"
cp "$B/dex/classes.dex" "$B/classes.dex"
cd "$B"
"$BT/aapt" add unsigned.apk classes.dex > /dev/null
cd "$ROOT"
unzip -l "$B/unsigned.apk" | grep -q classes.dex || { echo "classes.dex 未进包"; exit 1; }

echo "== [6/7] zipalign + apksigner =="
"$BT/zipalign" -f -p 4 "$B/unsigned.apk" "$B/aligned.apk"
KS=$ROOT/osu.keystore
"$BT/apksigner" sign --ks "$KS" --ks-key-alias osuweb \
  --ks-pass pass:osuweb2026 --key-pass pass:osuweb2026 \
  --v1-signing-enabled true --v2-signing-enabled true \
  --out "$OUT" "$B/aligned.apk"

echo "== [7/7] verify =="
"$BT/apksigner" verify --verbose "$OUT" | head -6
"$BT/zipalign" -c -p 4 "$OUT"
"$BT/aapt2" dump badging "$OUT" | head -3
rm -f "$OUT.idsig"
echo "APK: $OUT"
ls -lh "$OUT"
