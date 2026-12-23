#!/bin/bash
# 雙擊即可在瀏覽器開啟本站。YouTube 不允許從本機檔案（file://）直接播放，所以要用本機伺服器。
# 只有這台電腦連得到；關掉這個視窗就會停止。
cd "$(dirname "$0")" || exit 1
PORT=8032
while lsof -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT + 1)); done
(sleep 1 && open "http://127.0.0.1:$PORT/") &
python3 -m http.server "$PORT" --bind 127.0.0.1
