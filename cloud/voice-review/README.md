# VerdaTrace Voice Review

The gateway opens a Gemini Live session for the public Zeenath case. It resolves parcel references against the documented September 2025 amendment and writes confirmed requests to Firestore. Audio and transcripts stay in the live session. The task document retains the parcel, clause, owner and source.

## Deployment

Deploy the contents of this directory as a Cloud Run service in asia-south1 with a dedicated service identity. Set GOOGLE_CLOUD_PROJECT, GOOGLE_CLOUD_LOCATION and ALLOWED_ORIGINS. Set DISCOVERY_SERVING_CONFIG to the full Discovery Engine serving-config resource after the public approval and amendment are indexed. The gateway reports when search has no verified result and uses the reviewed public case record for its bounded answer.

The service identity needs Vertex AI access, Firestore write access and Discovery Engine search access. The browser endpoint belongs in the Next.js VERDATRACE_VOICE_URL setting. Keep the staging gateway IAM-protected. The public launch needs a browser-accessible deployment with session admission and a cost limit.

For the private staging preview, use gcloud run services proxy on a loopback port. Set VERDATRACE_VOICE_URL to the resulting local HTTP URL when starting Next.js. The frontend's origin must be in ALLOWED_ORIGINS.

## Smoke check

1. Start a review and compare the 9.40 ha and 9.54 ha parcels.
2. Change to the 9.54 ha parcel. Check that the cited condition is condition 2 and that the evidence status refers to the missing verified boundary in the public case.
3. Ask for a GIS request. Confirm after the read-back.
4. Confirm the request again after reconnecting within the same browser tab. The same review and parcel should leave one Firestore record.

## Product capabilities

- Case Intelligence checks the public approval and saves confirmed GIS evidence requests.
- Spatial Evidence reads the comparison open in the map, changes the view, and sends an explicit recompute request through the spatial endpoint.
- Workflow Orchestrator reads a recorded or live run, opens a step, and fills the editable instruction. The workspace handles sign-in, starting a run and approval.

## Public domain deployment

Deploy this gateway revision before publishing the Next.js branch. For a browser-accessible gateway, use the same random 32+ character VERDATRACE_VOICE_TICKET_SECRET on both services, supplied by their server-side secret settings. Set VERDATRACE_VOICE_URL to the gateway HTTPS URL on the web server. Set ALLOWED_ORIGINS on Cloud Run to the exact HTTPS website origins that will use Voice Review, then allow browser access to the gateway. The site issues short-lived, product-bound tickets and rate limits issuance. The gateway redeems each ticket once against Firestore. Configure a Firestore TTL policy on expiresAt for the voiceSessionTickets collection group so expired ticket markers are removed automatically. A gateway with no ticket secret admits only configured loopback origins for IAM-protected staging.

Spatial recomputation uses the website's existing /api/spatial/analyze route and its spatial quota. Configure its Earth Engine project, service identity credentials and tile signing secret as described in the repository .env.example. The requested project needs Earth Engine registration and working access. The recorded comparison remains available in the workbench while that configuration is pending.
