"""Bounded, Pocket-local readiness checks. Only two preinstalled models can be launched."""
from contextlib import contextmanager
import fcntl
import http.client
import json
import os
import re
import threading
import time
from urllib.parse import quote

from broker import ASR, MODEL, chat_capable, encode, stamp
from jobs import Fault
from storage import _read, _commit

TARGETS = (MODEL, ASR)
CATALOG = "/api/v1/models/?including_downloading=true"
RUNTIME = "/api/v1/models/running"
INFERENCE = "/v1/models"
SAFE_NAME = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:/[A-Za-z0-9_-][A-Za-z0-9_.-]*){0,3}")
COLD_SECONDS = 600


class Problem(Exception):
    def __init__(self, code):
        self.code = code
        super().__init__(code)


def options(payload):
    return (isinstance(payload, dict) and set(payload) == {"enabled", "cleanup"}
            and all(type(v) is bool for v in payload.values())
            and (payload["enabled"] or not payload["cleanup"]))


def recommended_state(rows, loaded, running, pending, voice):
    result = []
    for name, kind in zip(TARGETS, ("chat", "voice")):
        row = rows.get(name)
        status = row.get("status") if row else ""
        available = (chat_capable(loaded.get(name, {})) if name == MODEL else voice)
        if name in running and available:
            value = "ready"
        elif name in pending or status in ("loading", "launching", "starting", "preparing"):
            value = "loading"
        elif name in running or name in loaded:
            # The runtime and API can disagree temporarily. Never launch a second copy.
            value = "unsupported"
        elif status == "downloaded" and row.get("progress", 100) == 100:
            value = "idle"
        elif status in ("downloading", "installing", "paused", "verifying", "updating"):
            value = "downloading"
        elif not row or status in ("not_downloaded", "available", "missing"):
            value = "missing"
        else:
            value = "unsupported"
        result.append(dict(id=name, kind=kind, state=value))
    return result


def runtime_ids(ids):
    if not isinstance(ids, list):
        raise Problem("unsupported")
    keys = [x if isinstance(x, str) else x.get("model_id") if isinstance(x, dict) else None for x in ids]
    if not all(isinstance(x, str) and x for x in keys):
        raise Problem("unsupported")
    return set(keys)


class Device:
    def __init__(self, model, stopped):
        self.model = model
        self.stopped = stopped

    def read(self, path):
        with self.model.call(path, timeout=6) as response:
            if response.status in (401, 403):
                raise Problem("permission")
            if response.status == 404:
                raise Problem("unsupported")
            if response.status != 200:
                raise Problem("offline")
            body = response.read(4*1024*1024 + 1)
            if len(body) > 4*1024*1024:
                raise Problem("unsupported")
            result = json.loads(body)
            if not isinstance(result, dict):
                raise Problem("unsupported")
            return result

    def snapshot(self):
        runtime = self.read(RUNTIME)
        running, pending = runtime_ids(runtime["running"]), runtime_ids(runtime["pending"])
        rows = {r["id"]: r for r in self.read(CATALOG)["data"]}
        active = self.read(INFERENCE)["data"]
        models = recommended_state(rows, {r["id"]: r for r in active}, running, pending,
                                   self.model.asr_ready(active))
        extras = sorted(k for k in running - set(TARGETS) if k in rows and
                        len(k) <= 200 and SAFE_NAME.fullmatch(k))
        return models, extras

    def guard(self, runtime, stop_id=None, automatic=False):
        # Require positive evidence of idleness. Recheck immediately before each POST.
        if self.stopped() or self.model.active is not None:
            raise Problem("busy")
        if runtime.get("pending") != [] or self.read("/api/v1/npu/status").get("occupants") != []:
            raise Problem("busy")
        instances = runtime.get("instances", {}).get("running")
        if not isinstance(instances, list):
            raise Problem("unsupported")
        if (runtime_ids(instances) != runtime_ids(runtime["running"])
                or any(x.get("active_request_count") != 0 or x.get("status") != "running" for x in instances)):
            raise Problem("busy")
        if stop_id is None:
            return
        matches = [r for r in instances if r.get("model_id") == stop_id]
        if len(matches) != 1 or stop_id in TARGETS or not SAFE_NAME.fullmatch(stop_id):
            raise Problem("conflict")
        if automatic:
            row = matches[0]
            times = [row.get(k) for k in ("created_at", "last_inference_time", "use_time")]
            if (any(type(t) not in (float, int) or t < 0 for t in times)
                    or not 0 < max(times) <= time.time() - COLD_SECONDS):
                raise Problem("busy")

    def ensure_space(self, target, can_release, allowed, release):
        path = "/api/v1/models/" + quote(target, safe="") + "/unload_candidate"
        removed = set()
        # Re-evaluate after each removal. A previous list can already be stale.
        for _ in range(len(allowed) + 1):
            plan = self.read(path)
            if plan.get("target_model", {}).get("model_id") != target:
                raise Problem("unsupported")
            if plan.get("unload_required") is False:
                return
            ids = plan.get("model_id")
            if (plan.get("unload_required") is not True or not can_release or not isinstance(ids, list)
                    or not ids or not all(isinstance(i, str) and i in allowed and i not in removed for i in ids)):
                raise Problem("memory")
            release(ids[0], True)
            removed.add(ids[0])
        raise Problem("memory")

    def change(self, target, operation, automatic=False):
        load = operation == "launch"
        if operation not in ("launch", "stop") or load != (target in TARGETS):
            raise Problem("conflict")
        info = self.read(RUNTIME)
        if load and target in runtime_ids(info["running"]):
            return
        self.guard(info, None if load else target, automatic)
        if self.stopped():
            raise Problem("busy")
        path = "/api/v1/models/" + quote(target, safe="") + "/" + operation
        with self.model.call(path, encode(dict(model_id=target)) if load else b"", timeout=75) as response:
            if response.status in (401, 403):
                raise Problem("permission")
            if response.status in (409, 423, 429, 503):
                raise Problem("busy")
            if response.status not in (200, 201, 202, 204):
                raise Problem("failed")
        deadline = time.monotonic() + (85 if load else 25)
        while not self.stopped() and time.monotonic() < deadline:
            current = self.read(RUNTIME)
            running = runtime_ids(current["running"])
            if not current["pending"] and (target in running) == load:
                rows = self.read(INFERENCE)["data"]
                if (not load and target not in {x.get("id") for x in rows}
                        or load and (self.model.asr_ready(rows) if target == ASR else
                                     target in self.model.chat_models(rows))):
                    return
            time.sleep(1)
        raise Problem("timeout")


class ModelCare:
    def __init__(self, model, folder, jobs=None, stop=None):
        self.model = model
        self.folder = folder
        self.jobs = jobs
        self.stop = stop or threading.Event()
        self.lock = threading.RLock()
        self.event = threading.Event()
        self.path = folder/"model-care.json"
        self.management = model.management
        self.enabled, self.cleanup, problem = self.management, False, ""
        if self.management:
            try:
                value = json.loads(_read(self.path))
                if not options(value):
                    raise ValueError()
                self.enabled, self.cleanup = value["enabled"], value["cleanup"]
            except FileNotFoundError:
                pass
            except (OSError, ValueError):
                self.enabled, problem = False, "failed"
        self.phase = "attention" if problem else "checking" if self.management else "off"
        self.reason, self.active = problem, ""
        self.models, self.others = [], []
        self.updated = self.next_check = 0
        self.command = None
        self.working = False
        self.waiting_task = None
        self.boot = "app"
        self.serial = 0
        self.thread = threading.Thread(target=self._run, name="model-care", daemon=True)

    def start(self):
        if not self.management:
            return
        self.thread.start()
        self.observe()

    def before_task(self, expires, task_id):
        # A scheduled job can wake up before its model. Leave the dispatch gate
        # available for preparation until ready or the normal queue deadline.
        try:
            while self.enabled and stamp() < expires and not self.stop.is_set():
                device = self.model.status()
                if device.get("accessDenied") or MODEL in device.get("models", []):
                    return
                with self.lock:
                    self.waiting_task = task_id
                self.observe(device)
                self.stop.wait(min(2.0, max(0, (expires - stamp()) / 1000)))
        finally:
            with self.lock:
                self.waiting_task = None

    def state(self, owner):
        with self.lock:
            data = dict(management=self.management, phase=self.phase, reason=self.reason,
                        active=self.active if owner or self.active in TARGETS else "",
                        models=[dict(row) for row in self.models], updatedAt=self.updated)
            if owner and self.management:
                data.update(enabled=self.enabled, cleanup=self.cleanup, others=self.others[:], boot=self.boot)
            return data

    def observe(self, device=None):
        # Polling does not start a new load while one is already in progress.
        with self.lock:
            if not self.management:
                if device is not None:
                    chat = device["model"] in device["models"]
                    voice = device["asrReady"]
                    models = [
                        dict(id=device["model"], kind="chat", state="ready" if chat else "idle"),
                        dict(id=device["asrModel"], kind="voice", state=device.get("asrState", "ready" if voice else "idle")),
                    ]
                    if models != self.models:
                        self._report("ready" if chat and voice else "off", snapshot=(models, []))
                return
            if self.working or self.command is not None:
                return
            now = time.monotonic()
            if device and self.models and now + 50 >= self.next_check and self.phase == "ready":
                if (MODEL not in device.get("models", []) or not device.get("asrReady")
                        or set(device.get("loaded", ())) != set(TARGETS).union(self.others)):
                    self.next_check = 0
            if now >= self.next_check:
                self.command = ("auto" if self.enabled else "inspect", [])
                self.event.set()

    def action(self, op, data):
        if not self.management:
            raise Fault(403, "permission", "Use TiinyOS to manage these models.")
        with self.lock:
            if op == "preferences" and options(data):
                try:
                    _commit(self.path, encode(data))
                except (OSError, ValueError):
                    raise Fault(503, "storage", "Could not save model preferences.") from None
                self.enabled, self.cleanup = data["enabled"], data["cleanup"]
                self.serial += 1
                self.command = ("auto" if self.enabled else "inspect", [])
            elif op in ("prepare", "cleanup"):
                if self.working or self.command:
                    raise Fault(409, "busy", "A check is already in progress.")
                if op == "cleanup":
                    request = data.get("models")
                    if (set(data) != {"models"} or not isinstance(request, list) or not request
                            or not all(type(x) is str for x in request) or sorted(request) != self.others):
                        raise Fault(409, "conflict", "Loaded models changed. Refresh before unloading.")
                elif data:
                    raise Fault(400, "fields", "No model names are accepted here.")
                self.command = (op, self.others[:])
            else:
                raise Fault(400, "fields", "Invalid model preference.")
            self.phase, self.reason, self.active = "checking", "", ""
            self.event.set()

    def _report(self, phase, reason="", active="", snapshot=None):
        with self.lock:
            if snapshot:
                self.models, self.others = snapshot
            self.phase, self.reason, self.active = phase, reason, active
            self.updated = stamp()

    @contextmanager
    def _exclusive(self):
        # Serialize model changes against voice, direct generation and tasks.
        flags = os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW | os.O_NONBLOCK
        with os.fdopen(os.open(self.folder/"model-care.lock", flags, 0o600), "r+b") as f:
            try:
                fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise Problem("busy") from None
            dispatch = self.jobs.dispatch if self.jobs else threading.Lock()
            if not dispatch.acquire(blocking=False):
                raise Problem("busy")
            try:
                if not self.model.request_gate.acquire(blocking=False):
                    raise Problem("busy")
                try:
                    yield
                finally:
                    self.model.request_gate.release()
            finally:
                dispatch.release()

    def _apply(self, op, expected, serial):
        stopped = lambda: self.stop.is_set() or serial != self.serial
        device = Device(self.model, stopped)
        snap = device.snapshot()
        self._report("checking", snapshot=snap)
        if op == "cleanup" and snap[1] != expected:
            raise Problem("conflict")
        if op != "inspect" and (op == "cleanup" or any(m["state"] == "idle" for m in snap[0])):
            with self._exclusive():
                def release(name, automatic):
                    with self.lock:
                        exempt = self.waiting_task if automatic and op == "auto" else None
                    if self.jobs and self.jobs.busy(preparing=exempt):
                        raise Problem("busy")
                    self._report("unloading", active=name)
                    device.change(name, "stop", automatic)
                if op == "cleanup":
                    for name in expected:
                        release(name, False)
                else:
                    for target in TARGETS:
                        snap = device.snapshot()
                        item = next(m for m in snap[0] if m["id"] == target)
                        if item["state"] != "idle":
                            continue
                        # Do not evict a model for an incomplete download or a
                        # target another client is already launching.
                        device.guard(device.read(RUNTIME))
                        device.ensure_space(target, self.cleanup, snap[1], release)
                        self._report("loading", active=target, snapshot=snap)
                        device.change(target, "launch")
                snap = device.snapshot()
        kinds = {m["state"] for m in snap[0]}
        if "loading" in kinds:
            self._report("loading", snapshot=snap)
        elif "missing" in kinds or "downloading" in kinds:
            self._report("attention", "missing", snapshot=snap)
        elif "unsupported" in kinds:
            self._report("attention", "unsupported", snapshot=snap)
        else:
            self._report("ready" if kinds == {"ready"} else "off", snapshot=snap)

    def check(self, op="auto", expected=None):
        if not self.management:
            self.observe(self.model.status())
            return
        with self.lock:
            if op == "auto" and not self.enabled:
                op = "inspect"
            serial = self.serial
        try:
            self._apply(op, expected or [], serial)
        except Problem as error:
            self._report("waiting" if error.code == "busy" else "attention", error.code)
        except TimeoutError:
            self._report("attention", "timeout")
        except (OSError, http.client.HTTPException):
            self._report("attention", "offline")
        except (ValueError, KeyError, TypeError, AttributeError, RecursionError):
            self._report("attention", "unsupported")
        except Exception:
            self._report("attention", "failed")
        finally:
            with self.model.guard:
                self.model.last = None
            with self.lock:
                delay = 5 if self.phase in ("waiting", "loading") else 60
                if self.reason in ("failed", "timeout", "permission", "memory", "conflict"):
                    delay = 180
                self.next_check = time.monotonic() + delay

    def _run(self):
        while not self.stop.is_set():
            self.event.wait(4)
            with self.lock:
                if self.stop.is_set():
                    break
                self.event.clear()
                if not self.command and self.enabled and time.monotonic() >= self.next_check:
                    self.command = ("auto", [])
                if not self.command:
                    continue
                op, expected = self.command
                self.command = None
                self.working = True
            try:
                self.check(op, expected)
            finally:
                with self.lock:
                    self.working = False
