**MathFoundry** is a full-stack web application that enables teachers, tutors, and educators to visually design custom math problem templates, generate printable multi-problem worksheets with synchronized answer keys, and share resources through a public community catalog.

## Key Features

### 1. Freeform Problem Builder (`ProblemEditorView`)

- **Visual Canvas:** Drag-and-drop visual canvas with real-time spatial collision detection (`x`, `y`, `width`, and `height` boundary checks).
- **Configurable Operands:** Supports **Fixed** values, constrained **Random** ranges (`min`, `max`, `multiple`, `multipleOf` divisibility), and **Algebraic Formulas** (e.g., `BASE * 3`, `(A + B) * 2`) with automatic topological dependency resolution and backtracking.
- **Composite Fraction Elements:** Supports numerator/denominator constraints, inequality enforcement (`less`, `greater`, `any`), and blank answer slots.
- **Live Operand Renaming:** Automatically updates solution expressions and active worksheets whenever operands are renamed.

### 2. Multi-Source Worksheet Generator (`WorksheetGeneratorView`)

- **Flexible Generation:** Generate **6 to 30** problem instances from a single design or mix multiple saved problem templates into one cohesive worksheet.
- **Interactive Fine-Tuning:** Manually edit or reroll single operands directly on the live preview, triggering instant recalculation of dependent formulas and answers.
- **Print-Ready Output:** Includes a toggleable Answer Key and clean, print-ready layout formatting optimized for PDF export or physical printing.

### 3. Dual-Mode Library & Account Persistence

- **Guest Mode:** Save and manage problem designs and worksheets locally in the browser (`localStorage`) with duplicate-title overwrite protection.
- **Authenticated Mode:** Register and sign in securely using `scrypt` password hashing and `HttpOnly` session cookies (`mf_session`) backed by SQLite (`node:sqlite`). Users can import existing browser work into their cloud library and manage resources within per-account storage quotas.

### 4. Public Catalog & Snapshot Isolation (`CatalogView`)

- **Resource Publishing:** Publish worksheets and problem designs with rich category and grade-level metadata.
- **Snapshot Isolation:** Published listings store a frozen snapshot (`payload`) completely separate from private library edits (`library_payload`), ensuring public community resources remain intact even if private drafts are later modified or deleted.
- **Discovery & Cloning:** Search, filter, preview, and clone independent copies (with newly assigned UUIDs) directly into a user's personal workspace.

## Getting Started

### Prerequisites

- **Node.js:** `v20.0.0` or higher (required for native `node:test` and `node:sqlite` support)
- **npm:** Included with Node.js

### Installation & Local Development

1. **Clone the repository and navigate to the project root:**

   ```bash
   git clone https://github.com/binhtran0103/MathFoundry-Project.git
   cd MathFoundry-Project
   ```

2. **Install project dependencies:**

   ```bash
   npm install
   ```

3. **Start the local development server:**

   ```bash
   npm run dev
   ```

4. **Access the application:**
   Open your browser and navigate to the local URL shown in your terminal (typically `http://localhost:5173`).

---

## Running the Test Suite

MathFoundry includes automated Unit, Component, and End-to-End System tests built on Node's native test runner (`node:test`).

- **Run all tests (Unit, Component, and System E2E):**

  ```bash
  node --test
  ```

  _(or via npm script: `npm test`)_

- **Run Unit & Component Test suites (`tests/*.test.js`):**

  ```bash
  node --test tests/*.test.js
  ```

- **Run End-to-End System Tests (`tests/system.test.js`):**
  > **Note:** Requires Playwright Chromium binaries (`Playwright: 1.65.2` | `Chromium: 159.0.8154.6`). If not already installed, run `npx playwright install chromium` first.
  ```bash
  node --test tests/system.test.js
  ```

---
