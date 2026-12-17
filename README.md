# Leitner Box

A fully client-side web application for spaced-repetition flashcard studying using the Leitner Box method, built with **React**, **TypeScript**, and **Vite**. The app requires no backend or user account and persists all data automatically in browser `LocalStorage` with a responsive Persian (RTL) interface.

## Core Features

- **Deck Management:** Create, view, rename, and delete decks with an inline confirmation dialog before deletion. Empty or duplicate deck names are rejected, and deleting a deck cascades to its flashcards and any active session associated with it.
- **Flashcard Management:** Create, edit, and delete basic and cloze flashcards with form validation (empty questions or answers are rejected) while displaying total and due card counts per deck.
- **Cloze Cards:** Use the `[[text]]` syntax to generate an independent flashcard for each blank. Invalid templates (no blanks, empty blanks, unclosed brackets, or nested brackets) are rejected. When editing a cloze group template, unchanged blanks preserve their box and review schedule, newly added blanks start in Box 1, and removed blanks are deleted.
- **Leitner Box Logic:** Five boxes with review intervals of **1, 2, 4, 8, and 16 days** (plus a **minute-based test mode** in Settings for quick verification). New cards start in Box 1 and are immediately due. A correct answer advances the card by one box (cards in Box 5 stay in Box 5), while an incorrect answer resets the card to Box 1.
- **Normal Study Session:** Due cards in a deck are queued in ascending order of `nextReviewAt` (oldest due card first). Each card follows the flow **Question -> Reveal Answer -> "بلد بودم" / "بلد نبودم"** with live card progress and live correct/incorrect counters. Only one unfinished session is allowed at a time, ending early leaves unanswered cards untouched, and reloading mid-session resumes from the exact current card.
- **Timed Mode:** 15 seconds per card with a visual warning during the final 5 seconds and automatic incorrect submission on timeout. Timing uses an absolute timestamp so it stays accurate across browser tab switches, while reloading the page restarts the current card's 15-second timer from the beginning. A synchronous submission guard prevents duplicate submissions from rapid clicks or click/timeout races.
- **Session Summary:** Displays correct and incorrect counts, accuracy percentage, session duration, exact count of cards whose box changed, and the number of timed-out cards (in timed mode).
- **All Cards (Search & Filter):** Real-time search across questions and answers (case-insensitive for English) combined with filters for deck, box (1-5), card type (basic / cloze), and review status (all / due / not due). Filtered views are strictly derived from master state without mutating stored data.
- **Resilient LocalStorage Persistence:** Auto-saves data across separate namespaced keys and recovers gracefully from corrupt JSON or malformed records with non-blocking warning banners.
- **JSON Backup & Atomic Restore:** Export decks and cards by downloading a `.json` file or copying the JSON text. Importing is strictly atomic (all-or-nothing) with full structural and semantic validation; invalid files are rejected without modifying existing data.
- **Responsive UI:** Limited color palette via CSS custom properties, consistent spacing and typography scales, mobile and desktop support, clear empty/error states, and `prefers-reduced-motion` support.

## Bonus Features

- **Undo / Redo (Normal Sessions):** Revert (`Ctrl+Z`) and reapply (`Ctrl+Y` or `Ctrl+Shift+Z`) the last answer along with card state and session stats in normal study mode. Submitting a new answer after Undo clears the Redo stack. Disabled in timed mode and cleared when the session ends or the page reloads.
- **Written Quiz:** An independent practice mode covering all cards in a deck. Displays each question, evaluates typed input (ignoring leading/trailing whitespace and normalizing Persian characters/ZWNJ), provides immediate feedback, and lists mistakes at the end—without modifying card boxes, `nextReviewAt`, or `LocalStorage`.

## Project Structure

```text
src/
  types/        TypeScript interfaces and domain types
  domain/       Pure UI-independent logic (Leitner, cloze, session, JSON import/export, written quiz)
  storage/      Resilient LocalStorage read/write layer and corrupt-data sanitization
  state/        React Context/Provider state management, actions, and Undo/Redo history
  lib/          Lightweight utilities (number/date formatting, error messages, useNow hook)
  components/   Reusable UI components (ConfirmBox, card forms, study subviews, layout)
  pages/        Routed pages (Decks, Deck Detail, Study Session, All Cards, Settings)
  App.css       Component, page, and responsive styles
  index.css     Global CSS custom properties (colors, spacing, typography)
```

All business logic is decoupled from React components, with Vitest unit tests (`*.test.ts`) colocated alongside their corresponding modules.

## LocalStorage Keys & Corrupt-Data Recovery

| Key | Contents |
| --- | --- |
| `leitner_decks` | Array of decks (`Deck[]`) |
| `leitner_cards` | Array of basic and cloze flashcards (`Flashcard[]`) |
| `leitner_session` | Active/finished study session or `null` |
| `leitner_settings` | App settings (`intervalUnit`: `"day"` or `"minute"`) |

- If a stored key contains invalid JSON, that section resets to its default value and surfaces a `corrupt-json` warning banner.
- If JSON is valid but individual records are malformed (e.g., missing `box`, out-of-range box number, or dangling `deckId`), valid records are preserved, invalid ones are dropped, and a `dropped-records` warning is shown.
- On initial load, if an active timed session exists, the current card's 15-second timer is reset while preserving the card queue and all recorded answers.

## JSON Backup Format

Backups export decks and flashcards only (settings and active sessions are excluded):

```json
{
  "format": "leitner-box",
  "version": 1,
  "exportedAt": 1700000000000,
  "decks": [
    {
      "id": "deck-1",
      "name": "Vocabulary",
      "createdAt": 1700000000000,
      "updatedAt": 1700000000000
    }
  ],
  "cards": [
    {
      "id": "card-1",
      "deckId": "deck-1",
      "kind": "basic",
      "question": "What is the capital of France?",
      "answer": "Paris",
      "box": 1,
      "nextReviewAt": 1700000000000,
      "createdAt": 1700000000000,
      "updatedAt": 1700000000000
    },
    {
      "id": "card-2",
      "deckId": "deck-1",
      "kind": "cloze",
      "clozeGroupId": "group-1",
      "clozeTemplate": "The capital of [[Iran]] is Tehran.",
      "clozeAnswer": "Iran",
      "clozeOccurrence": 0,
      "question": "The capital of [...] is Tehran.",
      "answer": "Iran",
      "box": 2,
      "nextReviewAt": 1700172800000,
      "createdAt": 1700000000000,
      "updatedAt": 1700086400000
    }
  ]
}
```

Import validation is atomic: any structural or semantic error (unsupported version, duplicate IDs or deck names, invalid box numbers, invalid timestamps, missing deck references, or malformed cloze cards) rejects the entire payload without modifying existing data.

## Quick Manual Testing Guide

1. Open **Settings** and switch the review interval unit to **Minutes** for rapid testing.
2. Create a deck (verify empty and duplicate name validation), add basic cards and a multi-blank `[[...]]` cloze card, then edit the cloze template to confirm unchanged blanks retain their progress.
3. Start a **Normal** study session and verify live correct/incorrect counters, **Undo / Redo**, early finish, and session resumption after reloading.
4. Start a **Timed** session and test tab-switching accuracy, timer reset on page reload, automatic timeout submission, rapid double-click protection, and the summary stats (box changes and timed-out count).
5. Inject broken JSON in DevTools Console (`localStorage.setItem('leitner_cards', '{broken')`) and reload to confirm graceful recovery and warning display.
6. Export a JSON backup in **Settings**, test rejecting an invalid payload (data remains unchanged), then re-import the valid backup.
7. Open **All Cards** to test case-insensitive English search combined with filters, and verify responsive layout at mobile width.
8. Run a **Written Quiz** from the study page, review mistakes at the end, and confirm card boxes and review schedules remain unchanged.

## Commands

```bash
npm install                                  # Install dependencies
npm run dev                                  # Start Vite development server
npx tsc -p tsconfig.app.json --noEmit        # Run strict TypeScript typecheck
npm run lint                                 # Run ESLint
npx vitest run                               # Run all unit tests
npm run build                                # Build production build
npm run preview                              # Preview production build locally
```
