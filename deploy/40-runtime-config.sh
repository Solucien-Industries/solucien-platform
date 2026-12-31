#!/bin/sh
# Writes the runtime configuration the SPA reads from window.__SOLUCIEN__ (no rebuild per environment).
set -eu
api_url="${API_URL:-http://localhost:4000}"
if [ "$(printf '%s' "$api_url" | wc -l)" -ne 0 ] || ! printf '%s\n' "$api_url" | grep -Eq '^https?://[A-Za-z0-9._:-]+(/[A-Za-z0-9._~:/@-]*)?$'; then
  echo "API_URL must be a valid http(s) URL without quotes, spaces, or special characters" >&2
  exit 1
fi
cat > /usr/share/nginx/html/config.js <<JS
window.__SOLUCIEN__ = { apiUrl: "${api_url}" };
JS
