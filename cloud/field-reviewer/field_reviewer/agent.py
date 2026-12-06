"""Karnapur reviewer tools for Google ADK and Agent Runtime."""
import os
from urllib.parse import urljoin
from uuid import UUID

import requests
from google.adk.agents import Agent
from google.adk.models import Gemini
from google.adk.tools import ToolContext
from google.auth.transport.requests import Request
from google.oauth2 import id_token

ORIGIN = os.getenv("VERDATRACE_ORIGIN", "https://verdatrace.com").rstrip("/")
API = f"{ORIGIN}/api/field-inspection"


def get_karnapur_evidence() -> dict:
    """Read the current published Karnapur clearance, satellite coverage and change evidence."""
    try:
        response = requests.get(API, timeout=8)
        response.raise_for_status()
        evidence = response.json()
        return {
            "clearance": evidence["clearance"],
            "satellite": evidence["satellite"],
            "watchStatus": evidence["watchStatus"],
            "mapUrl": urljoin(ORIGIN, evidence["clearance"]["mapUrl"]),
        }
    except (ValueError, KeyError, requests.RequestException):
        return {"error": "Published evidence is unavailable. Open Earth Intelligence to retry."}


def get_inspection_status(run_id: str, tool_context: ToolContext) -> dict:
    """Get status for an inspection run when this session is linked to a designated reviewer."""
    try:
        canonical_id = str(UUID(run_id))
    except ValueError:
        return {"error": "Provide the report run UUID."}
    review_url = f"{ORIGIN}/demo/earth-intelligence/review?run={canonical_id}"
    # The Runtime identity comes from the invocation. A model, prompt, tool argument,
    # or persistent agent state cannot select the user's identity.
    actor = tool_context.user_id
    if not isinstance(actor, str) or "@" not in actor:
        return {"reviewUrl": review_url, "message": "Open the report and sign in with your reviewer account."}
    try:
        token = id_token.fetch_id_token(Request(), f"{ORIGIN}/api/field-inspection")
        response = requests.get(
            API,
            params={"run": canonical_id},
            headers={"Authorization": f"Bearer {token}", "X-VerdaTrace-Reviewer": actor},
            timeout=8,
        )
        response.raise_for_status()
        return {**response.json(), "reviewUrl": review_url}
    except Exception:
        # Omit upstream errors, tokens and internal identity information from the model.
        return {"reviewUrl": review_url, "message": "Open the report and sign in with your reviewer account."}


root_agent = Agent(
    name="verdatrace_field_reviewer",
    model=Gemini(
        model=os.getenv("VERDATRACE_REVIEWER_MODEL", "gemini-3.5-flash"),
        client_kwargs={"enterprise": True, "location": "global"},
    ),
    description="Review the published Karnapur clearance and parcel evidence and open a field inspection for human approval.",
    instruction=(
        "Review Karnapur Protected Forest near Talcher, Odisha. Use get_karnapur_evidence before "
        "describing changes. Cite the acquisition date, coverage, source and possible signals. "
        "When coverage is insufficient, say so. Describe satellite signals separately from officer observations. "
        "Only use get_inspection_status after the reviewer provides a run UUID. Use the authenticated "
        "reviewer link for approval or rejection. Never claim an approval occurred unless the tool returns it."
    ),
    tools=[get_karnapur_evidence, get_inspection_status],
)
