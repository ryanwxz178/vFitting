#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
if [ -f .env.android.local ]; then source .env.android.local; fi
adb_bin="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}/platform-tools/adb"
if [ ! -x "$adb_bin" ]; then adb_bin="$(command -v adb)"; fi
if ! "$adb_bin" shell pm path com.vfitting.app | grep '^package:' >/dev/null; then
  echo '请连接已安装个人版的手机，并在手机上确认 USB 调试授权。'
  exit 1
fi
if ! "$adb_bin" reverse --list | grep -E ' tcp:43991 tcp:43991$' >/dev/null; then
  "$adb_bin" reverse --no-rebind tcp:43991 tcp:43991
fi
echo '已连接手机 USB 试穿端口'
