# JARVIS - Personal AI Job Assistant

A voice-enabled personal job assistant you can talk to. JARVIS understands natural
language, runs a guided **"Add job"** conversation, manages your job applications, and
answers questions about your search - all running locally on your machine.

> "Add job." → "Sure. What is the job title and company name?" → "Junior Backend Developer at Google."
> → ... → "I have a Junior Backend Developer position at Google, Remote. Should I save this job?" → "yes" ✅

## Features

- **Voice conversation** - browser speech recognition (input) and speech synthesis (output),
  with a text input as an always-available alternative.
- **Guided Add-Job flow** - collects title, company, location, application link and salary
  one question at a time, allows skipping, summarises, and saves **only after confirmation**.
- **Job dashboard** - total/saved/applied/interview/offer/follow-up counters, search,
  status filters, add/edit/delete, detail fields (salary, URL, dates, notes).
- **Voice/text commands** - `show my jobs`, `show my pending follow-ups`,
  `how many jobs have I applied for?`, `update my Google application to interview`,
  `find jobs with pending applications`, `delete this job` (confirmation required),
  `show my job statistics`.
- **Local AI with graceful fallback** - intent/field extraction runs on Ollama when
  available; deterministic rule-based parsing keeps every essential command working when it
  is not.
- **Persistent storage** - SQLite via Prisma, data survives restarts.

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | Next.js 15 (App Router) + React 19 + TypeScript |
| Styling | Tailwind CSS |
| Backend | Next.js route handlers |
| Database | SQLite + Prisma ORM |
| AI | Ollama (`qwen2.5-coder:7b` by default) with rule-based fallback |
| Speech | Web Speech API (recognition + synthesis) |
| Validation | Zod |
| E2E testing | Playwright |

## Prerequisites

- Node.js >= 20
- [Ollama](https://ollama.com) (optional but recommended) with a model pulled:
  ```bash
  ollama pull qwen2.5-coder:7b
  ```

## Installation

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
npx prisma generate
npx prisma db push
```

`.env`:

```env
DATABASE_URL="file:./dev.db"
OLLAMA_BASE_URL="http://127.0.0.1:11434"
OLLAMA_MODEL="qwen2.5-coder:7b"
```

## Running

```bash
npm run dev
```

Open <http://localhost:3000>. Production build:

```bash
npm run build
npm start
```

## Configuring the local AI model

JARVIS talks to Ollama's HTTP API - any model works:

1. Pull a model: `ollama pull qwen2.5-coder:7b` (or a smaller general model such as
   `llama3.2:3b` on low-RAM machines).
2. Set `OLLAMA_MODEL` in `.env` to that model name and restart the dev server.
3. Check status any time at `GET /api/health` (also shown live in the sidebar).

If Ollama is not running, JARVIS automatically falls back to deterministic parsing -
the app stays fully usable and the UI shows "Fallback mode".

> Note: a 7B model on CPU can take tens of seconds per reply. JARVIS caps each model
> call at 25 s and falls back to rules so it always answers.

## Using JARVIS

1. Click the **microphone** button and speak (allow the mic when the browser asks),
   or type in the command box.
2. Say **"add job"** and follow the questions. Unknown details can be skipped.
3. Confirm with **"yes"** - the job appears in the dashboard immediately.
4. Manage jobs from the list (edit pencil) or ask JARVIS to update statuses.

Voice input requires a Chromium-based browser (Chrome/Edge). In unsupported browsers
the mic is disabled with a hint and typing works everywhere.

## Tests

```bash
npm run test:e2e
```

Playwright runs against a dedicated SQLite test database (`prisma/test.db`) on port
3100 with the local model disabled, so the deterministic fallback drives the scripted
conversations. Covered:

- Add-job conversation end-to-end (assistant → confirmation → dashboard row)
- Persistence after page reload
- Listing jobs and statistics through the assistant
- Dashboard dialog add/edit, and search filtering

## API

| Method & path | Purpose |
| --- | --- |
| `GET/POST /api/jobs` | List (q, status, limit) / create jobs |
| `GET/PATCH/DELETE /api/jobs/:id` | Read / update / delete one job |
| `GET /api/stats` | Dashboard counters |
| `POST /api/assistant` | Conversation turn: `{ messages, pending }` → `{ reply, pending, refreshJobs? }` |
| `GET /api/health` | DB + Ollama availability |

## Project structure

```text
src/
  app/                 # Next.js pages + API routes
    api/               # jobs, stats, assistant, health
  components/          # Sidebar, AssistantPanel, JobList, JobDialog, StatCards
  hooks/useSpeech.ts   # Web Speech recognition + synthesis
  lib/
    assistant.ts       # conversation state machine + intent/slot extraction
    tools.ts           # validated tool registry (add/list/update/delete/stats/follow-ups)
    ollama.ts          # local model client (JSON mode, timeouts)
    fallbackParser.ts  # deterministic intent + slot parsing
    schemas.ts         # Zod validation
    db.ts              # Prisma client
prisma/schema.prisma   # SQLite Job model
tests/                 # Playwright E2E
```

## Security & safety

- All API input validated with Zod; the model never runs raw database queries -
  it can only select named tools with validated arguments.
- Destructive operations require explicit confirmation.
- No shell execution from voice instructions.
- Secrets stay in `.env` (gitignored); nothing is logged from the model prompts.
- `window.confirm` guards manual deletes; the assistant asks before deleting.

## Known limitations

- Speech recognition availability depends on the browser and network
  (Chrome's Web Speech service); typing always works.
- CPU inference with a 7B model is slow - replies may come from the fallback parser
  after the 25 s cap. A GPU or a smaller model improves this.
- Single-user app: there is no authentication layer.
- Voice flows are tested manually; automated E2E covers the text pipeline.
