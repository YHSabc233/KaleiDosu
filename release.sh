#!/bin/bash
# 一次出两个产物：网页版 zip + 安卓 APK
#   ./release.sh 0.9.0              # zip + apk，versionCode 自动 +1
#   ./release.sh 0.9.0 --zip-only   # 只出 zip（自己测页面用）
#   ./release.sh 0.9.0 --dry        # 只检查，不写文件
set -e

WS="$(cd "$(dirname "$0")" && pwd)"
WEB="$WS/web"
AND="$WS/android"
TOOLS="$WS/tools"
DIST="$WS/dist"
VER="${1:-}"
MODE="${2:-}"

if [ -z "$VER" ]; then
  echo "用法: ./release.sh <版本号> [--zip-only|--dry]" >&2
  exit 1
fi
if ! echo "$VER" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "版本号要写成 x.y.z，比如 0.9.0" >&2
  exit 1
fi

cd "$WS"
# 网页版/APK 要带上的文件：播放页 + 法律与第三方许可 + 更新日志 + 音效（第三方库走 CDN，不进 web/）
WEB_FILES=("$WEB/index.html" "$WEB/legal.html" "$WEB/THIRD_PARTY_NOTICES.md" "$WEB/changelog.json" "$WEB/maimai_hit.wav")
for f in "${WEB_FILES[@]}" "$WS/functions/api/search.js"; do
  [ -f "$f" ] || { echo "缺文件：${f#$WS/}" >&2; exit 1; }
done
# APK 靠 assets 里的同名文件离线兜底 CDN 请求，这两个自己维护，不从 web/ 同步
for f in "$AND/vendor/pixi.min.js" "$AND/vendor/jszip.min.js"; do
  [ -f "$f" ] || { echo "缺文件：${f#$WS/}（APK 断网会打不开）" >&2; exit 1; }
done

mkdir -p "$DIST"
ZIPOUT="$DIST/kaleidosu-v$VER.zip"
APKOUT="$DIST/kaleidosu-v$VER-android.apk"
CODE_FILE="$AND/.versioncode"
CODE=$(( $(cat "$CODE_FILE" 2>/dev/null || echo 1000) + 1 ))

echo "版本 $VER    versionCode $CODE"
[ "$MODE" = "--dry" ] && { echo "dry：不写任何文件"; exit 0; }

echo "== [1/3] 打包网页 zip =="
python3 "$TOOLS/pack_zip.py" "$ZIPOUT" "$WEB" apk
python3 - "$ZIPOUT" <<'PY'
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
for i in z.infolist():
    assert i.compress_type == 0 and i.create_system == 0 and i.extract_version == 10 and i.flag_bits == 0, i.filename
print("zip 条目:", ", ".join(f"{i.filename}({i.file_size}B)" for i in z.infolist()))
PY

if [ "$MODE" = "--zip-only" ]; then
  echo "zip: $ZIPOUT"
  exit 0
fi

echo "== [2/3] 同步 assets 并更新版本号 =="
# assets 同步：web/ 全部内容 + APK 专用的两个库（vendor/ → assets/）
# 先清空，避免删掉的文件残留
rm -rf "$AND/assets"
mkdir -p "$AND/assets"
cp "${WEB_FILES[@]}" "$AND/assets/"
cp -r "$WEB/css" "$WEB/js" "$WEB/img" "$WEB/audio" "$AND/assets/"
cp "$AND/vendor/pixi.min.js" "$AND/vendor/jszip.min.js" "$AND/assets/"
sed -i "s/android:versionCode=\"[0-9]*\"/android:versionCode=\"$CODE\"/; s/android:versionName=\"[^\"]*\"/android:versionName=\"$VER\"/" "$AND/AndroidManifest.xml"
grep -E 'versionCode|versionName' "$AND/AndroidManifest.xml"

echo "== [3/3] 编译 APK =="
VERSION_CODE=$CODE VERSION_NAME=$VER OUT="$APKOUT" ANDSDK="${ANDSDK:-/root/android-sdk}" bash "$AND/build.sh"

echo "$CODE" > "$CODE_FILE"

echo "== 发布安卓下载入口 =="
# 页面按钮读这个文件；APK 覆盖同名 latest，避免 web/ 里堆历史包
mkdir -p "$WEB/apk"
cp "$APKOUT" "$WEB/apk/kaleidosu-latest.apk"
python3 - "$WEB/apk/latest.json" "$APKOUT" "$VER" "$CODE" <<'PY'
import sys, json, hashlib, os
out, apk, ver, code = sys.argv[1:5]
data = open(apk, 'rb').read()
json.dump({
    "version": ver,
    "code": int(code),
    "file": "kaleidosu-latest.apk",
    "size": len(data),
    "sha256": hashlib.sha256(data).hexdigest(),
    "date": __import__('datetime').date.today().isoformat(),
}, open(out, 'w'), ensure_ascii=False, indent=2)
print("apk 入口:", out, len(data), "B")
PY

echo
echo "== 复核 =="
A=$(unzip -p "$APKOUT" assets/index.html | md5sum | cut -d' ' -f1)
B=$(md5sum "$WEB/index.html" | cut -d' ' -f1)
[ "$A" = "$B" ] && echo "assets/index.html 与 web/ 一致: $A" || { echo "页面不一致！"; exit 1; }
echo "zip: $ZIPOUT"
echo "apk: $APKOUT"