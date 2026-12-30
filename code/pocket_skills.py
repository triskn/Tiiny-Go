"""Built-in writing presets. Each job checks the prompt revision before running."""
import hashlib

from jobs import Fault
from native_tasks import execute

PRESETS = {
    "meeting-action-items": (
        "Meeting follow-up", "Turn meeting notes into decisions, owners and next steps.",
        "Extract decisions and next steps. List owners, deadlines and unanswered questions. "
        "Keep exact dates and names. Clearly mark anything missing."),
    "humanizer": (
        "Polish a draft", "Make a draft sound natural while preserving its meaning.",
        "Rewrite the user's draft in a clear, natural voice. Retain dates, facts, intent and names. "
        "Return the revised draft only."),
    "grilling": (
        "Challenge a plan", "Identify risks, assumptions and questions worth asking.",
        "Read the proposed plan. Ask the five most consequential questions and explain what evidence "
        "would resolve each. Separate unsupported assumptions from facts."),
    "document-to-action-items": (
        "Document actions", "Find obligations and deadlines with references to the supplied text.",
        "List actions, owners and dates from the document. Include a short supporting excerpt for each. "
        "Keep original project names and distinguish firm commitments from proposals."),
    "weekly-review-planning": (
        "Weekly review", "Summarize progress, blockers and next steps from your notes.",
        "Create a weekly review with achievements, unresolved issues, and a prioritized plan for next week. "
        "Use only the supplied notes. Label any recommendations explicitly."),
}


class PocketSkills:
    def __init__(self, model):
        self.model = model

    def cards(self):
        return [dict(id=key, name=value[0], description=value[1], source="Built in")
                for key, value in PRESETS.items()]

    def require(self, key):
        if not isinstance(key, str) or key not in PRESETS:
            raise Fault(409, "skill", "Choose an available writing preset.")
        return hashlib.sha256(PRESETS[key][2].encode()).hexdigest()

    def execute(self, model, job, text, key, digest, *, web_context=None):
        if self.require(key) != digest:
            raise Fault(409, "skill", "The writing preset changed. Review it and try again.")
        return execute(model, job, text, PRESETS[key][2], web_context=web_context)
