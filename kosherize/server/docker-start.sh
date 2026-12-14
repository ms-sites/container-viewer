#!/bin/sh
# TikTok, Instagram and YouTube change often and yt-dlp keeps up, so take the
# newest yt-dlp on every start. A failed update keeps the version already installed.
timeout 90 pip install --no-cache-dir -q -U "yt-dlp[default,curl-cffi]" >/dev/null 2>&1 \
  && echo "yt-dlp $(yt-dlp --version)" || echo "yt-dlp update skipped"
exec node --disable-warning=ExperimentalWarning src/server.js
