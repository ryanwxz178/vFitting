#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
if [[ ! -f "$root/dist/index.html" ]]; then
  echo "请先执行 npm run build 生成 dist/index.html" >&2
  exit 1
fi

# Optional local tool paths, kept out of Git and the APK.
if [[ -f "$root/.env.android.local" ]]; then
  source "$root/.env.android.local"
fi
if [[ -z "${ANDROID_HOME:-}" ]]; then
  for sdk in "${ANDROID_SDK_ROOT:-}" "$HOME/Library/Android/sdk" "$HOME/Android/Sdk"; do
    if [[ -f "$sdk/platforms/android-35/android.jar" ]]; then
      export ANDROID_HOME="$sdk"
      break
    fi
  done
fi
gradle="${GRADLE_BIN:-$(command -v gradle || true)}"
if [[ -z "$gradle" ]]; then
  echo "未找到 Gradle，请安装 Gradle 8.7 并设置 GRADLE_BIN" >&2
  exit 1
fi
"$gradle" -p "$root/android" :app:assembleDebug "$@"
echo "APK 生成于 $root/android/app/build/outputs/apk/debug/app-debug.apk"
