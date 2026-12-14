"""Transcribe one audio file with faster-whisper and print {"text", "language"} as JSON.

Usage: python3 transcribe.py audio.wav
Env: WHISPER_MODEL (default "small"), WHISPER_MODELS_DIR (where models are kept).
"""
import json
import os
import sys

from faster_whisper import WhisperModel


def main() -> None:
    model = WhisperModel(
        os.environ.get("WHISPER_MODEL", "small"),
        device="cpu",
        compute_type="int8",
        download_root=os.environ.get("WHISPER_MODELS_DIR") or None,
    )
    segments, info = model.transcribe(sys.argv[1], beam_size=1, vad_filter=True)
    text = " ".join(segment.text.strip() for segment in segments)
    print(json.dumps({"text": text, "language": info.language}))


if __name__ == "__main__":
    main()
