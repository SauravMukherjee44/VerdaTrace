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

export const workspaceProducts = {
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
