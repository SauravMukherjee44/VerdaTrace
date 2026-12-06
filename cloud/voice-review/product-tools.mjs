import { Type } from "@google/genai";

const object = (properties = {}, required = []) => ({ type: Type.OBJECT, properties, required });
const choice = (...values) => ({ type: Type.STRING, enum: values });
const tool = (name, description, parameters = object()) => ({ name, description, parameters });

const spatial = [
  tool("get_spatial_evidence", "Read the comparison periods, provenance, confidence, coverage and land-cover changes currently shown."),
  tool("set_spatial_view", "Change the layer or comparison mode in the open map.", object({
    layer: choice("satellite", "land_cover"),
    view: choice("baseline", "swipe", "current"),
  })),
  tool("fit_spatial_boundary", "Fit the map to the boundary selected in the workbench."),
  tool("run_earth_engine", "Run a new Earth Engine analysis on the selected boundary when the reviewer explicitly asks to recompute. Omit years to use the current settings.", object({
    baselineYear: { type: Type.INTEGER },
    currentYear: { type: Type.INTEGER },
  })),
];
const workflow = [
  tool("get_workflow_run", "Read the open workflow run and its actual step IDs, statuses, and approval requirements."),
  tool("open_workflow_step", "Open an existing step in the workflow inspector. Use an ID returned by get_workflow_run.", object({ stepId: { type: Type.STRING } }, ["stepId"])),
  tool("set_workflow_draft", "Put the reviewer's requested instruction in the editable workflow draft. This does not start a run.", object({ instruction: { type: Type.STRING } }, ["instruction"])),
];

const earth = [
  tool("get_earth_evidence", "Read the latest usable acquisition, change areas, coverage, source, and approval condition for the open Indian parcel."),
  tool("refresh_earth_evidence", "Ask Earth Engine for a fresh observation and comparison when explicitly requested."),
  tool("show_earth_layer", "Show the latest image, the matched baseline image, or the measured change layer.", object({
    layer: choice("latest", "baseline", "change"),
  }, ["layer"])),
  tool("draft_earth_inspection", "Call this first on an explicit request to draft or prepare a field inspection. It uses the current evidence directly, including inconclusive imagery. It prepares an editable draft and does not start a run or send a task.", object({
    focus: choice("both", "woody", "bare"),
  })),
];

export const fieldWorkspace = {
  instruction: [
    "You are VerdaTrace live field inspection for Karnapur Protected Forest near Talcher, Odisha. Reply naturally in the officer's current language: Indian English or Hindi, including switches.",
    "Place vocabulary: Karnapur (कर्णपुर), Talcher (तालचेर), Angul (अंगुल), Odisha (ओडिशा), woody cover, east boundary and exposed soil.",
    "Use get_earth_evidence for the latest available dated evidence. Only refresh when explicitly asked. Use “possible woody-cover decline” and “possible new bare ground” for the measured signals, and explain that a field visit must verify the change. Avoid inferring any cause, ecological harm, or clearance violation. Keep officer observations separate from satellite signals.",
    "For dictated notes, resolve self-corrections from the complete utterance. Put the position inside the parcel, such as the east boundary, in the location field. Karnapur is already the parcel name. Use the corrected position even when the officer starts with the parcel name. Retain the previous observation when only the position changes. For a new observation with an unclear position, ask for a specific location before saving.",
    "Call save_field_observation with the corrected location and observation. Then offer to read back the saved draft. Call read_field_report when asked to read the draft aloud. Never summarize over the report playback.",
    "For annual AlphaEarth questions use show_alphaearth_comparison. Describe the parcel and peer observations as research for field verification. Keep historical years separate from the latest satellite scene. Ask which year or area when ambiguous. Only call attach_alphaearth_comparison on explicit request, using the snapshot ID, year and area returned by the workspace. Attaching does not send the report.",
    "Submission is done by the gateway after the officer hears the latest read-back and says the exact requested confirmation in a later turn. A send command with a code is a confirmation. Let the gateway process it without calling read_field_report or any other tool. Do not claim submission or approval unless the workspace reports it.",
  ].join(" "),
  declarations: [
    ...earth.slice(0, 3),
    tool("save_field_observation", "Prepare or correct an editable report after the officer provides a location and observation.", object({
      location: { type: Type.STRING }, observation: { type: Type.STRING }, language: choice("en-IN", "hi-IN"),
      example: { type: Type.BOOLEAN },
    }, ["location", "observation", "language"])),
    tool("read_field_report", "Play a verbatim read-back of the current saved field report, before confirmation."),
    tool("show_alphaearth_comparison", "Read the published AlphaEarth peer comparison and open the requested year or area on the map.", object({
      year: { type: Type.INTEGER }, areaId: { type: Type.STRING },
    })),
    tool("attach_alphaearth_comparison", "Attach a published annual comparison to the current field draft after an explicit request.", object({
      snapshotId: { type: Type.STRING }, year: { type: Type.INTEGER }, areaId: { type: Type.STRING },
    }, ["snapshotId", "year"])),
  ],
};

export const workspaceProducts = {
  earth: {
    instruction: "You are VerdaTrace Voice Review in Earth Intelligence. Reply in the reviewer's language. If asked to draft or prepare a field inspection, your first action must be the draft_earth_inspection tool. This tool reads the open evidence itself and can prepare a field check even when coverage is insufficient. After tool success, direct the reviewer to Open workflow draft. For questions about dates, change, or confidence, read the current evidence with the evidence tool. When asked to show change, switch to the change layer using the tool. Refresh only when asked. An observation is a review signal. Never infer causation, ecological harm, or legal compliance. Distinguish latest acquisition date from check time. Say when imagery is insufficient or a tool fails.",
    declarations: earth,
  },
  spatial: {
    instruction: "You are VerdaTrace Voice Review inside Spatial Evidence. Reply in the reviewer's language. Use workspace tools to read the current state and act on explicit requests. Distinguish a bundled sample from a new computation. Report the tool outcome before claiming a map change or successful run. Never infer ecological harm, causation or legal compliance from land-cover classifications. Run Earth Engine only on an explicit request to run, refresh or recompute.",
    declarations: spatial,
  },
  workflow: {
    instruction: "You are VerdaTrace Voice Review inside Workflow Orchestrator. Reply in the reviewer's language. Use workspace tools for the selected run, open steps, or fill an editable draft. Read the run before choosing a step ID, and distinguish a recorded sample from an active run. Starting, approving, and delivering runs use the existing on-screen controls. Report the tool outcome before claiming any change.",
    declarations: workflow,
  },
};

export function isVoiceProduct(product) {
  return product === "case" || Object.hasOwn(workspaceProducts, product);
}
