FROM node:22-slim

# Video reading: ffmpeg for audio and frames, yt-dlp to download, faster-whisper for speech.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir "yt-dlp[default,curl-cffi]" faster-whisper
ENV PATH="/opt/venv/bin:$PATH" \
    WHISPER_PYTHON=/opt/venv/bin/python \
    WHISPER_MODELS_DIR=/opt/whisper-models

# Bake the speech model into the image so the first video is not slow.
# "small" understands English and Hebrew well; "base" is faster, "medium" more accurate.
ARG WHISPER_MODEL=small
ENV WHISPER_MODEL=${WHISPER_MODEL}
RUN python -c "from faster_whisper import WhisperModel; WhisperModel('${WHISPER_MODEL}', device='cpu', compute_type='int8', download_root='/opt/whisper-models')"

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production PORT=3000 DB_FILE=/data/kosherize.db
VOLUME /data
EXPOSE 3000
CMD ["sh", "docker-start.sh"]
