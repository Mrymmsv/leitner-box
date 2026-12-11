# AGENTS.md — Leitner Box Web App

## Project
Client-side Leitner Box flashcard web app built with React, TypeScript, and Vite. All state persists in `LocalStorage` with no backend. See `PRD.md` for full functional requirements.

## Tech Stack & Commands
- Package manager: `npm` (always use `npm`, never `pnpm` or `yarn`).
- Dev server: `npm run dev`
- Type check: `npx tsc -p tsconfig.app.json --noEmit`
- Lint: `npm run lint`
- Unit tests: `npx vitest run`
- Production build: `npm run build`

## Architecture & Separation of Concerns
- Keep pure domain logic completely independent from React components and UI:
  - `src/types/` — all TypeScript interfaces and types (human-authored; critique only unless explicitly asked to edit).
  - `src/domain/` — pure functions for Leitner scheduling, Cloze parsing/syncing, study session transitions, and JSON validation.
  - `src/storage/` — resilient `LocalStorage` read/write and data sanitization.
  - `src/pages/` & `src/components/` — React UI components only.
- Keep state local to components or the nearest common parent; do not introduce Redux/Zustand.

## Coding Rules
- Strict TypeScript: NEVER use `as any`, `any`, or `@ts-ignore` / `@ts-expect-error`.
- Do not add new npm dependencies without explicit user approval.
- Never overwrite master card/deck arrays with filtered or searched results; derive filtered lists dynamically.
- Timed mode must use timestamp-based deadline calculation (accurate across tab switches), proper `useEffect` cleanup, and a guard against duplicate submissions.
- Styling: use plain CSS with CSS variables (limited color palette, consistent spacing/type scale), responsive layouts (mobile + desktop), and `@media (prefers-reduced-motion: reduce)`. Never block answer reveal on animation completion.
- Never modify tests or acceptance specs just to make a failing check pass.

## Workflow & Safety
- Plan first before editing files on non-trivial tasks. Keep diffs small and scoped to one task.
- Ask before deleting files or changing project configuration.
- Never run `git push --force` or commit secrets/local `.env*` files.
- Never disable ESLint or TypeScript checks to silence warnings/errors.

## Definition of Done (for every task)
A task is complete only when:
1. All acceptance criteria from the prompt and `PRD.md` are met.
2. `npx tsc -p tsconfig.app.json --noEmit` passes with zero errors.
3. `npm run lint` passes with zero errors.
4. `npx vitest run` passes for affected domain logic.
5. `npm run build` succeeds cleanly.

## Learned Rules & Known Pitfalls
<!-- Add a concise rule here whenever the agent repeats a mistake -->