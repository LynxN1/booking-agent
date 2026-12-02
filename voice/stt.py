# /// script
# requires-python = "==3.12.*"
# dependencies = ["faster-whisper==1.2.1", "av==15.1.0"]
# ///
"""Transcribe one audio file to English text and print it to stdout."""

import os
import sys

from faster_whisper import WhisperModel

# CPU by default, so the agent runs on any machine; short voice notes take a few seconds.
model = WhisperModel(
    os.environ.get("WHISPER_MODEL", "small.en"),
    device=os.environ.get("WHISPER_DEVICE", "cpu"),
    compute_type="int8",
)
segments, _ = model.transcribe(sys.argv[1], language="en", vad_filter=True)
print(" ".join(segment.text.strip() for segment in segments))
