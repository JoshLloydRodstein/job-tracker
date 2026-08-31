# Job tracker

A self-hosted job application tracker: a web UI, a REST API, and an MCP
server that lets Claude read and update your applications directly in
conversation — all three talking to the same data through one interface.

Runs as a single container. Deployable locally via Docker Compose, or to
Kubernetes via Kustomize.

## Architecture

```
                Browser              Claude (remote MCP connector)
                   |                          |
                   v                          v
        +---------------------------------------------+
        |         Kubernetes cluster / container       |
        |  +----------------------------------------+  |
        |  |            job-tracker pod              |  |
        |  |   REST API (/api/jobs)  +  MCP (/mcp)   |  |
        |  +----------------------------------------+  |
        |                    |                          |
        |                    v                          |
        |  +----------------------------------------+  |
        |  |   Data layer (JobStore interface)       |  |
        |  |   File (today) or MongoDB (future)      |  |
        |  +----------------------------------------+  |
        +---------------------------------------------+
```

One Node process serves the web UI, the REST API, and the MCP endpoint —
they're all just routes on the same Express app, backed by the same
`JobStore`. Nothing gets out of sync because there's nothing to sync; it's
one process, one data source.

## Why this design

- **JobStore interface** (`src/store/`) — application code (REST routes, MCP
  tools) never touches a file or a database driver directly, only this
  interface. Swapping the backend later is a new file, not a rewrite. See
  "Data layer roadmap" below.
- **Remote MCP over Streamable HTTP**, not a locally-spawned stdio process —
  this is what makes the MCP server something you can actually run in
  Kubernetes. Claude connects to it the same way it connects to any other
  remote connector: via URL, through Settings → Connectors → Add custom
  connector.
- **Single container** — the web UI, REST API, and MCP endpoint don't need
  to be separate deployments; they're the same process serving different
  routes.

## Quickstart (Docker Compose)

```
docker compose up --build
```

Then:
- Web UI: http://localhost:4173
- REST API: http://localhost:4173/api/jobs
- MCP endpoint: http://localhost:4173/mcp

Your 22 seed jobs load automatically on first run. Data persists in a named
Docker volume (`job-tracker-data`) across restarts.

**Auth is off by default locally** (a warning is logged on startup). Set
`API_TOKEN` in `docker-compose.yml` — or better, in a local `.env` file —
before running this anywhere reachable beyond your own machine. See
"Security" below.

## Quickstart (local, no Docker)

```
npm install
npm start
```

## Connecting Claude

In Claude Desktop (or claude.ai, or Cowork — remote MCP works across all of
them): **Settings → Connectors → Add custom connector**, and point it at
your server's `/mcp` URL (e.g. `http://localhost:4173/mcp` for a local run,
or your cluster's exposed URL). If `API_TOKEN` is set, you'll need to supply
it as a bearer token in the connector's auth configuration.

Once connected, ask things like *"list my job applications"* or *"add a
prospective job at Acme Corp for Senior Engineer"* — Claude calls the tools
directly against your live data.

## Kubernetes deployment (Kustomize)

Two overlays are provided, both built and schema-validated against the real
Kubernetes API before being committed here:

```
k8s/
  base/                 # Deployment, Service, ConfigMap, PVC, Secret placeholder
  overlays/
    local/               # kind/minikube: NodePort on 30173
    cloud/                # Real cluster: bigger resource limits, storageClassName patch
```

**Before deploying anywhere but a local cluster**, replace the placeholder
secret. Don't just edit the literal in `base/kustomization.yaml` and commit
it — generate it locally instead:

```
kubectl create secret generic job-tracker-secret \
  --from-literal=api-token="$(openssl rand -hex 32)" \
  --dry-run=client -o yaml > k8s/overlays/cloud/secret.yaml
```

Then add `secret.yaml` to that overlay's `resources` list (Kustomize will
merge it over the base placeholder).

**Deploy locally:**
```
kind load docker-image job-tracker:local   # or `minikube image load`
kubectl apply -k k8s/overlays/local
kubectl port-forward svc/job-tracker 4173:80
```

**Deploy to a real cluster:**
1. Push the image to your registry and update `image:` in
   `k8s/base/deployment.yaml` (or patch it in the cloud overlay).
2. Check `kubectl get sc` on your target cluster and update
   `storageClassName` in `k8s/overlays/cloud/kustomization.yaml` if
   `standard` isn't right for your provider.
3. Generate the real Secret as shown above.
4. `kubectl apply -k k8s/overlays/cloud`

**Known limitation:** the Deployment is pinned to `replicas: 1`. The
file-backed store has no cross-pod locking, and the PVC is `ReadWriteOnce` —
this is a deliberate constraint of the current data layer, not a bug. It
goes away once MongoDB lands (see below).

## Data layer roadmap

This ships with file-based storage (a JSON array, PVC-backed in k8s) behind
a `JobStore` interface (`src/store/JobStore.js`). That interface is the
whole point: a future `MongoJobStore` implementing the same five methods
(`list`, `get`, `add`, `update`, `delete`) is a drop-in swap —
`src/store/index.js`'s `createJobStore()` factory is the only place that
needs to change, via `JOB_STORE_TYPE=mongo`.

Not yet built, deliberately — the file store is genuinely sufficient at this
data volume (dozens of records, one user). When/if it's worth building:
- **MongoDB Atlas** (managed) is the lower-effort path — no self-hosting,
  and each job document maps 1:1 onto the existing JSON shape.
- **Self-hosted MongoDB** (a `StatefulSet` + PVC in-cluster) is the
  higher-effort, more "I run my own stateful workload in k8s" path, if
  that's specifically what you want to practice.

Either way, unlocks `replicas > 1` for the Deployment, since the constraint
above goes away.

## API reference

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/healthz` | No | Liveness/readiness check; touches the store, not just "process alive" |
| GET | `/api/jobs` | Yes | List jobs (`?status=` to filter) |
| GET | `/api/jobs/:id` | Yes | Get one job |
| POST | `/api/jobs` | Yes | Create a job |
| PUT | `/api/jobs/:id` | Yes | Update a job |
| DELETE | `/api/jobs/:id` | Yes | Delete a job |
| POST | `/mcp` | Yes | MCP JSON-RPC endpoint (Streamable HTTP) |

## MCP tools

- `list_jobs` — optionally filter by status
- `get_job` — full details by id
- `add_job` — only `company` and `role` required
- `update_job` — change any field(s) by id
- `delete_job` — permanent removal

Valid statuses: `prospective`, `applied`, `screening`, `interview`, `offer`,
`rejected`, `withdrawn`.

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `4173` | Port the server listens on |
| `HOST` | `0.0.0.0` | Bind address (container-friendly default) |
| `JOB_STORE_TYPE` | `file` | Storage backend (`mongo` planned, not yet implemented) |
| `JOB_TRACKER_DATA_PATH` | `./data/jobs.json` | File store location |
| `API_TOKEN` | *(unset)* | Bearer token required on REST/MCP routes. Unset = no auth, with a startup warning |

## Security

This app has exactly one real trust boundary: `API_TOKEN`. There is no
per-user auth, no roles, no multi-tenancy — it's a personal, single-user
tool, and the token exists to stop "anyone who can reach the network port"
from reading or editing your job search, not to support multiple distinct
users safely.

Known simplification worth knowing about: the web UI's own token (when set)
is injected into the served HTML so the browser's own `fetch` calls can
authenticate. That means the token is visible in page source to anyone who
can load the page at all — fine for "reachable only inside my own cluster or
home network," not sufficient for genuinely public-internet exposure. Real
public exposure would need actual user authentication (OAuth, etc.), which
is out of scope here.

## What's intentionally left out of v1

- **Ingress / TLS** — access via port-forward or a manually-created
  Ingress/Gateway for your specific cluster and DNS. Real external exposure
  (cert-manager, DNS, etc.) is a bigger, separate decision.
- **CI/CD beyond build + tag-based publish** — `.github/workflows/ci.yaml`
  runs tests, validates the Kustomize output against the real k8s schema,
  and builds the Docker image on every push; it only pushes to GHCR on
  version tags. Real deployment automation (ArgoCD, Flux) is a reasonable
  next step, not core to this repo.
- **Multi-user auth** — see "Security" above.

## Project structure

```
job-tracker/
  src/
    server.js            Single entrypoint: REST + MCP + static UI
    auth.js              Bearer-token middleware
    store/
      JobStore.js         Interface + shared validation (no dependencies)
      fileStore.js        Current implementation
      index.js            Factory (createJobStore) -- swap backends here
    mcp/
      tools.js             MCP tool registrations
    public/
      index.html            Web UI
  test/
    fileStore.test.js      Unit tests (node --test)
  seed-data.json          Initial 22 jobs, used to seed a fresh data file
  Dockerfile              Multi-stage, non-root, HEALTHCHECK
  docker-compose.yml      Local dev
  k8s/
    base/                  Deployment, Service, ConfigMap, PVC, Secret placeholder
    overlays/local/         kind/minikube
    overlays/cloud/          Real cluster
  .github/workflows/ci.yaml
```

## Testing

```
npm test
```

Runs against Node's built-in test runner (`node --test`) — no extra test
framework dependency. Covers the `FileJobStore` implementation: seeding,
validation, full CRUD, status filtering, and persistence across separate
store instances pointed at the same file.
