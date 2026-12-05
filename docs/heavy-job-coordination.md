# Heavy job coordination: operational contract

## Deployment status

Code and controlled loopback tests only. No service activation, production environment changes, commit, push or deploy performed. **Do not publish without first provisioning and testing this service.** Missing URL/token or failed connectivity blocks production work; there is no optional/local fallback.

## One authority, no shared-container-filesystem assumption

On the actual VPS host run Python stdlib service:

```
python3 /opt/data/scripts/heavy_job_coordinator_server.py --host PRIVATE_GATEWAY_IP --port 8650 --database /opt/data/heavy-jobs/claims.sqlite
```

Create durable directory first (restricted service-user permissions). Set `HEAVY_JOB_COORDINATOR_TOKEN` through secret management, not command-line arguments. Bind ONLY the existing private host/container gateway interface and firewall to approved dashboard/browser clients; do not bind publicly. Default 127.0.0.1 is safe for testing but containers cannot reach host loopback. Actual gateway reachability must be exercised from each participating container. All clients must target this same service/database; independent copies would not be global coordination.

Dashboard compose requires `HEAVY_JOB_COORDINATOR_URL` (base URL) and `HEAVY_JOB_COORDINATOR_TOKEN`. Host browser services/scripts need identical names. `SERVER_MONITOR_HOST_URL` is the exact `/metrics` URL; `SERVER_MONITOR_HOST_TOKEN` is the bearer token. Monitoring may be unconfigured without affecting coordination. This does not migrate any browser workflow to HTTP: only claim admission/release and metrics use the bridge.

## Protocol and Python callers

POST `/v1/acquire`: `{job_id,claim_id}` → 200 `{acquired:true}` or 409 `{acquired:false}` (persisted waiting ticket). Retry using the SAME claim ID.
POST `/v1/release`: same body → 200 `{released:true}`; idempotent, removes only this matching claim/ticket.
Both require `Authorization: Bearer <token>`. IDs are nonempty strings max 256 chars. Server caps request size at 4096 bytes. Distinct jobs receive FIFO tickets at first acquire; same active semantic job may reenter ahead of tickets to avoid nested-work deadlock. FIFO is admission order at the coordinator, not user-created_at order across independent services. Dashboard local FIFO and DB creation order remain in use.

Python:
```
from browser_job_coordinator import heavy_job
with heavy_job(job_id):
    # existing browser lifecycle/work here
    ...
```
Each scope has a fresh claim ID. Nested same job can join while dashboard holds its own claim. Dashboard Canva propagates `HEAVY_JOB_ID=canva:<generation_jobs.id>` to browser command prompts; browser caller MUST use it rather than defaulting to a different semantic job. Independent browser requests must generate unique IDs, not a generic constant shared by unrelated jobs. Async aiohttp handlers MUST use `asyncio.to_thread` for blocking context enter/exit (and arrange exception/cancellation-safe exit); do not block their event loop on acquire. Browser agent owns that integration.

## Lifetime and safety

Dashboard claims synchronous work through awaited completion. Canva claim `dashboard:<job-id>` is durable; dispatch acknowledgement is NOT completion. Worker retains FIFO until complete/fail callback, including exporting/uploading. Auto-video complete callback waits through the export helper/FFmpeg; manual video exports acquire their own reentrant claim too. Export timeout/unknown remote completion retains claim and marks `coordination_uncertain`; fail/progress/repeated complete cannot unlock or redispatch that unknown active export. Same-job Python browser claims release separately, so browser success cannot drop the dashboard claim.

No CPU/RAM threshold admission, CPU quota, browser tab limits or worker caps were added. Metrics are observational only.

## Crash/orphan recovery (authenticated, explicit)

Claims and waiting tickets deliberately DO NOT expire by age. A dead dashboard PID does NOT prove an asynchronously dispatched Hermes/browser job has stopped; reclaiming automatically would violate serialization. Recovery is operator-controlled:
1. Read authenticated `/v1/status`; record job/claim/ticket IDs.
2. Identify originating workflow, Hermes run and browser/FFmpeg processes. Cancel/terminate as necessary and independently verify they stopped. For waiting tickets confirm caller was canceled and will not retry.
3. For Canva unknown runs, update the dashboard generation job to failed only after stopped proof. Record reason and completion time. Do not blindly reset all queued jobs or all claims.
4. POST `/v1/release` with each exact verified-orphan `{job_id,claim_id}` using protected bearer secret. Read `/v1/status` back to verify removal. Retry pending worker via normal enqueue/trigger, not an unverified second authority.
5. Inspect artifact/package status separately; release means "holder finished/unknown outcome", NOT success.

A service restart preserves claims and tickets. Restore the SAME database if moving service. A fresh empty database while jobs are live breaks safety. Failure to reach service fails closed and needs connectivity restoration or verified recovery, not local fallback.

## Monitoring

Authenticated `/metrics`: actual `/proc` counters only, first CPU/swap-rate sample null until delta available; no cmdlines/environment secrets. Container marker detection reports `scope:local-proc`, not false VPS process visibility. Deploy on actual host for host scope. Jobs are real claim/ticket events, not inferred process history; no fabricated percent/heartbeat. `/v1/status` fields:
- active: `{job_id,claim_id,started_at}`
- waiting: `{job_id,claim_id,queued_at,ticket}`
- history (latest 100): `{job_id,claim_id,started_at,finished_at,outcome:'unknown'}`

Monitor `/metrics.jobs` maps active → running, waiting → queued, releases → released. Raw history is per claim, not a semantic success ledger. Store's history persists unbounded; monitor responses cap history 100. Plan separate archival if needed, not admission quotas.

## Verification commands

```
python3 /opt/data/scripts/test_browser_job_coordinator.py
python3 /opt/data/scripts/test_heavy_job_server.py
node --test tests/heavy-job-coordinator.test.mjs tests/production-coordination.test.mjs
node_modules/.bin/tsc --noEmit
```

Controlled service test uses temporary SQLite, ephemeral loopback port and test bearer token; leaves no daemon or production claim. It verifies bearer rejection, same-job Python/browser participation, competing-job blocking, last-holder release, and honest metrics scope. Dashboard tests cover delayed dispatch callback lifetime and subsequent FIFO work blocked until completion. Real production activation remains pending.
