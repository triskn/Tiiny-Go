"""Phone dictation. One bounded in-memory recording produces an editable draft only."""

import io
import json
import secrets
import struct
import wave

from urllib.parse import quote

from broker import MAX_CHARS, GrantError, ModelResponseError
from jobs import Fault

RATE = 16000
MIN_PCM = RATE * 2 * 3 // 10
MAX_PCM = RATE * 2 * 18
EMPTY = "No speech detected. Move closer to the microphone and try again."
BUSY = "Pocket is busy. Try recording again shortly."


def _unavailable(model):
    # Let the next normal poll supersede a cached "ready" without retrying audio.
    with model.guard:
        model.last = None
    return Fault(503, "asr_unavailable", "Voice input isn't ready. Check the speech model in TiinyOS.")


def audio_form(pcm):
    # Match the local TiinyTalk recognizer, with automatic language detection.
    recording = io.BytesIO()
    with wave.open(recording, "wb") as out:
        out.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        out.writeframes(pcm)
    boundary = "tg" + secrets.token_hex(16)
    switches = (
        "diarize", "speaker_diarization", "enable_speaker_diarization",
        "enable_speaker_embedding", "enable_forced_aligner", "enable_vad",
    )
    header = "".join(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\nfalse\r\n'
        for name in switches
    )
    header += (
        f'--{boundary}\r\nContent-Disposition: form-data; name="audio"; filename="request.wav"\r\n'
        "Content-Type: audio/wav\r\n\r\n"
    )
    return (
        header.encode() + recording.getvalue() + f"\r\n--{boundary}--\r\n".encode(),
        "multipart/form-data; boundary=" + boundary,
    )


def transcribe(model, pcm, authorize):
    if not MIN_PCM <= len(pcm) <= MAX_PCM or len(pcm) % 2:
        raise Fault(400, "audio", "Record between 0.3 and 18 seconds of audio.")
    # Suppress near-digital silence. This is not a speech detector.
    if not any(abs(sample) >= 48 for sample, in struct.iter_unpack("<h", pcm)):
        raise Fault(422, "silence", EMPTY)
    if not model.request_gate.acquire(blocking=False):
        raise Fault(429, "busy", BUSY)
    try:
        # Do not rely on the UI's cached snapshot or start/swap models for dictation.
        rows = model.get("/v1/models")["data"]
        if not model.asr_ready(rows):
            raise _unavailable(model)
        if not model.idle():
            raise Fault(429, "busy", BUSY)
        selected = model.speech_model(rows)
        body, mime = audio_form(pcm)
        authorize()
        with model.call(
            "/v1/asr/recognize?model=" + quote(selected), body, timeout=15, content_type=mime
        ) as response:
            if response.status != 200:
                raise ModelResponseError(response.status)
            raw = response.read(65537)
            if len(raw) > 65536:
                raise ValueError()
            data = json.loads(raw)
        name = data["metadata"]["model_info"]["name"].split("/")[-1].casefold()
        if data.get("is_final") is not True or not name.startswith(selected.split("/")[-1].casefold()):
            raise ValueError()
        alternatives = data["channel"]["alternatives"]
        text = alternatives[0]["transcript"].strip() if alternatives else ""
        if not text:
            raise Fault(422, "silence", EMPTY)
        if "\0" in text or len(text) > MAX_CHARS:
            raise ValueError()
        text.encode("utf-8")
        return text
    except Fault:
        raise
    except GrantError:
        raise Fault(503, "permission", "Check speech access in TiinyOS.") from None
    except ModelResponseError as exc:
        if exc.status in (409, 423, 429):
            raise Fault(429, "busy", BUSY) from None
        if exc.status in (401, 403):
            raise Fault(503, "permission", "Check speech access in TiinyOS.") from None
        if exc.status in (404, 503):
            raise _unavailable(model) from None
        raise Fault(502, "asr", "Transcription failed. Try again.") from None
    except TimeoutError:
        raise Fault(504, "asr_timeout", "Transcription timed out. Try recording again.") from None
    except Exception:
        raise Fault(502, "asr", "Transcription failed. Try again.") from None
    finally:
        model.request_gate.release()
