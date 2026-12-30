"""Web Agent permission boundaries. All API calls use a local in-memory fixture."""
from pathlib import Path
import http.client
import io
import json
import os
import sys
import tempfile
import time
import unittest
import uuid
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "code"), str(ROOT / "vendor")]
from broker import ASR, LocalModel, ModelResponseError, encode
from chats import Chats
from jobs import Fault, Jobs, ALLOWED
from model_care import ModelCare
from voice import MAX_PCM, MIN_PCM, transcribe

KEY = "agent-test-grant"
MODEL = "Example/Pinned"
CONFIG = {"TIINY_CHAT_MODEL": MODEL, "TIINY_ASR_MODEL": ASR,
          "TIINY_BASE_URL": "https://model.example.test:8443/prefix/v1/", "TIINY_API_KEY": KEY}
CHATS = "/prefix/v1/chat/completions"
MODELS = "/prefix/v1/models"
SPEECH = "/prefix/v1/asr/recognize?model=" + ASR
PCM = b"\x23\x02" * (MIN_PCM // 2)
ROWS = [{"id": MODEL}, {"id": ASR}, {"id": "Example/Fast-Chat"}]


def uid():
    return str(uuid.uuid4())


class Response(io.BytesIO):
    def __init__(self, status, body):
        super().__init__(body if isinstance(body, bytes) else encode(body))
        self.status = status


class Stub:
    def __init__(self):
        self.calls = []
        self.replies = {MODELS: (200, {"data": ROWS})}
        self.closed = 0

    def connection(self, host, port, timeout):
        fixture = self

        class Connection:
            def connect(self):
                self.sock = object()

            def request(self, method, path, body=None, headers=None):
                self.path = path
                fixture.calls.append((host, port, method, path, headers["Authorization"]))

            def getresponse(self):
                return Response(*fixture.replies.get(self.path, (403, {})))

            def close(self):
                fixture.closed += 1

        return Connection()


class AccessTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.stub = Stub()
        for cls in ("HTTPConnection", "HTTPSConnection"):
            interceptor = patch.object(http.client, cls, side_effect=self.stub.connection)
            setattr(self, cls, interceptor.start())
            self.addCleanup(interceptor.stop)

    def config(self, **changes):
        with patch.dict(os.environ, {**CONFIG, **changes}, clear=True):
            return LocalModel()

    def test_requires_platform_values(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(ValueError, "TIINY_BASE_URL"):
                LocalModel()
        with self.assertRaisesRegex(ValueError, "TIINY_API_KEY"):
            self.config(TIINY_API_KEY="")
        with self.assertRaises(ValueError):
            self.config(TIINY_ALLOW_MANAGEMENT="yes")
        self.assertFalse(self.stub.calls)

    def test_unsafe_base_urls_never_make_requests_or_reveal_input(self):
        for url in ("", "file:///tmp/site", "https://", "https://key@host", "http://host/q?key=abc",
                    "http://host/x#fragment", "http://bad:65536/", "http://name:0/", "https://[::]",
                    "http://example/no space", "http://host/../", "http://host/%2e", "https://host\nv1"):
            with self.subTest(url=url):
                with self.assertRaises(ValueError) as caught:
                    self.config(TIINY_BASE_URL=url)
                if url:
                    self.assertNotIn(url, str(caught.exception))
        self.assertFalse(self.stub.calls)

    def test_keys_are_exclusive_and_errors_sanitized(self):
        for settings in ({"TIINY_API_KEY_FILE": "/ignored/test.file"},
                         {"TIINY_API_KEY": "", "TIINY_API_KEY_FILE": "relative"},
                         {"TIINY_API_KEY": KEY + "\r\nHeader: test"},
                         {"TIINY_API_KEY": KEY + " "}, {"TIINY_API_KEY": "t" * 4097}):
            with self.assertRaises(ValueError) as caught:
                self.config(**settings)
            self.assertNotIn(KEY, str(caught.exception))
            self.assertNotIn("relative", str(caught.exception))
        self.assertFalse(self.stub.calls)

    def test_mounted_secret_refuses_symlink_fifo_and_directory(self):
        source = self.root / "inbox"
        source.write_text(KEY)
        link = self.root / "symlink"
        link.symlink_to(source)
        pipe = self.root / "pipe"
        os.mkfifo(pipe)
        for path in (link, self.root, pipe, self.root / "absent"):
            with self.assertRaises(ValueError) as caught:
                self.config(TIINY_API_KEY="", TIINY_API_KEY_FILE=str(path))
            self.assertNotIn(str(self.root), str(caught.exception))

    def test_current_file_checked_even_before_cached_snapshot(self):
        path = self.root / "mounted"
        path.write_text(KEY + "\n")
        model = self.config(TIINY_API_KEY="", TIINY_API_KEY_FILE=str(path))
        self.assertTrue(model.status()["ready"])
        self.assertNotIn(KEY, str(model.status()))
        self.assertEqual(len(self.stub.calls), 1)
        new = self.root / "new"
        new.write_text("new-test-grant\r\n")
        new.replace(path)
        self.assertTrue(model.status()["ready"])
        self.assertEqual(self.stub.calls[-1][-1], "Bearer new-test-grant")
        path.write_text("")
        self.assertFalse(model.status()["online"])
        path.unlink()
        with self.assertRaises(ValueError):
            model.get("/v1/models")
        self.assertEqual(len(self.stub.calls), 2)
        path.write_text("third")
        self.assertTrue(model.status()["online"])
        self.assertEqual(self.stub.calls[-1][-1], "Bearer third")

    def test_urls_with_optional_prefix_port_or_version(self):
        for url, host, port, prefix in [
                ("http://model:7777", "model", 7777, ""),
                ("https://gateway/v1", "gateway", None, ""),
                ("http://[::1]:9999/app/proxy/v1/", "::1", 9999, "/app/proxy"),
                ("https://gateway/edge/", "gateway", None, "/edge")]:
            model = self.config(TIINY_BASE_URL=url)
            with model.call("/v1/models"):
                pass
            self.assertEqual(self.stub.calls[-1], (host, port, "GET", prefix + "/v1/models", "Bearer " + KEY))
        self.assertEqual(self.HTTPConnection.call_count, 2)
        self.assertEqual(self.HTTPSConnection.call_count, 2)
        self.assertEqual(len(self.stub.calls), self.stub.closed)

    def test_forbidden_and_redirect_do_not_replay_or_disclose(self):
        for status in (301, 302, 307, 401, 403, 429):
            self.stub.replies[MODELS] = (status, {"error": KEY})
            snapshot = self.config().status()
            self.assertFalse(snapshot["ready"] or snapshot["online"])
            self.assertEqual(snapshot["asrState"], "unknown")
            self.assertNotIn(KEY, str(snapshot))
        self.assertEqual(len(self.stub.calls), 6)

    def test_inference_only_never_requires_management_or_profile(self):
        model = self.config()
        self.assertTrue(model.idle())
        self.assertEqual(model.display_username(), "Tiiny")
        self.assertTrue(model.status()["asrReady"])
        self.assertEqual(model.status()["asrModel"], ASR)
        self.assertEqual(model.status()["models"], [MODEL, "Example/Fast-Chat"])
        for bad in ("/api/v1/models/running", "/api/v1/models/stop", "/kb/user-context", "https://other/"):
            with self.assertRaises(ModelResponseError):
                model.get(bad)
        self.assertEqual([row[3] for row in self.stub.calls], [MODELS])

    def test_gateway_discovery_without_named_models(self):
        model = self.config(TIINY_CHAT_MODEL="", TIINY_ASR_MODEL="")
        self.stub.replies[MODELS] = (200, {"data": [
            {"id": "Demo/Image"}, {"id": "Demo/Unavailable", "loaded": False},
            {"id": "Demo/Voice", "supports_asr": True},
            {"id": "Demo/Reranker"}, {"id": "Demo/Chat"}, {"id": "Demo/Chat2"},
        ]})
        device = model.status()
        self.assertTrue(device["ready"] and device["asrReady"])
        self.assertEqual(device["models"], ["Demo/Chat", "Demo/Chat2"])
        self.assertEqual(device["model"], "Demo/Chat")
        self.assertEqual(device["asrModel"], "Demo/Voice")
        self.stub.replies[MODELS] = (200, {"data": []})
        device = model.status(fresh=True)
        self.assertFalse(device["ready"] or device["asrReady"])
        self.assertEqual(device["models"], [])

    def test_discovery_refresh_and_pinned_selection(self):
        auto = self.config(TIINY_CHAT_MODEL="", TIINY_ASR_MODEL="")
        pinned = self.config(TIINY_CHAT_MODEL="Demo/B", TIINY_ASR_MODEL="Demo/Voice2")
        rows = [{"id": "Demo/Idle", "status": "idle"}, {"id": "Demo/Bad", "ready": "false"},
                {"id": "Demo/ASR", "status": "loading"}, {"id": "Demo/A"},
                {"id": "Demo/Voice1", "task": "automatic-speech-recognition"},
                {"id": "Demo/Voice2", "supports_asr": True}, {"id": "Demo/B"}]
        self.stub.replies[MODELS] = (200, {"data": rows})
        state = auto.status()
        self.assertEqual(state["models"], ["Demo/A", "Demo/B"])
        self.assertEqual((state["model"], state["asrModel"]), ("Demo/A", "Demo/Voice1"))
        fixed = pinned.status()
        self.assertEqual((fixed["model"], fixed["asrModel"]), ("Demo/B", "Demo/Voice2"))
        self.assertEqual(fixed["models"][0], "Demo/B")
        self.stub.replies[MODELS] = (200, {"data": [{"id": "Demo/New"}, {"id": "Demo/Whisper"}]})
        current = auto.status(fresh=True)
        self.assertEqual((current["model"], current["asrModel"]), ("Demo/New", "Demo/Whisper"))
        fixed = pinned.status(fresh=True)
        self.assertFalse(fixed["ready"] or fixed["asrReady"])
        self.assertEqual((fixed["model"], fixed["asrModel"]), ("Demo/B", "Demo/Voice2"))

    def test_discovery_rechecks_speech_at_upload(self):
        model = self.config(TIINY_CHAT_MODEL="", TIINY_ASR_MODEL="")
        self.assertTrue(model.status()["asrReady"])
        rows = [{"id": "Demo/Chat"}, {"id": "Demo/ASR"}, {"id": "Demo/ASR", "ready": False},
                {"id": "Demo/Whisper", "supports_asr": False}]
        self.stub.replies[MODELS] = (200, {"data": rows})
        with self.assertRaises(Fault) as caught:
            transcribe(model, PCM, lambda: None)
        self.assertEqual(caught.exception.code, "asr_unavailable")
        self.assertFalse(any(call[2] == "POST" for call in self.stub.calls))
        rows.append({"id": "Demo/Voice+2", "supports_asr": True})
        endpoint = "/prefix/v1/asr/recognize?model=Demo/Voice%2B2"
        self.stub.replies[endpoint] = (200, {
            "is_final": True, "metadata": {"model_info": {"name": "Voice+2"}},
            "channel": {"alternatives": [{"transcript": "Synthetic draft"}]},
        })
        self.assertEqual(transcribe(model, PCM, lambda: None), "Synthetic draft")
        self.assertEqual(self.stub.calls[-1][2:4], ("POST", endpoint))

    def test_discovery_skips_pending_and_unknown_statuses(self):
        model = self.config(TIINY_CHAT_MODEL="default", TIINY_ASR_MODEL="")
        rows = [{"id": "Demo/" + status, "status": status} for status in
                ("paused", "missing", "not_downloaded", "available", "loading", "unexpected")]
        rows.append({"id": "Demo/Ready", "status": "running"})
        self.stub.replies[MODELS] = (200, {"data": rows})
        state = model.status()
        self.assertEqual(state["models"], ["Demo/Ready"])
        self.assertEqual(state["model"], "Demo/Ready")

    def test_inference_ids_can_be_pinned_without_changing_management_paths(self):
        model = self.config(TIINY_CHAT_MODEL="Demo/Chat:small", TIINY_ASR_MODEL="Demo/Voice+2")
        self.stub.replies[MODELS] = (200, {"data": [
            {"id": "Demo/Chat:small"}, {"id": "Demo/Voice+2", "supports_asr": True}]})
        state = model.status()
        self.assertTrue(state["ready"] and state["asrReady"])
        self.assertEqual(state["asrModel"], "Demo/Voice+2")
        with self.assertRaises(ValueError):
            self.config(TIINY_ALLOW_MANAGEMENT="1", TIINY_ASR_MODEL="Demo/Voice+2")
        for invalid in ("../escape", "Demo/", "bad\nheader"):
            with self.assertRaises(ValueError):
                self.config(TIINY_ASR_MODEL=invalid)

    def test_discovery_avoids_conflicting_and_non_chat_ids(self):
        model = self.config(TIINY_CHAT_MODEL="", TIINY_ASR_MODEL="")
        rows = [{"id": "Demo/A"}, {"id": "Demo/A", "loaded": False},
                {"id": "Demo/Embeddings"}, {"id": "Demo/Video"}, {"id": "Demo/TTS"},
                {"id": "Demo/ASR", "supports_asr": False}, {"id": "Demo/Chat", "supports_chat": False}]
        self.stub.replies[MODELS] = (200, {"data": rows})
        state = model.status()
        self.assertFalse(state["ready"] or state["asrReady"])
        self.assertEqual(state["models"], [])

    def test_non_chat_and_inactive_models_are_excluded(self):
        rows = ROWS + [
            {"id": "ai/Speech", "type": "asr"}, {"id": "ai/embed"}, {"id": "BGE-reranker-v2"},
            {"id": "ai/Other", "supports_chat": False},
            {"id": "ai/Older", "status": "stopped"}, {"id": "ai/TTS"}, {"id": "ai/Off", "loaded": False},
            {"id": "ai/Chat", "supports_chat": "false"}, {"id": MODEL}, None, {"id": ""}, [],
        ]
        self.assertEqual(self.config().chat_models(rows), [MODEL, "Example/Fast-Chat"])
        self.stub.replies[MODELS] = (200, {"data": [{"id": "Example/Fast-Chat"}]})
        status = self.config().status()
        self.assertFalse(status["ready"])
        self.assertFalse(status["asrReady"])
        self.assertEqual(status["models"], ["Example/Fast-Chat"])

    def test_voice_state_uses_only_the_visible_inventory(self):
        model = self.config()
        care = ModelCare(model, self.root)
        for rows, expected in [
                ([], "idle"), ([{"id": ASR + "-other", "status": "loading"}], "idle"),
                ([{"id": ASR}], "ready"), ([{"id": ASR, "status": "running"}], "ready"),
                ([{"id": ASR, "loaded": False}], "idle"),
                ([{"id": ASR, "status": "downloaded"}], "idle"),
                ([{"id": ASR, "status": "unloaded"}], "idle"),
                ([{"id": ASR, "ready": False, "status": "LOADING"}], "loading"),
                ([{"id": ASR, "status": "starting"}], "loading"),
                ([{"id": ASR, "loaded": False, "status": "downloading"}], "downloading"),
                ([{"id": ASR, "status": "installing"}], "downloading"),
                ([{"id": ASR, "supports_asr": False}], "unsupported"),
                ([{"id": ASR, "status": "failed"}], "unknown"),
                ([{"id": ASR, "status": "unexpected"}], "unknown"),
                ([{"id": ASR, "supports_asr": "false"}], "unknown"),
                ([{"id": ASR, "ready": False}], "unknown"),
                ([{"id": ASR}, {"id": ASR, "status": "stopped"}], "unknown"),
                ([{"id": ASR, "status": "loading"}, {"id": ASR, "status": "stopped"}], "unknown"),
                ([None], "unknown"), ([{"id": 1}], "unknown")]:
            with self.subTest(rows=rows):
                self.stub.calls.clear()
                self.stub.replies[MODELS] = (200, {"data": [{"id": MODEL}] + rows})
                snapshot = model.status(fresh=True)
                self.assertTrue(snapshot["ready"])
                self.assertEqual(snapshot["asrState"], expected)
                self.assertEqual(snapshot["asrReady"], expected == "ready")
                care.observe(snapshot)
                for owner in (True, False):
                    self.assertEqual(care.state(owner)["models"][1]["state"], expected)
                self.assertEqual([r[2:4] for r in self.stub.calls], [("GET", MODELS)])

    def test_management_voice_status_requires_confirmed_runtime(self):
        model = self.config(TIINY_ALLOW_MANAGEMENT="1")
        endpoint = "/prefix/api/v1/models/npu/status"
        for reply, expected in [
                ((200, {"models": []}), "unknown"), ((500, {}), "unknown"),
                ((200, {"models": [{"model_id": ASR, "id": ASR, "status": "ready"}]}), "unknown"),
                ((200, {"models": [{"model_id": MODEL, "status": "loading"}]}), "unknown"),
                ((200, {"models": [{"model_id": ASR, "status": "loading"}]}), "loading"),
                ((200, {"models": [{"model_id": ASR, "status": "running", "ready": False}]}), "unknown"),
                ((200, {"models": [{"model_id": ASR, "status": "running", "loaded": False}]}), "unknown"),
                ((200, {"models": [{"model_id": ASR, "status": "running"},
                                    {"model_id": ASR, "status": "stopped"}]}), "unknown"),
                ((200, {"models": [{"model_id": ASR, "status": "running"}]}), "ready"),
                ((403, {}), "ready")]:
            with self.subTest(reply=reply):
                self.stub.calls.clear()
                self.stub.replies[endpoint] = reply
                snapshot = model.status(fresh=True)
                self.assertEqual(snapshot["asrState"], expected)
                self.assertEqual(snapshot["asrReady"], expected == "ready")
                self.assertEqual([r[2:4] for r in self.stub.calls], [("GET", MODELS), ("GET", endpoint)])

    def test_management_opt_in_and_busy_checks(self):
        target = "/prefix/api/v1/"
        self.stub.replies.update({
            target + "npu/status": (200, {"occupants": ["occupied"]}),
            target + "models/running": (200, {"pending": ["loading"]}),
            target + "models/npu/status": (200, {"models": [{"model_id": ASR, "status": "loading"}]}),
        })
        model = self.config(TIINY_ALLOW_MANAGEMENT="1")
        self.assertFalse(model.idle())
        self.assertFalse(model.status()["asrReady"])
        self.stub.replies[target + "npu/status"] = (200, {"occupants": []})
        self.assertFalse(model.idle())
        self.stub.replies[target + "models/running"] = (200, {"pending": []})
        self.assertTrue(model.idle())
        self.stub.replies[target + "models/npu/status"] = (200, {"models": [{"model_id": ASR, "status": "running"}]})
        self.assertTrue(model.status(fresh=True)["asrReady"])

    def test_optional_status_can_be_unavailable_while_inference_is_granted(self):
        model = self.config(TIINY_ALLOW_MANAGEMENT="1")
        self.assertTrue(model.status()["asrReady"])
        self.assertTrue(model.idle())
        care = ModelCare(model, self.root)
        care.check()
        self.assertEqual(care.state(True)["reason"], "permission")
        self.assertFalse([r for r in self.stub.calls if r[2] == "POST"])
        self.stub.replies["/prefix/api/v1/models/running"] = (200, {"pending": ["busy"]})
        self.assertFalse(model.idle())
        self.stub.replies["/prefix/api/v1/npu/status"] = (401, {})
        with self.assertRaises(ModelResponseError):
            model.idle()

    def test_revoked_grant_is_actionable_and_queued_job_not_sent(self):
        model = self.config()
        queue = Jobs(self.root / "tasks.db", model)
        chats = Chats(self.root / "chats.db", queue, model)
        self.addCleanup(chats.shutdown)
        self.addCleanup(queue.shutdown)
        queue.submit({"id": uid(), "text": "Queued test"})
        self.stub.replies[MODELS] = (401, {"error": KEY})
        self.assertTrue(model.status(fresh=True)["accessDenied"])
        with self.assertRaises(Fault) as chat:
            chats.submit(dict(id=uid(), chatId=uid(), text="Test", model=MODEL, parent="", lang="en"))
        self.assertEqual(chat.exception.code, "permission")
        with self.assertRaises(Fault) as task:
            queue.submit({"id": uid(), "text": "Test"})
        self.assertEqual(task.exception.code, "permission")
        queue.start()
        until = time.monotonic() + 2
        while time.monotonic() < until and queue.all()[0]["status"] != "failed":
            time.sleep(.02)
        self.assertEqual(queue.all()[0]["errorCode"], "permission")
        self.assertEqual({r[3] for r in self.stub.calls}, {MODELS})
        self.assertNotIn(KEY, str(queue.all()))

    def test_care_is_read_only_even_if_old_prefs_enable_management(self):
        path = self.root / "model-care.json"
        path.write_bytes(encode({"enabled": True, "cleanup": True}))
        before = path.read_bytes()
        model = self.config()
        care = ModelCare(model, self.root)
        care.start()
        care.check()
        care.before_task(int(time.time()*1000) + 10000, uid())
        for owner in (True, False):
            state = care.state(owner)
            self.assertFalse(state["management"])
            self.assertEqual([row["state"] for row in state["models"]], ["ready", "ready"])
            self.assertNotIn("enabled", state)
        self.assertFalse(care.thread.is_alive())
        for op in ("prepare", "cleanup", "preferences"):
            with self.assertRaises(Fault) as caught:
                care.action(op, {})
            self.assertEqual(caught.exception.status, 403)
        self.assertEqual(path.read_bytes(), before)
        self.assertEqual([r[3] for r in self.stub.calls], [MODELS])

    def test_asr_result_and_transient_failure(self):
        model = self.config()
        self.stub.replies[SPEECH] = (200, {
            "is_final": True, "metadata": {"model_info": {"name": ASR}},
            "channel": {"alternatives": [{"transcript": " Test voice "}]},
        })
        self.assertEqual(transcribe(model, PCM, lambda: None), "Test voice")
        for code, result in [(401, "permission"), (403, "permission"),
                             (409, "busy"), (423, "busy"), (429, "busy"),
                             (404, "asr_unavailable"), (503, "asr_unavailable")]:
            self.assertTrue(model.status()["asrReady"])
            self.stub.calls.clear()
            self.stub.replies[SPEECH] = (code, {"error": KEY})
            with self.assertRaises(Fault) as caught:
                transcribe(model, PCM, lambda: None)
            self.assertEqual(caught.exception.code, result)
            self.assertNotIn(KEY, str(caught.exception))
            self.assertFalse(model.request_gate.locked())
            self.assertEqual([r[2:4] for r in self.stub.calls], [("GET", MODELS), ("POST", SPEECH)])
            if result == "asr_unavailable":
                self.assertIsNone(model.last)

    def test_invalid_or_silent_audio_stays_local(self):
        for audio, error in [(b"", "audio"), (PCM[:-2], "audio"), (PCM + b"1", "audio"),
                             (bytes(MAX_PCM + 2), "audio"), (bytes(MIN_PCM), "silence")]:
            with self.subTest(length=len(audio)):
                with self.assertRaises(Fault) as caught:
                    transcribe(self.config(), audio, lambda: self.fail("Audio must not be sent"))
                self.assertEqual(caught.exception.code, error)
        self.assertFalse(self.stub.calls)

    def test_voice_recheck_invalidates_stale_ready_without_sending_audio(self):
        model = self.config()
        self.assertTrue(model.status()["asrReady"])
        self.stub.replies[MODELS] = (200, {"data": [{"id": MODEL}, {"id": ASR, "status": "loading"}]})
        with self.assertRaises(Fault) as caught:
            transcribe(model, PCM, lambda: self.fail("Audio must not be sent"))
        self.assertEqual(caught.exception.code, "asr_unavailable")
        self.assertFalse(model.request_gate.locked())
        self.assertEqual([r[3] for r in self.stub.calls], [MODELS, MODELS])
        self.assertEqual(model.status()["asrState"], "loading")
        self.assertEqual([r[3] for r in self.stub.calls], [MODELS] * 3)

    def test_contradictory_speech_status_does_not_send_audio(self):
        model = self.config()
        self.stub.replies[MODELS] = (200, {"data": [{"id": ASR}, {"id": ASR, "status": "stopped"}]})
        with self.assertRaises(Fault) as caught:
            transcribe(model, PCM, lambda: self.fail("Conflicting readiness must block upload"))
        self.assertEqual(caught.exception.code, "asr_unavailable")
        self.assertEqual([r[2:4] for r in self.stub.calls], [("GET", MODELS)])

    def test_bounded_queue_and_voice_gate(self):
        model = self.config()
        queue = Jobs(self.root / "tasks.db", model)
        self.addCleanup(queue.shutdown)
        for _ in range(ALLOWED):
            self.assertEqual(queue.submit({"id": uid(), "text": "Test"})[0], 202)
        with self.assertRaises(Fault) as caught:
            queue.submit({"id": uid(), "text": "Blocked"})
        self.assertEqual(caught.exception.status, 429)
        with model.request_gate:
            with self.assertRaises(Fault) as caught:
                transcribe(model, PCM, lambda: None)
            self.assertEqual(caught.exception.status, 429)
        self.assertNotIn(SPEECH, [r[3] for r in self.stub.calls])

    def test_inference_only_queue_with_chat_and_tasks(self):
        model = self.config()
        def frame(target, text, finish):
            data = dict(model=target, choices=[dict(index=0, delta={"content": text}, finish_reason=finish)])
            return b"data: " + encode(data) + b"\n\n"
        stream = frame(MODEL, "Test", None) + frame(MODEL, " reply", "stop") + b"data: [DONE]\n\n"
        self.stub.replies[CHATS] = (200, stream)
        queue = Jobs(self.root / "tasks.db", model)
        chats = Chats(self.root / "chats.db", queue, model)
        self.addCleanup(chats.shutdown)
        self.addCleanup(queue.shutdown)
        chats.start()
        queue.start()
        turn = dict(id=uid(), chatId=uid(), text="Test", model=MODEL, parent="", lang="en")
        chats.submit(turn)
        queue.submit(dict(id=uid(), text="Task"))
        until = time.monotonic() + 5
        while time.monotonic() < until:
            if queue.all()[0]["status"] == "done":
                break
            time.sleep(.05)
        self.assertEqual(queue.all()[0]["result"], "Test reply")
        self.assertEqual(chats.get(turn["chatId"])["turns"][0]["result"], "Test reply")
        paths = [r[3] for r in self.stub.calls]
        self.assertEqual(paths.count(CHATS), 2)
        self.assertEqual(set(paths), {MODELS, CHATS})


if __name__ == "__main__":
    unittest.main()
