# CLAUDE.md

## Project Overview

Scheduling Review Portal — a React web app for medical professionals to review and comment on scheduling instructions and clinical review information for medical procedures. Procedure data is synced to Firebase Firestore; reviewers can mark procedures complete and add comments.

## Tech Stack

- **Framework:** React 19 (JSX, no TypeScript)
- **Build:** Vite 8
- **Backend:** Firebase Firestore
- **Deployment:** GitHub Pages via the GitHub Actions workflow `.github/workflows/deploy.yml`

## Commands

```bash
npm run dev        # Start dev server
npm run build      # Production build to dist/
npm run lint       # ESLint (js/jsx)
npm test           # Node test runner (search, publish, build guard) + Vitest (src/**/*.spec.*: editing, publish)
PUBLISH_DATA_DIR=<data dir> npm run check:roundtrip  # parse→rebuild text check over a full procedures.json snapshot
npm run test:emulator  # Security rules + Firestore store on the local emulator (Java needed)
npm run dev:emulator   # Dev server with editing on the local emulator, seeded with sample data
npm run preview    # Preview production build
# No deploy script: deploys run in GitHub Actions (deploy.yml), see Deployment
```

## Project Structure

```
src/
├── Home.jsx        # Entry view: Find an exam; #review opens Edit / Review (live builds only)
├── lookup/         # Find an exam: search.js (ranking + protocol rule), sampleExams.js (fictional data), UI
├── App.jsx         # Edit / Review tools — filtering, modality selection, upload, CSV export
├── App.css         # Dark theme with glassmorphism styling
├── index.css       # Global CSS variables and layout
├── main.jsx        # React entry point
├── firebase.js     # Firebase config and initialization
├── data.json       # Static procedure data
└── Batch_MRI.json  # MRI batch procedure data
```

## Code Conventions

- Pure JavaScript with JSX — no TypeScript
- Functional components with hooks (`useState`, `useEffect`, `useMemo`, `useCallback`)
- camelCase for variables/functions, PascalCase for components
- Arrow functions preferred
- Global CSS with CSS custom properties (no CSS modules)
- ESLint flat config with React Hooks and React Refresh plugins

## Data modes

- Default build is **sample**: fictional data only, Firebase not bundled (guarded by `src/sampleBuild.test.js`).
- `VITE_DATA_MODE=live` (what `deploy.yml` builds): Find an exam reads the real cards from Firestore `procedures` + `oosProcedures`, read-only, via `src/lookup/liveExams.js` (reuses `botExport.js`), and adds the Edit / Review tools, which read/write production Firestore. Supervisor sign-in/drafts (`src/editing`) are not shown in live builds yet.
- `src/botExport.js` ("Export for bot") feeds the Power Automate flow "Load THR Scheduling Knowledge (upload JSON)". Don't change its output shape without checking that flow.
- Keep the `import.meta.env.VITE_DATA_MODE === 'live'` check inline in `Home.jsx`; moving it into a shared variable stops Vite from dropping Firebase.

## Edit / Review tools (`App.jsx`, `#review`)

- Card saves, the YES / NO / OOS sibling sync, New Procedure and Regenerate All Cards wait until the `entityLinks` listener has delivered a server snapshot (the builder takes its entity list and links from it). Listener errors for `entityLinks` / `publishState` show a banner.
- Cards with an open editor or unsaved comment stay on screen through filters and Review done; leaving the tab asks first, and closing the page warns (`beforeunload`).
- `cardParser.js` parses stored HTML in an inert document; check `npm run check:roundtrip` and the bot export output stay identical when touching it.

## Change review page (`src/changeReview/`, `#change-review`, live builds only)

- One-item-at-a-time review of suggested card fixes: Approve / Change (exact card text) / Comment (instructions to evaluate, not card text) / Skip, per-group "approve all remaining". `#change-review` = scheduling groups (`page` 'SCH' or none), `#change-review/cr` = clinical review groups (`page: 'CR'`).
- Items live in Firestore `reviewItems/{groupId}` (seeded with `scripts/seedReviewItems.mjs`, dry run unless `--write`); the repo is public, so never bundle them. Answers go to `reviewDecisions/{itemId}`.
- `reviewLogic.js` is pure (node test); `ChangeReviewView.jsx` is the testable view; `ChangeReview.jsx` wires Firestore. Keep the `VITE_DATA_MODE` check inline in `Home.jsx`.

## Supervisor editing (`src/editing/`)

- Draft → preview → publish with a required change note; versions are append-only; conflict flags can be fixed or marked as intended. No second approver.
- Logic is pure JS on a pluggable store: `editingService.js` (+ `validation.js`, `conflicts.js`, `examFields.js`). `memoryStore.js` backs the preview and Vitest; `firestoreStore.js` backs the emulator.
- Default build: `previewBackend.js` (browser localStorage, fictional people in `previewPeople.js`, pick-a-person sign-in).
- `VITE_EDITING_BACKEND=emulator`: `emulatorBackend.js`, email-link sign-in, project `demo-scheduling-review` (offline-only). Keep that env check inline in `EditingContext.jsx` so Firebase stays out of preview builds.
- `firestore.rules` covers only the editing collections (`exams`, `examVersions`, `examDrafts`, `supervisors`). Never deploy it to the production project as-is.

## Publishing changed cards (`src/publish/`)

- `retireCovid.js`: removes the retired COVID STATUS callout from stored _SCH HTML (string surgery); `scripts/retireCovidCallout.mjs` applies it (dry run unless `--write`).
- `canonical.js`: `canonicalHtml()` = SharePoint-canonical card HTML; `cardHash()` = SHA-256 of it (Web Crypto, browser + Node). Portal and SharePoint copies of the same card hash the same; never compare raw HTML.
- `publishState/{procedure doc id}`: `publishedHash`, `approvedHash`, `approvedBy`, `approvedAt`. Approval is tied to a hash, so an edit voids it. "Export changes" (`changes.js`) sends only approved AND changed cards, stored HTML (no rebuild) + `ContentHash`. "Export all (full)" is for emergencies.
- Bot list upload safety (`botListMerge.js`): the load flow overwrites every column a row names, and the list holds names and wording the cards don't. `node scripts/botSafePayload.mjs <fresh list export> --rows <Bot_Rows file> --out <dir>` keeps only changes that add (new names, card text that keeps every list line), holds disagreements in `held.csv`, writes the undo file and puts new rows in a separate file. It only writes files. The site's "Export for bot" panel (`src/exportWizard/`) does the same merge in the browser: step 1 asks for a fresh CSV export of the list (`listFile.js`), then it downloads the add-only `Bot_Rows_<date>.json` ({k,t,b}, the flow's shape), `_UNDO.json`, `_to_check.csv` (held) and `_new_exams.json`. It never offers the old whole-row file.
- Published state is never set by a button: `scripts/verifyPublished.mjs` sets `publishedHash` from a fresh list export; `scripts/seedPublishedHashes.mjs` seeds it from a backup; `scripts/verifyBotPublished.mjs` does the same for `botPublishState` (bot RowKeys). All three are dry runs unless `--write` (and `--production` without the emulator).

## Firebase / Firestore

- Project: `scheduling-review`
- Collections:
  - `reviews` — procedure review data (`comment`, `isFinished`)
  - `procedures` — uploaded procedure data
  - `publishState` / `botPublishState` — publish and approval hashes (see above)
- Uses `onSnapshot()` for real-time updates, `writeBatch()` for bulk uploads (chunked at 400 ops)
- Procedure names sanitized to remove `/` characters (prevents Firestore subcollection issues)

## Deployment

- GitHub Pages at path `/scheduling-review-portal/`
- Vite `base` config set accordingly in `vite.config.js`
- Deploys happen only through the GitHub Actions workflow `.github/workflows/deploy.yml`: on every push to `main` (or a manual "Run workflow") it runs `npm ci`, builds with `VITE_DATA_MODE=live`, and publishes `dist/` to the `gh-pages` branch (peaceiris/actions-gh-pages).
- There is no `npm run deploy`: a local `npm run build` is the sample build, and pushing it to `gh-pages` would replace the live site with fictional data.
