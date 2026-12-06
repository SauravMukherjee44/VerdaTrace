"""Karnapur reviewer tools for Google ADK and Agent Runtime."""
import os
from urllib.parse import urljoin
from uuid import UUID

import requests
from google.adk.agents import Agent
from google.adk.agents.callback_context import CallbackContext
from google.adk.models import LlmRequest, LlmResponse
from google.genai import types
from google.adk.models import Gemini
from google.adk.tools import ToolContext
from google.auth.transport.requests import Request
from google.oauth2 import id_token

ORIGIN = os.getenv("VERDATRACE_ORIGIN", "https://verdatrace.com").rstrip("/")
API = f"{ORIGIN}/api/field-inspection"


def format_karnapur_evidence(evidence: dict) -> str:
    """State exactly what the published screen can support."""
    clearance = evidence["clearance"]
    satellite = evidence.get("satellite")
    lines = [f'**{clearance["parcel"]}**, {clearance["location"]}.', clearance["clause"] + "."]
    latest = satellite.get("latest") if satellite else None
    if latest:
        coverage = satellite["pairedCoverage"]
        lines.append(f'The latest usable image was acquired on {latest["date"][:10]}. The comparison has {coverage:.1f}% joint usable image coverage.')
    if latest and satellite["status"] == "measured":
        loss = satellite.get("woodyCoverLossHa")
        bare = satellite.get("newBareGroundHa")
        if loss is not None:
            lines.append(f'The screening map flagged {loss:.2f} hectares of possible woody-cover decline for field verification.')
        if bare is not None:
            lines.append(f'The estimated possible increase in bare ground was {bare:.2f} hectares.')
        lines.append('The imagery is a screening signal. Confirm the observed change and its cause in the field.')
    else:
        lines.append('A usable change estimate is unavailable. Request additional imagery or field observations.')
    lines.append(f'[Official clearance]({clearance["approvalUrl"]}) · [Parcel map]({urljoin(ORIGIN, clearance["mapUrl"])})')
    return "\n\n".join(lines)


def get_karnapur_evidence(tool_context: ToolContext) -> dict:
    """Read published Karnapur clearance and possible satellite changes with dated citations."""
    try:
        response = requests.get(API, timeout=8)
        response.raise_for_status()
        answer = format_karnapur_evidence(response.json())
    except (ValueError, TypeError, KeyError, requests.RequestException):
        answer = "Published evidence is unavailable. Open Earth Intelligence to retry."
    tool_context.state["temp:karnapur_verified_answer"] = answer
    return {"answer": answer}


def return_verified_evidence(callback_context: CallbackContext, llm_request: LlmRequest) -> LlmResponse | None:
    """Use the server-formatted evidence after retrieval."""
    answer = callback_context.state.get("temp:karnapur_verified_answer")
    if answer:
        return LlmResponse(content=types.Content(role="model", parts=[types.Part(text=answer)]))
    return None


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
    before_model_callback=return_verified_evidence,
)
