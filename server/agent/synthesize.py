"""Local Supertonic 2 worker. One JSON line in, one base64 mono WAV out."""
import base64
import io
import json
import re
import sys
import wave
from pathlib import Path

import numpy as np
from supertonic import TTS

tts = TTS(model="supertonic-2", model_dir=Path.cwd(), auto_download=False,
          intra_op_num_threads=4, inter_op_num_threads=1)
style = tts.get_voice_style(voice_name="F1")
for line in sys.stdin.buffer:
    try:
        req = json.loads(line)
        # Mandarin punctuation and quotes frequently surround the example.
        text = req["text"].translate(str.maketrans("，。！？：；’", ",.!?:;'"))
        text = re.sub(r"[^a-zA-Z0-9가-힣ㄱ-ㅎㅏ-ㅣ .,!?:;'-]", " ", text).strip()
        if not text:
            raise ValueError("Empty fragment")
        audio, _ = tts.synthesize(text, style, lang=req["lang"],
                                  total_steps=6, speed=1.0)
        samples = np.clip(audio.ravel(), -1, 1)
        if not 0 < samples.size <= tts.sample_rate * 60 or not np.max(np.abs(samples)) > 0.001:
            raise ValueError("Invalid audio")
        out = io.BytesIO()
        with wave.open(out, "wb") as wav:
            wav.setparams((1, 2, tts.sample_rate, 0, "NONE", ""))
            wav.writeframes((samples * 32767).astype("<i2").tobytes())
        result = base64.b64encode(out.getvalue()).decode("ascii")
    except Exception:
        result = "-"
    print(result, flush=True)
