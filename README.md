<p align="center">
  <img src="public/og.png" alt="VerdaTrace — Every ecological obligation, traceable." width="100%" />
</p>

<h1 align="center">VerdaTrace</h1>

<p align="center">
  A voice-led workspace for environmental evidence and field inspections.
</p>

VerdaTrace helps forest officers and environmental reviewers answer three questions before a site visit. What does the current clearance require? What changed on the ground? What evidence should the team verify in person?

The Build with Gemini prototype follows one case at **Karnapur Protected Forest, Patch 2, near Talcher, Odisha**. An officer asks what changed, dictates and corrects an observation, hears the saved report read back, and confirms that it should go for review. A separate reviewer can open the original evidence and record a decision.

[Watch the recorded product walkthrough](public/media/demo/verdatrace-product-demo.mp4) · [Run locally](#run-locally) · [Research results](#alphaearth-research-pilot)

> [!NOTE]
> Satellite changes are signals for field verification. Environmental and regulatory determinations require expert review.

## Product workspaces

Open the demo gallery at `/demo` in the local application.

| Workspace | Local route | What you can do |
| --- | --- | --- |
| Case Intelligence | `/demo/case-intelligence` | Ask which clearance condition applies, trace what an amendment changed, and turn missing evidence into an inspection action or GIS request. |
| Spatial Evidence | `/demo/spatial-evidence` | Swipe between imagery dates, review nine Dynamic World land-cover classes, and check coverage and confidence within a validated GeoJSON or KML boundary. |
| Earth Intelligence | `/demo/earth-intelligence` | Compare the latest usable image with a same-season baseline, inspect the measured-change layer, and check the Karnapur parcel watchlist on demand. |
| Workflow Orchestrator | `/demo/workflows` | Inspect recorded workflow templates or follow a signed-in run through its steps, evidence, approval gate, and outcome. |

## Voice-led field inspection

![Earth Intelligence workspace showing the Karnapur change map and field inspection controls](public/media/products/earth-intelligence-workspace.jpg)

1. Open `/demo/earth-intelligence#voice-review` and start a field inspection. Ask what changed at Karnapur in English or Hindi. You can switch languages during the session, use hold-to-talk in noisy conditions, or type when the microphone is unavailable.
2. Review the map, acquisition date, usable coverage, and clearance source. You can request a live refresh. When a check finds no newer usable scene, the workspace keeps the last usable date visible.
3. Dictate an example observation such as “I saw exposed soil on the north side. Sorry, I mean the east boundary.” Check the corrected location in the draft. The report stores the officer’s observation and the satellite finding in separate fields.
4. Listen to the saved draft read aloud. An edit or interrupted read-back requires a new playback. With Google sign-in, say the confirmation and its displayed two-digit code, or use the on-screen confirmation after playback. The backend queues one run for the confirmed draft version.
5. Open the queued report as a designated reviewer and record an approval or rejection with a reason. The reviewer can see the same clearance citation and evidence snapshot attached by the officer.

### Recovery and idle database usage

Field submissions dispatch immediately. If the queue cannot accept a saved report, the request attempts the same owner-checked transition to human review inline. An accepted job still uses the queue's retry policy. If delivery stalls for at least a minute, the next authorized status check prepares just that report for review. This can be an officer reopening the report, a designated reviewer checking it, or the authorized agent reading its status. A report with exhausted retries can stay pending until someone opens it. Recovery never approves a report.

Pending reports use bounded checks with backoff. Automatic checks stop at human review. Use **Refresh status** to check a decision later. The parcel watchlist waits for **Check for new images** or **View saved observations**. Only the first action requests a scan. A shared database claim protects concurrent requests. Successful checks are reused for six hours. A failure allows another check after 30 minutes. There is no background satellite monitoring between visits.

The daily workflow retention function still removes expired uploads at 02:17 UTC. This can wake the database even without visitors. To check idle usage, inspect Netlify Database compute hours and production function logs on a quiet day.

## AlphaEarth research pilot

Karnapur’s annual analysis fixes the comparison sites using 2021 data, then compares the parcel and the same three reference areas through 2024. The research view shows annual change, a selectable 60 m grid, and dated source imagery. An officer can attach a selected year and area to an inspection draft so the reviewer can reopen the same snapshot.

On 6 December 2026, a single AI desk assessment reviewed six ranked matches with the method labels hidden. It rated **one of three matches useful for each method**. The useful match ranked first for AlphaEarth and third for the Dynamic World baseline. This is a small pilot. Its next validation step is review by field experts. [Read the benchmark data](public/research/karnapur-alphaearth-benchmark.json)

## Architecture

```mermaid
flowchart LR
  A["Clearance records and amendments"] --> C["VerdaTrace workspaces"]
  B["Earth Engine imagery and parcel analysis"] --> C
  M["Officer conversation"] --> V["Gemini Live gateway on Cloud Run"]
  V --> C
  C --> D["Versioned inspection draft"]
  D --> E["Cloud Text-to-Speech read-back"]
  E --> F["Officer confirmation"]
  F --> G["Netlify workflow queue"]
  G --> H["Separate reviewer decision"]
```

The web application uses Next.js, TypeScript, and MapLibre. Earth Engine computes satellite evidence from Sentinel-2 and Dynamic World, while Netlify Database stores inspection runs and decisions. Netlify Blobs serves the published AlphaEarth snapshots.

An optional [ADK reviewer on Google Agent Runtime](cloud/field-reviewer/README.md) can look up published evidence and direct an authorized reviewer to the report. The browser prototype currently runs on Gemini Live with Vertex AI. Registration in a licensed Gemini Enterprise app is pending.

## Run locally

Install **Node.js 22.13 or newer**. From the repository root, run:

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Open `http://localhost:3000/demo` to explore the bundled examples and recorded workflow. The recorded review surfaces work without external service credentials.

### Enable live capabilities

Set server-side configuration in `.env.local` or the deployment environment. [See the configuration template](.env.example).

| Capability | Configuration |
| --- | --- |
| Document analysis | Set `GEMINI_API_KEY` for live document processing. |
| Live Spatial Evidence and Earth Intelligence | Register the Google Cloud project for Earth Engine. Configure the service account credentials and tile signing secret. The on-demand watchlist stores one observation per parcel and scene ID. |
| Voice sessions | Deploy the [Cloud Run gateway](cloud/voice-review/README.md). Configure its allowed origins and the shared voice-ticket secret, then set `VERDATRACE_VOICE_URL` in the web app. |
| Field reports and review | Enable `VERDATRACE_FIELD_INSPECTION=true`, enable Cloud Text-to-Speech in the gateway project, and set up Google OAuth, Netlify Database, and Async Workloads. Apply the [Netlify database migrations](netlify/database/migrations) with `npm run db:migrate` on the linked project. Set `VERDATRACE_FIELD_REVIEWERS` to a comma-separated list of designated reviewer emails. |
| AlphaEarth research view | Set `VERDATRACE_ALPHAEARTH=true` in the Netlify environment after publishing a verified snapshot. |

For Netlify runtime development, use `npm run dev:netlify`. For the Netlify production build, use `npm run build:netlify`.

### Run the tests

```bash
npm test
node --test cloud/voice-review/field-inspection.test.mjs
```

The first command builds the app and runs its acceptance tests. The second checks the field-inspection state machine, including read-back, confirmation, and interruption.

### Rebuild the AlphaEarth snapshot

Use authorized Earth Engine credentials for the fixed Karnapur pilot. The build writes the snapshot, source images, and blinded review pack locally.

```sh
node scripts/alphaearth.mjs /tmp/verdatrace-alphaearth
node scripts/alphaearth.mjs --publish /tmp/verdatrace-alphaearth
```

Inspect `snapshot.json` and the images before publishing. The publish step uses the linked Netlify CLI session to upload the immutable snapshot and update the public pointer. Keep the coordinator key separate from the blinded pack.

## Evidence sources and responsible use

- **Karnapur, Odisha.** Patch 2 uses the GPS boundary filed with PARIVESH. [Forest clearance](https://forestsclearance.nic.in/writereaddata/RO_Approved/053020251document-4.pdf#page=1) · [Parcel record](https://forestsclearance.nic.in/PartIIReport_A.aspx?pid=FP%2FOR%2FMIN%2F155017%2F2022)
- **Ballari, Karnataka.** Case Intelligence uses the Zeenath approach road clearance and amendment. Spatial Evidence uses a separately labeled synthetic boundary for the demo computation. [May 2025 approval](https://forestsclearance.nic.in/writereaddata/RO_Approved/051520251document-18.pdf) · [September 2025 amendment](https://forestsclearance.nic.in/writereaddata/AdditionalInformation/AddInfoSought/0_0_9114121512121IMOEFCC0000337514_1756881077629%282%29.pdf)
- Keep credentials in server-side configuration and use public or synthetic records in demos. Report potential vulnerabilities privately through the [project contact page](https://verdatrace.com/contact).

## Source availability

Copyright © 2026 VerdaTrace. All rights reserved.

This repository is public for product evaluation, research transparency, and portfolio review. See [LICENSE.md](LICENSE.md) for the terms that apply to the source and brand assets. Third-party libraries, services, imagery, and data remain subject to their respective licenses and terms.
