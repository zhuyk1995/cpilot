#!/usr/bin/env bash
# 把安装包 + 更新清单发布到自家静态目录（Git Bash / macOS / Linux 都能跑）。
#
# 用法：
#   CPILOT_DL_HOST=root@1.2.3.4 \
#   CPILOT_DL_DIR=/var/www/share/cpilot \
#   CPILOT_DL_BASE_URL=https://share.callfansai.com/cpilot \
#   bash scripts/deploy-update.sh release/CPilot-Setup-0.1.0-dev.202611260937.b75d920-x64.exe
#
# 可选：
#   CPILOT_DL_USER_HOME  远端 home，用来先上传再 sudo mv（默认 /home/<user>，给了就用）
#   SKIP_MANIFEST=1      只传包，不动 latest.json（灰度时先传包再放清单）
#
# 顺序很重要：默认「先传安装包 → 校验可访问 → 最后放清单」。
# 反过来的话，用户会先看到一个下不到的新版本。

set -euo pipefail

: "${CPILOT_DL_HOST:?缺少 CPILOT_DL_HOST，例如 root@1.2.3.4}"
: "${CPILOT_DL_DIR:?缺少 CPILOT_DL_DIR，例如 /var/www/share/cpilot}"
: "${CPILOT_DL_BASE_URL:?缺少 CPILOT_DL_BASE_URL，例如 https://share.callfansai.com/cpilot}"

if [ "$#" -eq 0 ]; then
  echo "✖ 至少给一个安装包路径"
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

FILES=("$@")
for f in "${FILES[@]}"; do
  [ -f "$f" ] || { echo "✖ 找不到文件：$f"; exit 1; }
done

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

# 1) 生成清单（同时打印 sha256）
MANIFEST_ARGS=()
for f in "${FILES[@]}"; do MANIFEST_ARGS+=(--file "$f"); done
node scripts/make-update-manifest.mjs "${MANIFEST_ARGS[@]}" \
  --base-url "$CPILOT_DL_BASE_URL" \
  --out "$STAGE/latest.json"

# 2) 先传安装包
echo "→ 上传安装包到 $CPILOT_DL_HOST:$CPILOT_DL_DIR"
scp -C "${FILES[@]}" "$CPILOT_DL_HOST:$CPILOT_DL_DIR/"

# 3) 逐个校验可访问且长度一致
#    普通静态服务用 HEAD 就够；HFS 这类可能不支持 HEAD，退化成 Range 请求读 Content-Range 里的总长度。
probe_length() {
  local url="$1" len total
  len="$(curl -fsSI "$url" 2>/dev/null | tr -d '\r' | awk 'tolower($1)=="content-length:"{print $2; exit}')"
  if [ -n "${len:-}" ]; then
    echo "$len"
    return
  fi
  # Content-Range: bytes 0-0/124342504 → 取斜杠后面的总长度（注意 $2 是 bytes，不是长度）
  total="$(curl -fsS -r 0-0 -D - -o /dev/null --max-time 15 "$url" 2>/dev/null \
    | tr -d '\r' | awk 'tolower($1)=="content-range:"{n=split($0,a,"/"); if(n>1){gsub(/[^0-9]/,"",a[2]); print a[2]; exit}}')"
  echo "${total:-}"
}

echo "→ 校验下载地址"
for f in "${FILES[@]}"; do
  name="$(basename "$f")"
  url="$CPILOT_DL_BASE_URL/$name"
  remote_len="$(probe_length "$url")"
  local_len="$(wc -c < "$f" | tr -d '[:space:]')"
  if [ "$remote_len" != "$local_len" ]; then
    echo "✖ $url 长度不一致：远端 ${remote_len:-无} / 本地 $local_len"
    echo "  常见原因：路径拼错、被 CDN/反代压缩、HFS 端口没放行、文件还在上传中。"
    exit 1
  fi
  echo "  ✔ $name ($local_len B)"
done

# 4) 最后才让清单指向新版本
if [ "${SKIP_MANIFEST:-0}" = "1" ]; then
  echo "→ 已跳过 latest.json（SKIP_MANIFEST=1）"
else
  echo "→ 发布 latest.json"
  scp -C "$STAGE/latest.json" "$CPILOT_DL_HOST:$CPILOT_DL_DIR/latest.json"
  echo "→ 校验清单"
  curl -fsS "$CPILOT_DL_BASE_URL/latest.json" | head -20
fi

echo
echo "完成。客户端下次检查（启动 20 秒后 / 每 6 小时 / 托盘「检查更新」）即可感知。"
