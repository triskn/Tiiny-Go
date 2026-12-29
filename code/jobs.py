"""A durable Pocket queue. Jobs outlive the submitting browser."""

import json
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import websearch
from broker import MAX_CHARS, encode, stamp
from native_tasks import execute


class Fault(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code


def valid_id(value):
    try:
        return type(value) is str and str(uuid.UUID(value, version=4)) == value
    except ValueError:
        return False


def check_input(payload):
    job = payload.get("id")
    text = payload.get("text")
    if not valid_id(job):
        raise Fault(400, "id", "Invalid task ID. Submit the task again.")
    if not isinstance(text, str) or not 1 <= len(text.strip()) <= MAX_CHARS or "\0" in text:
        raise Fault(400, "length", "Enter between 1 and 6,000 characters.")
    try:
        text.encode("utf-8")
    except UnicodeError:
        raise Fault(400, "encoding", "The text contains unsupported characters.") from None
    return job, text.strip().replace("\r\n", "\n").replace("\r", "\n")


UNCERTAIN = "This task was interrupted and was not retried. Check the result before submitting again."
FAILED = "The local model did not finish. Check Models or shorten your input."
UNAVAILABLE = "Pocket was busy or unavailable. This task was not sent to the model."
MISSED = "This run missed its five-minute window and was skipped."
INVALID_SKILL = "The selected preset changed or is unavailable. Choose it again."
SEARCH_FAILED = "Web search failed. No answer was generated."
WEB_COLUMNS = ("webQuery TEXT", "webProvider TEXT", "sources TEXT", "searchedAt INTEGER")
WEB_FIELDS = ",".join(column.split()[0] for column in WEB_COLUMNS)
PUBLIC = ("id,text,status,createdAt,startedAt,finishedAt,result,error,"
          "skillId,runAt,repeat,timezone,errorCode,scheduleError," + WEB_FIELDS)
ALLOWED = 4
VISIBLE = 120
MAX_QUEUE_SECONDS = 360
GRACE_MS = 5 * 60 * 1000


def check_web_query(payload):
    # Missing is a distinct input for replay checks. Null and empty are invalid.
    if "webQuery" not in payload:
        return None
    try:
        return websearch.validate_query(payload["webQuery"])
    except websearch.SearchError as exc:
        raise Fault(400, exc.code, "Check your search query.") from None


def public_record(row, fields):
    record = {key: row[key] for key in fields.split(",")}
    if row["webQuery"] is None:
        for key in WEB_FIELDS.split(","):
            del record[key]
    else:
        record["sources"] = json.loads(row["sources"]) if row["sources"] else []
    return record


def provider_matches(row):
    return row["webQuery"] is None or row["webProvider"] == websearch.PROVIDER


def lookup_web(item, cancelled):
    """Search once outside queue locks. Only the approved query leaves the device."""
    if cancelled():
        raise InterruptedError()
    if not provider_matches(item):
        raise websearch.SearchError("web_unavailable")
    result = websearch.search(item["webQuery"], cancelled)
    if cancelled():
        raise InterruptedError()
    if not result["sources"] or not result["context"].strip():
        raise websearch.SearchError("web_empty")
    # Store only citations. Excerpts and prompt context belong to this inference.
    sources = [{"title": source["title"], "url": source["url"]} for source in result["sources"]]
    return result["context"], encode(sources).decode(), result["searchedAt"]


def check_task(payload):
    allowed = {"id", "text", "skillId", "runAt", "repeat", "timezone", "webQuery"}
    if not isinstance(payload, dict) or set(payload) - allowed:
        raise Fault(400, "fields", "Check the task settings.")
    job, text = check_input(payload)
    skill = payload.get("skillId")
    if "skillId" in payload and not (isinstance(skill, str) and skill.strip() and skill.isprintable()):
        raise Fault(400, "skill", INVALID_SKILL)
    at, repeat, zone = payload.get("runAt"), payload.get("repeat", "once"), payload.get("timezone")
    try:
        if repeat not in ("once", "daily") or (repeat == "daily" and not zone):
            raise ValueError()
        if "timezone" in payload:
            if at is None or not isinstance(zone, str) or not zone.isascii() or len(zone) > 128:
                raise ValueError()
            ZoneInfo(zone)
        # Never reinterpret a malformed or null schedule as an immediate submission.
        if "runAt" in payload and (type(at) is not int or not 0 <= at < 253370764800000):
            raise ValueError()  # Keep one calendar year of headroom for the next occurrence.
    except (ValueError, KeyError, OSError):
        raise Fault(400, "schedule", "Check the time, repeat setting and time zone.") from None
    return dict(id=job, text=text, skillId=skill, runAt=at, repeat=repeat, timezone=zone,
                webQuery=check_web_query(payload))


def next_daily(at, timezone, now):
    """Keep local wall time. Skip nonexistent times and use the first fold only."""
    zone = ZoneInfo(timezone)
    origin = datetime.fromtimestamp(at // 1000, zone)
    # A long outage can end just after today's slot, even across local midnight.
    earliest = now - GRACE_MS
    day = max(origin.date() + timedelta(days=1), datetime.fromtimestamp(earliest // 1000, zone).date())
    while True:
        target = datetime.combine(day, origin.time(), zone).replace(fold=0)
        seconds = int(target.timestamp())
        candidate = seconds * 1000 + at % 1000
        if candidate >= earliest and datetime.fromtimestamp(seconds, zone) == target:
            return candidate
        day += timedelta(days=1)


class Jobs:
    def __init__(self, path, model, *, guest=False):
        self.lock = threading.RLock()
        self.guest = guest
        # Guest queues share only this dispatch gate, never records or wakeups.
        self.dispatch = threading.Lock()
        self.care = None
        self.c = sqlite3.connect(path, check_same_thread=False, timeout=6)
        self.c.row_factory = sqlite3.Row
        self.c.execute("PRAGMA synchronous=FULL")
        self.c.execute("PRAGMA secure_delete=ON")
        self.c.execute("PRAGMA journal_mode=DELETE")
        self.model = model
        self.go = threading.Event()
        self.alarm = threading.Event()
        self.stop = threading.Event()
        self.closing = False
        self.transcribing = False
        # Optional chat store shares this worker, capacity, drain lock and ASR exclusion.
        self.chats = None
        self.skills = None
        self.worker = threading.Thread(target=self._worker, daemon=True, name="task-worker")
        self.timer = threading.Thread(target=self._timer, daemon=True, name="task-scheduler")
        with self.c:
            self.c.execute("BEGIN IMMEDIATE")
            self.c.execute("""CREATE TABLE IF NOT EXISTS tasks(
                id TEXT PRIMARY KEY,text TEXT NOT NULL,status TEXT NOT NULL,createdAt INTEGER NOT NULL,
                startedAt INTEGER,finishedAt INTEGER,result TEXT,error TEXT,trace TEXT)""")
            self.c.execute("CREATE TABLE IF NOT EXISTS retired(id TEXT PRIMARY KEY)")
            columns = {row["name"] for row in self.c.execute("PRAGMA table_info(tasks)")}
            for definition in (
                "skillId TEXT", "skillDigest TEXT", "runAt INTEGER", "repeat TEXT NOT NULL DEFAULT 'once'",
                "timezone TEXT", "queuedAt INTEGER", "errorCode TEXT", "scheduleError TEXT",
                *WEB_COLUMNS,
            ):
                if definition.split()[0] not in columns:
                    self.c.execute("ALTER TABLE tasks ADD COLUMN " + definition)
            # An app crash is not the same as a disconnected viewer. Don't repeat old work.
            self.c.execute(
                "UPDATE tasks SET status='uncertain',errorCode='uncertain',error=?,finishedAt=? "
                "WHERE status IN ('running','queued')",
                (UNCERTAIN, stamp()),
            )

    def start(self):
        with self.lock:
            if self.worker.ident is None:
                self.worker.start()
                self.timer.start()

    def all(self):
        with self.lock:
            return [
                public_record(r, PUBLIC) for r in self.c.execute("SELECT " + PUBLIC + " FROM tasks ORDER BY rowid DESC")
            ]

    def summaries(self):
        with self.lock:
            return [dict(r) for r in self.c.execute("SELECT id,status,finishedAt FROM tasks ORDER BY rowid DESC")]

    def pending_count(self):
        with self.lock:
            count = self.c.execute(
                "SELECT COUNT(*) FROM tasks WHERE status IN ('running','queued')"
            ).fetchone()[0]
            return count + (self.chats.pending_count() if self.chats else 0)

    def busy(self, preparing=None):
        with self.lock:
            count = self.pending_count()
            if preparing is not None and count == 1:
                # Only the scheduled row waiting for its own model is exempt.
                if self.c.execute(
                    "SELECT 1 FROM tasks WHERE id=? AND status='queued' AND runAt IS NOT NULL",
                    (preparing,),
                ).fetchone():
                    count = 0
            return self.transcribing or count > 0

    @contextmanager
    def voice_slot(self):
        # Reserve inference only after the upload. An accepted text job takes precedence.
        # Text submitted during ASR can still queue, but the worker waits for release.
        with self.lock:
            if self.closing or self.stop.is_set():
                raise Fault(503, "stopping", "The task service is shutting down.")
            if self.busy():
                raise Fault(429, "busy", "Pocket is processing a task. Try recording after it finishes.")
            self.transcribing = True
        try:
            yield
        finally:
            with self.lock:
                self.transcribing = False
            self.go.set()
            self.alarm.set()

    def begin_stop(self):
        # Future schedules are durable and do not prevent an idle service from stopping.
        with self.lock:
            if self.busy():
                return False
            self.closing = True
            return True

    def _get(self, job):
        row = self.c.execute("SELECT " + PUBLIC + " FROM tasks WHERE id=?", (job,)).fetchone()
        return public_record(row, PUBLIC) if row else None

    def _replay(self, entry):
        existing = self._get(entry["id"])
        if existing:
            if any(existing.get(k) != v for k, v in entry.items()):
                raise Fault(409, "conflict", "This ID was already used for a different task. Review the task history.")
            return existing
        if self.c.execute("SELECT 1 FROM retired WHERE id=?", (entry["id"],)).fetchone():
            raise Fault(409, "retired", "This task was deleted. It was not run again.")
        if self.closing or self.stop.is_set():
            raise Fault(503, "stopping", "The task service is shutting down.")
        return None

    def _digest(self, skill):
        if not self.skills:
            raise Fault(400, "skill", INVALID_SKILL)
        digest = self.skills.require(skill)
        if not isinstance(digest, str) or not digest:
            raise Fault(400, "skill", INVALID_SKILL)
        return digest

    def _skill_valid(self, row):
        if row["skillId"] is None:
            return True
        try:
            return self._digest(row["skillId"]) == row["skillDigest"]
        except Fault:
            return False

    def _full(self):
        return self.c.execute("SELECT COUNT(*) FROM tasks").fetchone()[0] >= VISIBLE

    def submit(self, payload):
        entry = check_task(payload)
        at = entry["runAt"]
        with self.lock:
            existing = self._replay(entry)
            if existing:
                return 200, existing
        # Neither a slow model probe nor a future submission should block the shared worker.
        digest = self._digest(entry["skillId"]) if entry["skillId"] else None
        device = self.model.status() if at is None else None
        with self.lock, self.c:
            existing = self._replay(entry)
            if existing:
                return 200, existing
            now = stamp()
            if at is not None and at <= now:
                raise Fault(409, "expired_schedule", "Choose a future time.")
            if at is None and self.pending_count() >= ALLOWED:
                raise Fault(429, "busy", "The queue holds four requests. Try again after one finishes.")
            if self._full():
                raise Fault(409, "full", "History is full. Delete completed tasks in the manager first.")
            if device is not None and device.get("accessDenied"):
                raise Fault(503, "permission", "Check model access in TiinyOS.")
            if device is not None and not device["ready"]:
                raise Fault(409, "offline", "The model is not ready. No task was submitted.")
            self.c.execute(
                "INSERT INTO tasks(id,text,status,createdAt,queuedAt,skillId,skillDigest,runAt,repeat,timezone,"
                "webQuery,webProvider) "
                "VALUES(:id,:text,:status,:now,:queued,:skillId,:digest,:runAt,:repeat,:timezone,:webQuery,:provider)",
                dict(entry, status="scheduled" if at is not None else "queued", now=now,
                     provider=websearch.PROVIDER if entry["webQuery"] is not None else None,
                     queued=None if at is not None else now, digest=digest),
            )
            item = self._get(entry["id"])
        (self.alarm if at is not None else self.go).set()
        return 202, item

    def cancel_schedule(self, job):
        if not valid_id(job):
            raise Fault(400, "id", "Invalid task ID.")
        with self.lock, self.c:
            item = self._get(job)
            if not item:
                raise Fault(404, "gone", "This record was deleted.")
            if item["status"] == "cancelled":
                return item
            if item["status"] != "scheduled":
                raise Fault(409, "active", "This task has started or finished. Its schedule can no longer be cancelled.")
            self.c.execute("UPDATE tasks SET status='cancelled',finishedAt=? WHERE id=?", (stamp(), job))
            self.alarm.set()
            return self._get(job)

    def delete(self, job):
        if not valid_id(job):
            raise Fault(400, "id", "Invalid task ID.")
        with self.lock, self.c:
            item = self.c.execute("SELECT status FROM tasks WHERE id=?", (job,)).fetchone()
            if not item:
                raise Fault(404, "gone", "This record was deleted.")
            if item[0] not in ("done", "failed", "uncertain", "cancelled"):
                raise Fault(409, "active", "Wait until the task finishes before deleting it.")
            self.c.execute("INSERT INTO retired(id) VALUES(?)", (job,))
            self.c.execute("DELETE FROM tasks WHERE id=?", (job,))

    def _renew(self, row, now):
        # This runs in the same transaction as consuming the current occurrence.
        # Each occurrence has its own ID, immutable input, skill version and result.
        if row["repeat"] != "daily":
            return
        if self._full():
            reason = "full"
        else:
            try:
                at = next_daily(row["runAt"], row["timezone"], now)
            except (ValueError, KeyError, OSError, OverflowError):
                reason = "schedule"
            else:
                self.c.execute(
                    "INSERT INTO tasks(id,text,status,createdAt,skillId,skillDigest,runAt,repeat,timezone,"
                    "webQuery,webProvider) VALUES(?,?,'scheduled',?,?,?,?,'daily',?,?,?)",
                    (str(uuid.uuid4()), row["text"], now, row["skillId"], row["skillDigest"], at,
                     row["timezone"], row["webQuery"], row["webProvider"]),
                )
                return
        # Keep today's job and report that tomorrow's plan could not be saved.
        self.c.execute("UPDATE tasks SET scheduleError=? WHERE id=?", (reason, row["id"]))

    def _advance(self):
        """Admit at most one scheduled task. Return seconds until the next check."""
        with self.lock, self.c:
            if self.closing or self.stop.is_set():
                return 30
            now = stamp()
            while True:
                # A missed daily job can create a successor already inside the
                # grace window. Re-read in order and admit it in this same tick.
                row = self.c.execute(
                    "SELECT * FROM tasks WHERE status='scheduled' ORDER BY runAt,rowid LIMIT 1"
                ).fetchone()
                if row is None:
                    return 30
                if row["runAt"] > now:
                    # Re-read wall time periodically in case the device clock changes.
                    return min(30, (row["runAt"] - now) / 1000)
                missed = now - row["runAt"] > GRACE_MS
                if not missed and (
                    self.transcribing or self.pending_count() >= ALLOWED - 1 or self.c.execute(
                        "SELECT 1 FROM tasks WHERE runAt IS NOT NULL AND status IN ('queued','running')"
                    ).fetchone()
                ):
                    # Leave room for an interactive message. Never interrupt dictation.
                    return 1
                failure = None
                if not provider_matches(row):
                    failure = ("web_unavailable", SEARCH_FAILED)
                elif not self._skill_valid(row):
                    failure = ("skill", INVALID_SKILL)
                else:
                    self._renew(row, now)
                    if missed:
                        failure = ("missed", MISSED)
                if failure:
                    self.c.execute(
                        "UPDATE tasks SET status='failed',finishedAt=?,errorCode=?,error=?,trace=? WHERE id=?",
                        (now, *failure, '{"unsubmitted":true}', row["id"]),
                    )
                    continue
                self.c.execute("UPDATE tasks SET status='queued',queuedAt=? WHERE id=?", (now, row["id"]))
                self.go.set()
                return 1

    def _timer(self):
        while not self.stop.is_set():
            self.alarm.clear()
            try:
                delay = self._advance()
            except Exception as exc:
                print(json.dumps(dict(at=stamp(), event="schedule_error", kind=type(exc).__name__)), flush=True)
                self.stop.set()
                self.go.set()
                return
            if not self.stop.is_set():
                self.alarm.wait(delay)

    def _next(self):
        with self.lock:
            if self.transcribing:
                return None
            row = self.c.execute(
                "SELECT id,text,queuedAt,runAt,skillId,skillDigest,webQuery,webProvider FROM tasks WHERE status='queued' "
                "ORDER BY queuedAt,runAt IS NOT NULL,rowid LIMIT 1"
            ).fetchone()
            if self.chats:
                chat = self.chats.next_queued()
                if chat and (not row or chat["createdAt"] <= row["queuedAt"]):
                    return chat
            return dict(row) if row else None

    def _finish(self, job, status, error=None, result=None, trace=None, code=None):
        if status not in ("done", "failed", "uncertain"):
            raise ValueError("invalid task state")
        if status != "done" and not code:
            code = status
        with self.lock, self.c:
            cur = self.c.execute(
                "UPDATE tasks SET status=?,finishedAt=?,result=?,error=?,trace=?,errorCode=? "
                "WHERE id=? AND status IN ('queued','running')",
                (status, stamp(), result, error, encode(trace or {}).decode(), code, job),
            )
            if cur.rowcount != 1:
                raise RuntimeError("lost running task")
        self.alarm.set()

    def _wait_for_slot(self, item):
        while not self.stop.is_set():
            if stamp() - item["queuedAt"] > MAX_QUEUE_SECONDS * 1000:
                self._finish(item["id"], "failed", UNAVAILABLE, trace={"unsubmitted": True}, code="busy")
                return False
            try:
                device = self.model.status()
                if device["ready"] and self.model.idle():
                    return not self.stop.is_set()
            except Exception:
                pass
            else:
                if device.get("accessDenied"):
                    self._finish(item["id"], "failed", "Check model access in TiinyOS.",
                                 trace={"unsubmitted": True}, code="permission")
                    return False
            self.stop.wait(2.5)
        return False

    def _perform(self, item):
        job = item["id"]
        if not provider_matches(item):
            return self._finish(job, "failed", SEARCH_FAILED, trace={"unsubmitted": True}, code="web_unavailable")
        if not self._skill_valid(item):
            return self._finish(job, "failed", INVALID_SKILL, trace={"unsubmitted": True}, code="skill")
        if not self._wait_for_slot(item):
            return
        with self.lock, self.c:
            updated = self.c.execute(
                "UPDATE tasks SET status='running',startedAt=? WHERE id=? AND status='queued'",
                (stamp(), job),
            )
            if updated.rowcount != 1:
                raise RuntimeError("duplicate claim")
        options = {}
        if item["webQuery"] is not None:
            try:
                context, sources, at = lookup_web(item, self.stop.is_set)
            except websearch.SearchError as exc:
                return self._finish(job, "failed", SEARCH_FAILED, trace={"unsubmitted": True}, code=exc.code)
            except InterruptedError:
                return self._finish(job, "uncertain", UNCERTAIN, trace={"unsubmitted": True})
            with self.lock, self.c:
                self.c.execute("UPDATE tasks SET sources=?,searchedAt=? WHERE id=?", (sources, at, job))
            # Another Pocket app can take the model while the network request is in flight.
            if not self._wait_for_slot(item):
                return
            options["web_context"] = context
        # Keep guest-supplied IDs inside their own queue.
        if self.stop.is_set():
            return
        execution_id = str(uuid.uuid4()) if self.guest else job
        if item["skillId"] is None:
            r = execute(self.model, execution_id, item["text"], **options)
        else:
            try:
                r = self.skills.execute(
                    self.model, execution_id, item["text"], item["skillId"], item["skillDigest"], **options
                )
            except Fault as exc:
                if exc.code != "skill":
                    raise
                return self._finish(job, "failed", INVALID_SKILL, trace={"unsubmitted": True}, code="skill")
        err = {"done": None, "failed": FAILED, "uncertain": UNCERTAIN}[r["status"]]
        self._finish(job, r["status"], err, r["result"], r["trace"], code=r.get("errorCode"))

    def _worker(self):
        while not self.stop.is_set():
            self.go.clear()
            item = None
            try:
                item = self._next()
                if not item:
                    self.go.wait(8)
                    continue
                if self.care and "chatId" not in item and item.get("runAt") is not None:
                    self.care.before_task(item["queuedAt"] + MAX_QUEUE_SECONDS * 1000, item["id"])
                while not self.stop.is_set():
                    if self.dispatch.acquire(timeout=.25):
                        try:
                            if self.stop.is_set():
                                return
                            if "chatId" in item:
                                self.chats.perform(item)
                                self.alarm.set()
                            else:
                                self._perform(item)
                        finally:
                            self.dispatch.release()
                        break
            except Exception as ex:
                print(
                    json.dumps(dict(at=stamp(), event="task_error", kind=type(ex).__name__)), flush=True
                )
                if item and "chatId" in item:
                    # A chat store write failed. Never re-run an unaccounted inference.
                    self.stop.set()
                    return
                if item:
                    try:
                        self._finish(item["id"], "uncertain", UNCERTAIN)
                    except Exception:
                        # Never run again when the durable result store cannot be updated.
                        self.stop.set()
                        return
                self.stop.wait(1)

    def shutdown(self):
        self.stop.set()
        self.go.set()
        self.alarm.set()
        if self.chats:
            self.chats.interrupt()
        if self.timer.is_alive():
            self.timer.join(4)
        if self.worker.is_alive():
            self.worker.join(4)
        if not self.worker.is_alive() and not self.timer.is_alive():
            with self.lock:
                self.c.close()
