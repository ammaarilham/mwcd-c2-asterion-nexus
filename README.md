# Asterion Nexus — Component-Based Mobile Web Application

**Coursework 2 — CP70055E Mobile Web Component Development**

Asterion Nexus is a component-based mobile web application for global engineering governance, specialist scheduling, offline-first field inspection capture, and privacy-safe regional telemetry.

---

## 1. Architecture & Project Structure

```text
asterion-nexus/
├── README.md
├── backend/                          # Node.js + Express + SQLite (OOP Component Tier)
│   ├── server.js
│   ├── database/
│   │   ├── db.js                     # SQLite (sql.js) schema & persistence
│   │   └── seed.js                   # Rich demo seed data (BR1–BR10)
│   ├── domain/
│   │   ├── enums.js                  # IPStatus, VersionStatus, OrgType
│   │   ├── valueObjects.js           # Immutable ProjectContext, TimeSlot
│   │   └── coreTypes.js              # All 13 <<CoreType>> domain classes
│   ├── components/                   # 5 Stateless <<BusinessComponent>> Classes + Adapter
│   │   ├── EnterpriseIntegrationAdapter.js  # IEnterpriseFeeds
│   │   ├── IdentityAccessMgr.js      # IIdentityAccess (BR1, BR2)
│   │   ├── KnowledgeGovernanceMgr.js # IKnowledgeGovernance (BR3–BR6)
│   │   ├── SpecialistSchedulerMgr.js # ISpecialistScheduler (BR7, BR8)
│   │   ├── FieldSyncMgr.js           # IFieldSync (BR9, UC09–UC11)
│   │   └── TelemetryPrivacyMgr.js    # ITelemetryPrivacy (BR10, UC12)
│   └── routes/                       # REST API mapped 1:1 to Provided Interfaces
│       ├── identityRoutes.js
│       ├── knowledgeRoutes.js
│       ├── schedulerRoutes.js
│       ├── fieldSyncRoutes.js
│       └── telemetryRoutes.js
└── frontend/                         # Vite + React + Tailwind CSS (Mobile Web & Offline Client)
    └── src/
        ├── App.jsx                   # Mobile shell, Role/ProjectContext switcher, Offline toggle
        ├── store/OfflineIndexedDBStore.js
        ├── services/apiClient.js
        └── components/
            ├── MaterialInputs.jsx    # Material-style outlined floating-label inputs
            ├── KnowledgeHub.jsx      # UC01–UC06
            ├── SpecialistBooking.jsx # UC07–UC08
            ├── FieldInspection.jsx   # UC09–UC11
            └── RegionalKpis.jsx      # UC12 + Enterprise Feed Simulator
```

---

## 2. Setup & Running Locally

### Backend (`http://localhost:5000`)
```bash
cd backend
npm install
npm start
```
On first startup, SQLite initializes `backend/database/asterion_nexus.sqlite` and auto-seeds all organizations, users, projects, procedures, specialists, certifications, and regional telemetry cohorts.

### Frontend (`http://localhost:5173`)
```bash
cd frontend
npm install
npm run dev
```
Vite proxies `/api/*` requests to `http://localhost:5000`.

---

## 3. REST API Endpoints (Mapped to Provided Interfaces)

| Interface | Method & Path | Description |
|---|---|---|
| **System** | `GET /api/health` | Service health check |
| **System** | `GET /api/system/bootstrap` | Users, projects, clearances, certifications |
| **System** | `POST /api/system/reset-demo` | Reset SQLite database to initial seed state |
| **IIdentityAccess** | `GET /api/identity/resolve/:externalId` | Resolve legacy ID (e.g., `LON-101`, `ACQ-EU-09`) to canonical `UserIdentity` (BR1) |
| **IIdentityAccess** | `POST /api/identity/validate-context` | Validate `ProjectContext` with strict precedence (BR1, BR2) |
| **IEnterpriseFeeds** | `POST /api/identity/enterprise/clearance` | Simulate client clearance grant/revocation |
| **IEnterpriseFeeds** | `POST /api/identity/enterprise/certification-suspend` | Simulate specialist certification suspension |
| **IKnowledgeGovernance** | `GET /api/knowledge/procedures?q=` | Discover procedures scoped by `ProjectContext` (UC01) |
| **IKnowledgeGovernance** | `POST /api/knowledge/revisions` | Submit new `DRAFT` `v+1` revision (UC02, BR3) |
| **IKnowledgeGovernance** | `POST /api/knowledge/versions/:versionId/approve` | Reviewer SHA-256 hash sign-off (UC03, BR4) |
| **IKnowledgeGovernance** | `POST /api/knowledge/versions/:versionId/publish` | Publish version with $\ge 2$ independent reviewers (UC04, BR3, BR4) |
| **IKnowledgeGovernance** | `POST /api/knowledge/versions/:parentVersionId/regional-variant` | Create regional variant, blocking single-site appendices (UC05, BR5) |
| **IKnowledgeGovernance** | `POST /api/knowledge/sections/:sectionId/withdraw-ip` | Withdraw partner IP while preserving historical snapshots (UC06, BR6) |
| **ISpecialistScheduler** | `GET /api/scheduler/specialists` | List specialists and certifications |
| **ISpecialistScheduler** | `GET /api/scheduler/bookings` | List bookings for active `ProjectContext` |
| **ISpecialistScheduler** | `POST /api/scheduler/bookings` | Atomic partial-day `TimeSlot` booking + cert expiry check (UC07, BR7) |
| **ISpecialistScheduler** | `POST /api/scheduler/bookings/:bookingId/replace` | Replace specialist & reset `clientApproved = false` (UC08, BR8) |
| **ISpecialistScheduler** | `POST /api/scheduler/bookings/:bookingId/approve` | Client Representative approval / re-approval |
| **IFieldSync** | `GET /api/field-sync/inspections` | List committed `InspectionRecord`s |
| **IFieldSync** | `POST /api/field-sync/sync` | Idempotent offline sync & dual-record reconciliation (UC09, BR9) |
| **IFieldSync** | `POST /api/field-sync/inspections/:id/amendments` | Append `ConsolidatedAmendment` without altering signed findings (BR9) |
| **IFieldSync** | `POST /api/field-sync/supervisor-auth` | Issue HMAC-signed Supervisor authorization token for offline `FieldException` (UC10) |
| **IFieldSync** | `POST /api/field-sync/inspections/:id/exceptions` | Grant time-bounded Supervisor `FieldException` (UC10) |
| **IFieldSync** | `GET /api/field-sync/inspections/:id/audit-report` | Compile Audit Evidence Report with restricted-project redaction (UC11) |
| **ITelemetryPrivacy** | `GET /api/telemetry/kpis?region=&minimumCohort=5` | Privacy-safe regional KPIs with $k \ge 5$ suppression (UC12, BR10) |

---

## 4. Viva Demonstration Walkthrough (`BR1`–`BR10`)

1. **BR1 (Identity Resolution):** In the top bar, select **Ammaar Ilham (`USR-001`)** and observe merged legacy IDs `[LON-101, ACQ-EU-09]`. Query `GET /api/identity/resolve/ACQ-EU-09` to verify canonical resolution.
2. **BR2 (Tenant Isolation):** Switch Active Identity to **Soren Lindqvist (`USR-007`, External Partner)** and switch ProjectContext to **`PRJ-DEFENCE-99`**. Observe immediate `403 BR2_CLIENT_CLEARANCE_DENIED` across all tabs.
3. **BR3 & BR4 (Immutability & Dual-Reviewer Hash Sign-Off):** Switch to `PRJ-THAMES-01` and **Dr. Elena Vance (`USR-002`, Author)**. In **Knowledge**, click **Sign Off** on `VER-100-V2` → blocked (`403 BR4_SELF_APPROVAL_BLOCKED`). Switch to **Marcus Chen (`USR-003`)** and sign off (`1/2`), then **Priya Nair (`USR-004`)** (`2/2`), then **Hannah Abbott (`USR-005`)** to click **Publish**.
4. **BR5 (Regional Variants & Single-Site Appendix):** Click **Regional Variant** on `VER-100-V1`, check *"Include Single-Site Appendix"*, and submit → blocked (`403 BR5_SINGLE_SITE_APPENDIX`). Uncheck to create a valid regional variant.
5. **BR6 (Partner IP Withdrawal):** Click **Withdraw Partner IP** on `SEC-100-V1-3` (`ORG-NORDIC`). Historical `VER-100-V1` inspections remain intact, while new revisions/variants referencing it are blocked.
6. **BR7 & BR8 (Atomic Booking & Replacement Re-Approval):** In **Scheduler**, click *Overlap Test* or *Expiry Test* to trigger `409` rejections. Then click **Replace Specialist** on `BKG-001` → `clientApproved` resets to `false` until **Claire Sterling (`USR-010`)** clicks **Client Approve**.
7. **BR9 (Offline Capture, Idempotent Sync & Dual-Record Reconciliation):** Click **Cache** on `VER-100-V1` in **Knowledge**, toggle **Offline** in the top bar, capture an inspection in **Field Sync** with **Sign**, toggle back **Online**, click **Sync Now**, then click **Retry Duplicate** (`DUPLICATE_IGNORED`). Click **+ Amendment** to append a `ConsolidatedAmendment` while keeping signed findings immutable.
8. **BR10 (Privacy-Safe KPIs):** In **Telemetry**, view **EMEA (`k=7`)** for full KPIs and $\ge 70\%$ reuse attribution, then switch to **APAC (`k=3`)** to observe automatic privacy suppression.

---

## 5. Testing, Deployment & Known Limitations

### Automated Testing
```bash
cd backend
npm test
```
Runs unit and REST API integration tests (`tests/businessRules.test.js`) against an isolated in-memory SQLite instance.

### Environment Variables
See `backend/.env.example` and `frontend/.env.example`:
- `PORT` (default `5000`), `NODE_ENV` (`development` | `production`)
- `CORS_ORIGIN` (comma-separated allowed origins; defaults to `http://localhost:5173`)
- `ASTERION_AUTH_SECRET` (**required** in `production` for HMAC supervisor tokens; ephemeral random secret in dev/test)
- `DB_PATH` (optional path for persistent SQLite file)
- `VITE_API_BASE` (frontend API base URL; defaults to `/api`)

### Security & Architecture Limitations (Demo vs Production)
- **Simulated Authentication:** `globalUserId` is currently read from client-supplied `x-global-user-id` / `ProjectContext` headers (`backend/routes/identityRoutes.js`) to support the interactive role/identity switcher in the coursework UI. While `IdentityAccessMgr.validateContext()` ignores client-supplied `role` and derives roles/clearances from SQLite, **genuine cryptographic authentication (e.g., signed JWT or OIDC/OAuth2 middleware) is required before any production use**. HMAC supervisor tokens verify token integrity from the server issuer, not independent user authentication.
- **Single-Process SQLite (`sql.js`):** The backend uses `sql.js` (in-memory SQLite persisted to disk) for zero-native-build portability. It supports atomic synchronous transactions within a **single Node.js process**, but does **not** support multiple server processes or concurrent multi-node writers against the same `.sqlite` file. Production multi-instance deployments should migrate to PostgreSQL.
