#!/bin/bash
# 雙擊即可在瀏覽器開啟本站。YouTube 不允許從本機檔案（file://）直接播放，所以要用本機伺服器。
# 若本機 8032 的背景伺服器已在執行，直接開啟瀏覽器而不重複啟動；否則以本機專用伺服器啟動。
cd "$(dirname "$0")" || exit 1
PORT=8032
if lsof -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1 && curl -fsS --max-time 2 "http://127.0.0.1:$PORT/" 2>/dev/null | grep -q "HzMe"; then
  echo "本機網站伺服器已在執行中，已直接開啟 http://127.0.0.1:$PORT/"
  open "http://127.0.0.1:$PORT/"
  exit 0
fi
while lsof -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT + 1)); done
PYTHON="/opt/homebrew/bin/python3"
[ -x "$PYTHON" ] || PYTHON="python3"
(sleep 1 && open "http://127.0.0.1:$PORT/") &
if [ -f "$PWD/tools/serve.py" ]; then
  exec "$PYTHON" -B "$PWD/tools/serve.py" --bind 127.0.0.1 --port "$PORT" --dir "$PWD"
else
  exec "$PYTHON" -B -m http.server "$PORT" --bind 127.0.0.1
fi
