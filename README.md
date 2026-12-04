MathFoundry

MathFoundry is a full-stack web application that enables teachers, tutors, and educators to visually design custom math problem templates, generate printable multi-problem worksheets with synchronized answer keys, and share resources through a public community catalog.

Key Features

Freeform Problem Builder (ProblemEditorView):

Drag-and-drop visual canvas with real-time spatial collision detection (x, y, width, and height boundary checks).

Configurable operands supporting Fixed values, constrained Random ranges (min, max, multiple, multipleOf divisibility), and Algebraic Formulas (e.g., BASE * 3, (A + B) * 2) with automatic topological dependency resolution and backtracking.

Composite Fraction elements supporting numerator/denominator constraints, inequality enforcement (less, greater, any), and blank answer slots.

Live operand renaming that automatically updates solution expressions and active worksheets.

Multi-Source Worksheet Generator (WorksheetGeneratorView):

Generate 6 to 30 problem instances from a single design or mix multiple saved problem templates into one worksheet.

Fine-tune individual problems on the preview by manually editing or rerolling single operands, with instant recalculation of dependent formulas and answers.

Toggleable Answer Key and print-ready layout formatting.

Dual-Mode Library & Account Persistence:

Guest Mode: Save and manage problem designs and worksheets locally in the browser (localStorage) with duplicate-title overwrite protection.

Authenticated Mode: Register/sign in using scrypt password hashing and HttpOnly session cookies (mf_session) backed by SQLite (node:sqlite), import existing browser work into the cloud library, and enforce per-account storage quotas.

Public Catalog & Snapshot Isolation (CatalogView):

Publish worksheets and problem designs with category and grade-level metadata.

Snapshot Isolation: Published listings store a frozen snapshot (payload) separate from private library edits (library_payload), ensuring public resources remain intact even if private drafts are modified or deleted.

Search, filter, preview, and clone independent copies (UUID-assigned) into a user's workspace.

Architecture & Tech Stack

MathFoundry follows an MVC-inspired, domain-driven architecture with isomorphic domain models shared between the browser and the Node.js server:

Frontend: React 19, Vite, custom state orchestration hook (useWorksheetController), and modular CSS.

Domain Engine (src/models/): Immutable classes (ProblemTemplate, Worksheet, ProblemElement, Operand, Operator, Fraction, StyleItem, OperandConstraint, SolutionSolver) using a safe recursive-descent expression parser (no eval()).

Backend & Persistence (server/): Custom REST API middleware (/api/*) integrated with Vite and persistent storage powered by Node's native SQLite module (node:sqlite in WAL mode via WorkspaceStore).

Testing (tests/): Node's native test runner (node:test + node:assert/strict) for Unit and Component tests, and Playwright (Chromium) for full-stack End-to-End (E2E) System tests.

Getting Started

Prerequisites

Node.js v20.0.0 or higher (required for node:test and node:sqlite)

npm (included with Node.js)

Installation & Local Development

Clone the repository and navigate to the project root:

git clone https://github.com/binhtran0103/MathFoundry-Project.git
cd MathFoundry-Project


Install project dependencies:

npm install


Start the local development server:

npm run dev


Open the local URL shown in your terminal (typically http://localhost:5173).

Running the Test Suite

MathFoundry includes automated Unit, Component, and End-to-End System tests using Node's built-in test runner (node:test).

Run all tests (Unit, Component, and System E2E):

node --test


(or via npm: npm test)

Run Component Test suites (tests/*.test.js):

node --test tests/*.test.js


Run End-to-End System Tests (tests/system.test.js):
(Requires Playwright Chromium binaries; install via npx playwright install chromium if needed)
Playwright: 1.65.2 | Chromium: 159.0.8154.6

node --test tests/system.test.js