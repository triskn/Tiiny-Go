"""Model-care contract tests. Fake TiinyOS data, no real model control."""
from contextlib import contextmanager
from pathlib import Path
import json
import sys
import tempfile
import threading
import time
import unittest
import uuid
from unittest.mock import patch
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "code"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "vendor"))
from broker import ASR, MODEL
from jobs import Fault, Jobs
from model_care import CATALOG, INFERENCE, RUNTIME, ModelCare

OTHER = "Text/Another"
STAMP = int(time.time()) - 1200


class Model:
    management = True

    def __init__(self):
        self.loaded = [MODEL, ASR]
        self.available = [MODEL, ASR, OTHER]
        self.request_gate = threading.Lock()
        self.guard = threading.Lock()
        self.active = None
        self.changes = []
        self.candidates = []
        self.pending = []
        self.occupants = []
        self.last_used = STAMP
        self.active_requests = 0
        self.denied = self.incomplete = False
        self.before = None

    def chat_models(self, rows):
        return [x["id"] for x in rows if x["supports_chat"]]

    def asr_ready(self, rows):
        return ASR in self.loaded

    @contextmanager
    def call(self, path, body=None, timeout=None):
        if self.denied:
            yield SimpleNamespace(status=403)
            return
        obj = {}
        if path == RUNTIME:
            rows = [dict(model_id=k, status="running", active_request_count=self.active_requests,
                         last_inference_time=self.last_used, created_at=STAMP, use_time=STAMP)
                    for k in self.loaded]
            obj = dict(running=self.loaded, pending=self.pending, instances=dict(running=rows))
            if self.incomplete:
                del obj["instances"]
        elif path == CATALOG:
            obj = dict(data=[dict(id=k, status="running" if k in self.loaded else "downloaded")
                             for k in self.available])
        elif path == INFERENCE:
            obj = dict(data=[dict(id=k, supports_chat=k != ASR) for k in self.loaded])
        elif path == "/api/v1/npu/status":
            obj = dict(occupants=self.occupants)
        else:
            from urllib.parse import unquote
            name, op = path.removeprefix("/api/v1/models/").split("/")
            name = unquote(name)
            if op == "unload_candidate":
                selected = self.candidates if OTHER in self.loaded else []
                obj = dict(unload_required=bool(selected), model_id=selected, target_model=dict(model_id=name))
                if self.before:
                    self.before()
            else:
                assert self.request_gate.locked()
                self.changes.append((op, name))
                if op == "launch":
                    assert name in (ASR, MODEL)
                    assert json.loads(body) == {"model_id": name}
                    self.loaded.append(name)
                elif op == "stop":
                    assert body == b"" and name not in (ASR, MODEL)
                    self.loaded.remove(name)
                else:
                    raise AssertionError("unexpected request")
        yield SimpleNamespace(status=200, read=lambda n: json.dumps(obj).encode())


class ModelTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.m = Model()
        self.care = ModelCare(self.m, self.root)

    def test_ready_no_changes_and_phone_view(self):
        self.care.check()
        self.assertEqual(self.care.phase, "ready")
        self.assertFalse(self.m.changes)
        self.assertEqual(self.care.state(True)["others"], [])
        self.assertTrue(self.care.state(True)["enabled"])
        self.assertFalse(self.care.state(True)["cleanup"])
        self.assertFalse({"others", "cleanup", "enabled", "boot"} & set(self.care.state(False)))

    def test_prepare_sequential_and_idempotent(self):
        self.m.loaded.clear()
        self.care.check()
        self.care.check()
        self.assertEqual(self.m.changes, [("launch", MODEL), ("launch", ASR)])
        self.assertEqual(self.care.phase, "ready")

    def test_scheduled_task_waits_outside_dispatch_for_missing_model(self):
        self.m.loaded = [ASR]
        self.m.status = lambda: {"models": list(self.m.loaded)}
        with patch.object(self.care.stop, "wait", side_effect=lambda _: self.care.check()):
            self.care.before_task(int(time.time()*1000)+5000, "test")
        self.assertEqual(self.m.changes, [("launch", MODEL)])
        self.m.loaded = [ASR]
        self.care.enabled = False
        self.care.before_task(int(time.time()*1000)+5000, "test")
        self.assertEqual(self.m.loaded, [ASR])

    def test_waiting_scheduled_task_does_not_prevent_its_own_preparation(self):
        self.shortage()
        self.m.status = lambda: {"models": list(self.m.loaded)}
        jobs = Jobs(self.root/"queue.db", self.m)
        self.addCleanup(jobs.shutdown)
        self.care.jobs, self.care.cleanup = jobs, True
        key = str(uuid.uuid4())
        now = int(time.time()*1000)
        jobs.submit(dict(id=key, text="example", runAt=now+60000))
        with jobs.c:
            jobs.c.execute("UPDATE tasks SET runAt=? WHERE id=?", (now-1,key))
        jobs._advance()
        self.assertTrue(jobs.busy())
        self.assertFalse(jobs.busy(preparing=key))
        self.assertTrue(jobs.busy(preparing="someone-else"))
        jobs.transcribing = True
        self.assertTrue(jobs.busy(preparing=key))
        jobs.transcribing = False
        self.care.check()
        self.assertEqual(self.m.changes, [])
        with patch.object(self.care.stop, "wait", side_effect=lambda _: self.care.check()):
            self.care.before_task(now+5000, key)
        self.assertEqual(self.m.changes, [("stop", OTHER), ("launch", MODEL)])
        self.assertIsNone(self.care.waiting_task)
        self.assertTrue(jobs.busy())

    def test_missing_never_downloads(self):
        self.m.loaded.clear()
        self.m.available.remove(MODEL)
        self.care.check()
        self.assertEqual(self.m.changes, [("launch", ASR)])
        self.assertEqual(self.care.reason, "missing")

    def test_disabled_persists_explicit_still_works(self):
        self.care.action("preferences", dict(enabled=False, cleanup=False))
        self.m.loaded = [ASR]
        reread = ModelCare(self.m, self.root)
        reread.check()
        self.assertFalse(reread.enabled)
        self.assertFalse(self.m.changes)
        reread.check("prepare")
        self.assertEqual(self.m.changes, [("launch", MODEL)])

    def test_busy_incomplete_or_permission_denied_never_mutate(self):
        for key, value, code in [
            ("pending", ["starting"], "busy"), ("occupants", [1], "busy"),
            ("active_requests", 1, "busy"), ("active", {}, "busy"),
            ("incomplete", True, "unsupported"), ("denied", True, "permission"),
        ]:
            model = Model()
            model.loaded = [ASR]
            setattr(model, key, value)
            care = ModelCare(model, self.root)
            care.check()
            self.assertEqual(care.reason, code, key)
            self.assertEqual(model.changes, [])

    def shortage(self):
        self.m.loaded = [OTHER, ASR]
        self.m.candidates = [OTHER]

    def test_other_model_only_released_when_required_and_authorized(self):
        self.shortage()
        self.care.check()
        self.assertEqual(self.care.reason, "memory")
        self.assertEqual(self.m.changes, [])
        self.care.cleanup = True
        self.care.check()
        self.assertEqual(self.m.changes, [("stop", OTHER), ("launch", MODEL)])
        self.assertEqual(self.care.phase, "ready")

    def test_manual_unload_snapshot_and_authority(self):
        self.m.loaded.append(OTHER)
        self.care.check()
        self.assertEqual(self.m.changes, [])
        for bad in ([ASR], [], [OTHER, MODEL], ["../escape"], [OTHER, OTHER]):
            with self.assertRaises(Fault):
                self.care.action("cleanup", dict(models=bad))
        self.care.check("cleanup", [OTHER])
        self.assertEqual(self.m.changes, [("stop", OTHER)])
        self.care.check("cleanup", [OTHER])
        self.assertEqual(self.care.reason, "conflict")
        self.assertEqual(self.m.changes, [("stop", OTHER)])

    def test_never_unload_recommended_unknown_or_recent(self):
        self.shortage()
        self.care.cleanup = True
        for candidates in [[OTHER, ASR], [MODEL], ["unverified"], ["../escape"]]:
            self.m.candidates = candidates
            self.care.check()
            self.assertEqual(self.care.reason, "memory")
            self.assertFalse(self.m.changes)
        self.m.candidates = [OTHER]
        self.m.last_used = int(time.time()) - 5
        self.care.check()
        self.assertEqual(self.care.reason, "busy")
        self.assertFalse(self.m.changes)

    def test_new_activity_during_check_and_inference_gate(self):
        self.shortage()
        self.care.cleanup = True
        self.m.before = lambda: setattr(self.m, "active_requests", 1)
        self.care.check()
        self.assertEqual(self.care.reason, "busy")
        self.assertFalse(self.m.changes)
        self.m.before = None
        self.m.active_requests = 0
        with self.m.request_gate:
            self.care.check()
        self.assertEqual(self.care.reason, "busy")
        self.assertFalse(self.m.changes)

    def test_invalid_options_and_external_target_rejected(self):
        for op, payload in [("preferences", {"enabled":1,"cleanup":True}), ("preferences", {"enabled":False,"cleanup":True}),
                            ("prepare", {"model":OTHER}), ("launch",{}), ("preferences",{})]:
            with self.assertRaises(Fault):
                self.care.action(op, payload)
        self.assertFalse(self.m.changes)


if __name__ == "__main__":
    unittest.main()
