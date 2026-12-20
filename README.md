# JARVIS - Universal Personal AI Agent

A voice-enabled personal AI agent that runs locally on your machine. It understands
natural language, plans multi-step tasks, and executes them through a restricted tool
registry: job management, web search, browser automation, workspace files, code
execution, terminal commands and project scaffolding.

JARVIS started as a job assistant - all of that still works (guided "Add job"
conversation, dashboard, tracker) - and now handles general instructions too:

- "Find information about the latest AI models." → web search
- "Open YouTube." → browser automation
- "Create a folder called My Projects." → workspace file operation
- "Create a portfolio website." → project scaffolding
- "Build me a task app using Next.js." → project scaffolding + coding agent
- "Inspect project my-app." → codebase intelligence
- "Run console.log(6 * 7)." → code execution (with approval)
- "Explain how Docker works." → plain conversational answer
- "Add job." → the guided job conversation, unchanged

## Architecture

```text
Browser (Next.js UI)                Agent runtime (Next.js server)
┌─────────────────────────┐        ┌──────────────────────────────────────┐
│ AssistantPanel (voice)  │  HTTP  │ /api/assistant                       │
│  ├ mic / TTS            │ ─────▶ │   ├ conversation state machine       │
│  ├ step timeline        │        │   ├ planner (LLM JSON or fallback)    │
│  ├ approval gate        │        │   ├ runtime (retry, approvals, report)│
│ MemoryPanel             │        │   └ tool registry (validated only)    │
│ Job dashboard           │        │        ├ job_management → Prisma     │
└─────────────────────────┘        │        ├ file_*  → workspace sandbox  │
                                   │        ├ browser_* → Playwright      │
                                   │        ├ web_search → Bing HTML      │
                                   │        ├ code_execute / terminal     │
                                   │        └ memory_* → Prisma           │
                                   │ SQLite (Prisma) + Ollama (chat)       │
                                   └──────────────────────────────────────┘
```

The model **never** touches the database or the OS directly: it can only choose a
named tool with arguments that are validated by Zod before execution.

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | Next.js 15 (App Router) + React 19 + TypeScript |
| Styling | Tailwind CSS |
| Backend | Next.js route handlers |
| Database | SQLite + Prisma ORM |
| AI | Ollama (`qwen2.5-coder:7b` by default) with deterministic fallback |
| Browser automation | Playwright (headless Chromium) |
| Speech | Web Speech API (recognition + synthesis) |
| Validation | Zod |
| E2E testing | Playwright Test |

## Prerequisites

- Node.js >= 20
- Python 3.10+ (for desktop automation on Windows)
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
npx playwright install chromium   # only for E2E tests / browser automation
```

`.env`:

```env
DATABASE_URL="file:./dev.db"
OLLAMA_BASE_URL="http://127.0.0.1:11434"
OLLAMA_MODEL="qwen2.5-coder:7b"
# JARVIS_WORKSPACE="C:/Users/you/JARVIS-Workspace"   # optional override
```

## Running

```bash
npm run dev          # development - http://localhost:3000
# or
npm run build && npm start
```

> Do not run `npm run build` while `npm run dev` is running - both share `.next`.

## Tools

| Tool | What it does | Permission |
| --- | --- | --- |
| `web_search` | Search the web (Bing results page, no API key) | safe |
| `browser_navigate` | Open a URL in headless Chromium | safe |
| `browser_extract` | Read page text (or a CSS selector) | safe |
| `browser_click` | Click an element | confirm for submit/buy/pay/send-like clicks |
| `browser_screenshot` | Save a screenshot into the workspace | safe |
| `file_read` / `file_list` | Inspect workspace files | safe |
| `file_write` / `folder_create` / `file_rename` | Modify workspace files | safe (sandboxed) |
| `code_execute` | Run a JS/TS/Python/Go/Rust snippet | confirm |
| `terminal_execute` | Allowlisted commands (node, npm, python, git read-only, ...) | confirm |
| `project_create` | Scaffold `portfolio`, `static` or `node-cli` projects | safe |
| `job_management` | add/list/update/delete/statistics/followups | confirm for delete |
| `memory_save` / `memory_search` | Long-term memory | safe (secrets refused) |
| `app_open` / `app_close` | Launch / close desktop apps | close = confirm |
| `window_list` / `window_switch` | Inspect / focus windows | safe |
| `desktop_type` / `desktop_keys` / `desktop_click` | Real keyboard & mouse input | confirm |
| `desktop_scroll` | Mouse wheel | safe |
| `desktop_screenshot` / `desktop_ocr` | Screen capture + Windows OCR | safe |
| `open_project` | Open a workspace project in VS Code / Explorer | safe |
| `dev_server_start` | Start a dev server detached with a log file | confirm |
| `project_inspect` | Stack, scripts, deps, entry points, git status, tree | safe |
| `code_search` | Search source files by text/regex | safe |
| `file_patch` | Validated find/replace edit with backup | safe |
| `self_debug` | Run a command, diagnose failures with the model, patch and rerun (bounded) | confirm |
| `browser_test` | Open a running project, collect console errors, verify text, screenshot | safe |
| `project_memory_save` / `project_memory_search` | Development notes per project (separate from personal memory) | safe |

All file operations are sandboxed to the JARVIS workspace
(`%USERPROFILE%\JARVIS-Workspace` by default). Every tool execution is logged to the
`ActionLog` table (`GET /api/agent/logs`).

## Security model

- **No shell**: commands are tokenized and spawned with `shell: false`; shell
  metacharacters are rejected; only allowlisted binaries run.
- **Path sandbox**: every file path is resolved and must stay inside the workspace.
- **Approval gates**: code execution, terminal commands, sensitive clicks and
  destructive job actions pause the plan until the user approves.
- **Timeouts** on all commands, browser actions and model calls.
- **Memory refuses secrets** (passwords, API keys, tokens, private keys, DB URLs).
- **Action logs** for every tool call.
- Web content is untrusted input and is clearly delimited when shown to the model.

## Desktop automation (Windows)

JARVIS can control the Windows desktop through a small Python helper
(`scripts/desktop_helper.py`) that exposes a fixed set of actions:

```bash
python -m pip install pyautogui pywinauto pillow winocr
```

| You say | What happens |
| --- | --- |
| "Open VS Code." | Resolves the Start Menu shortcut and launches it |
| "Open Chrome." / "Open Notepad." | Start Menu match, or a curated system executable |
| "Open my portfolio project." | Opens the workspace project in VS Code (Explorer if `code` is missing) |
| "Switch to the browser." | Focuses the matching window |
| "Close the current application." | Closes the focused window (needs approval) |
| "Type hello world." / "Press ctrl+s." | Real keyboard input into the focused window (needs approval) |
| "Take a screenshot." | Full-screen PNG saved under `.jarvis/screenshots` |
| "Read the screen." | Windows OCR over the latest screenshot |
| "Start the development server." | Runs it detached, logs to `.jarvis/logs` |

**Visual understanding:** the OCR step extracts text from the screen - that is
not equivalent to full visual understanding. For richer screen understanding,
point a vision-capable Ollama model at `OLLAMA_VISION_MODEL` in a future
extension; the architecture keeps the capture step separate from the analysis
step so it can be added without changing tools.

**Windows permissions:** the first desktop action may trigger a UAC prompt or the
"allow access" dialog for screen capture; grant it once. pyautogui's fail-safe is
on: slam the mouse into a screen corner to abort any runaway action.

**Security limits:** only the helper's named actions exist; typing, clicking and
closing windows always require your approval; the app never executes arbitrary
shell strings from the model.

## Task engine (V10)

`src/lib/agent/taskEngine/` turns natural-language goals into persistent,
resumable executions:

- **Plan** - goals are decomposed with the existing V2 planner (LLM JSON plan,
  deterministic fallback) into up to 12 validated tool steps.
- **Persist** - `AgentTask` + `AgentTaskStep` rows store the plan, per-step
  status, attempts, results and errors. Execution survives page refreshes and
  backend restarts; a restart never re-runs completed steps (checkpoints).
- **Execute** - steps run respecting `dependsOn` dependencies (independent
  steps run in parallel, max 2), with atomic task claiming (no duplicate
  execution), bounded retries (3 attempts per step), loop guards and timeouts.
- **Approve** - three permission tiers: 1 automatic, 2 ask before execution,
  3 explicit confirmation every time (irreversible deletes). A step needing
  approval pauses the task in `awaiting_approval`; approvals are single-use.
- **Control** - run, pause, resume, retry, cancel from the Task Engine
  dashboard (progress bar, per-step logs, status tabs) or by voice:
  "create a task to …", "show my agent tasks", "pause my task", "resume my task",
  "cancel my task".
- **Recover** - the V7 scheduler flips tasks stuck in `running` after a crash
  back to `paused` so you can inspect and resume them.
- **Notify** - completion, failure and approval requests land in the V7
  notification feed (and are spoken when voice replies are on).

Honest limits: execution runs inside the JARVIS server process (no separate
worker); a request that is interrupted mid-run leaves the task resumable, and
parallelism is capped to protect a 16 GB machine.

## Voice system (V9)

The voice layer is modular (`src/lib/voice/` + `src/hooks/useSpeech.ts`):

```text
microphone → VAD (WebAudio, local) → STT (browser) → /api/assistant (orchestrator)
          → text reply → TTS (SpeechSynthesis) → speakers
```

- **STT**: Web Speech API (`SpeechRecognition`, Chrome/Edge). **TTS**: `speechSynthesis`.
- **VAD**: energy-based voice activity detection over the mic stream (`vad.ts`) -
  local, used for the live level meter and speech/silence state. No audio is stored.
- **Barge-in**: while JARVIS speaks, continuous mode keeps listening; a genuine
  utterance immediately stops TTS and is processed instead. An echo guard
  (`isEchoOfSpeech`) prevents JARVIS from reacting to its own speaker output.
- **Push-to-talk**: hold the hand button (or Space when not typing) as a reliable
  alternative to continuous mode.
- **Continuous mode**: the mic restarts automatically after each turn.
- **Languages**: English, Hindi and Hinglish (`en-IN` / `hi-IN`), with a heuristic
  auto-detection (Devanagari → Hindi, romanized Hindi → Hinglish).
- **Settings**: voice, speaking speed and language persist in `localStorage`.
- **Conversation continuity**: voice and typing share one conversation and the
  same V5 memory / V6 orchestrator - there is no separate voice memory.

**Online vs offline - honest status:**
- The *browser* speech engines are used as-is. In Chrome, speech recognition sends
  audio to Google's speech service and Hindi/Hinglish voices come from the OS -
  that is the **online/browser mode**.
- **Offline voice mode is not implemented.** Local models (faster-whisper,
  Vosk, Piper, Silero VAD) were evaluated but not installed: they need multi-GB
  downloads and a separate audio streaming pipeline. The module boundaries
  (`useSpeech` provider, `vad.ts`) are ready for such adapters, and the app falls
  back to **text input**, which works fully offline.
- **Wake word ("Hey JARVIS") is not implemented** - a reliable local wake-word
  detector was not feasible here, so the UI offers push-to-talk and continuous
  mode instead (the toggle is shown disabled, never faked).

**Privacy**: JARVIS stores no audio and keeps no recordings; transcripts live only
in the conversation (deletable by clearing the chat or memories). Mic activity is
always visible in the UI, and stopping listening ends all audio capture.

**Troubleshooting**: mic denied → allow it in the browser's site settings; no voice
listed → the OS has no TTS voices installed; "voice input unsupported" → use Chrome
or Edge, or type instead; background noise → the VAD adapts its noise floor, and
push-to-talk avoids false turns.

## Integrations

External services live in `src/lib/integrations/` behind a central registry. Tokens
are encrypted with AES-256-GCM (`crypto.ts`; key from `JARVIS_ENCRYPTION_KEY` or the
gitignored `.jarvis/integration.key`), never stored in memory or plaintext, and only
provider adapters ever read them. The agent reaches services through validated
tools (`gmail`, `calendar`, `drive`, `github`, `telegram`, `notion`), with approval
required for sends, event changes, uploads, issue creation and page creation.

The **Integrations** panel shows live status, granted scopes, last sync and errors,
and lets you connect or disconnect each provider independently. Credentials are
verified with the provider before being stored (no fake "Connected" state).

### Environment variables

```env
APP_BASE_URL="http://localhost:3000"      # used to build OAuth redirect URIs
GOOGLE_CLIENT_ID=""                      # Google OAuth client
GOOGLE_CLIENT_SECRET=""
GITHUB_TOKEN=""                          # optional; public GitHub data works without it
TELEGRAM_BOT_TOKEN=""                    # optional if connected from the dashboard
NOTION_TOKEN=""                          # optional if connected from the dashboard
NOTION_PARENT_PAGE_ID=""                 # page where JARVIS creates notes
JARVIS_ENCRYPTION_KEY=""                  # optional; a local key file is generated otherwise
```

### Google (Gmail · Calendar · Drive)

1. Open <https://console.cloud.google.com/apis/credentials> and create an **OAuth client ID** of type *Web application*.
2. Enable the **Gmail API**, **Google Calendar API** and **Google Drive API** for the project.
3. Add this authorized redirect URI exactly:
   `http://localhost:3000/api/integrations/oauth/callback`
   (or `${APP_BASE_URL}/api/integrations/oauth/callback`).
4. Put the client ID/secret in `.env`, restart, then click **Sign in with Google** in the Integrations panel.
5. Revoke access any time at <https://myaccount.google.com/permissions>.

Scopes requested: `gmail.readonly`, `gmail.compose`, `gmail.send`, `calendar`,
`drive.file`, `drive.readonly`. Free quota: Gmail/Calendar/Drive have generous free
per-user quotas (rate limits apply).

### GitHub

Create a fine-grained token at <https://github.com/settings/tokens> with read access
to repositories (and *issues: write* only if you want JARVIS to create issues).
Paste it in the Integrations panel, or set `GITHUB_TOKEN`. Without a token, public
repository data works with a 60 requests/hour limit.

### Telegram

1. Talk to <https://t.me/BotFather>, create a bot, copy the token.
2. Paste it in Integrations (verified with `getMe`).
3. For remote status messages, expose the app and set the webhook:
   `POST /api/integrations/telegram/connect` style tool call `telegram { action: "set_webhook", url: "https://your-host/api/integrations/telegram/webhook" }`.
   Incoming requests are validated with Telegram's `X-Telegram-Bot-Api-Secret-Token`
   header (derived from the bot token). Only `/status` is executed remotely.
   This is a *bot* - it has no access to your personal Telegram account.

### Notion

Create an internal integration at <https://www.notion.so/my-integrations>, copy the
token into Integrations, and **share the target page with the integration** (⋯ →
Connections). Set `NOTION_PARENT_PAGE_ID` or pass `parentPageId` when creating notes.

### Troubleshooting

- `state_mismatch` after Google sign-in: cookies are blocked or the redirect URL
  differs from the one registered - both must match `APP_BASE_URL`.
- `invalid_grant` on refresh: the Google connection was revoked - disconnect and reconnect.
- GitHub `HTTP 401`: token expired - disconnect and paste a new one.
- Rate limits: GitHub without a token is 60/h; Bing-based research may throttle.
- All integrations are optional - JARVIS keeps working with local features only.

## Proactive assistant

`src/lib/proactive/` turns JARVIS from reactive to proactive, reusing the
existing agents, memory and tool registry:

- **Tasks** (`tasks.ts`): create/update/complete/delete, priorities, deadlines,
  progress, recurring tasks (completing one spawns the next occurrence).
- **Reminders** (`reminders.ts` + `naturalTime.ts`): one-time and recurring
  reminders from natural language ("tomorrow 9am", "in 2 hours", "every Monday"),
  snooze and history, interpreted in the machine's time zone.
- **Notifications** (`notifications.ts`): in-app feed with read/dismiss/snooze,
  priorities, dedupe keys, quiet hours and a daily limit that suppress
  interruptions (high priority always passes).
- **Briefing** (`briefing.ts`): concise daily summary - focus tasks, overdue and
  due-today items, reminders in 24 h, job follow-ups, monitors, failed runs.
  Generated automatically at `briefing:hour` or on request.
- **Monitors** (`monitors.ts`): explicitly configured rules only - research
  topics, project health checks and job follow-ups, each on an `hourly` /
  `daily@9` / `weekly@mon@9` schedule.
- **Scheduler** (`scheduler.ts`): a persistent `ScheduledRun` queue with atomic
  claims, one retry chain (max 3 attempts, backoff), 2-minute run timeouts,
  minute-bucket duplicate prevention, stale-run recovery, and proactive scans
  (due reminders, overdue tasks, follow-ups, briefing, failed-run alerts).

**Background execution honesty:** the scheduler runs inside the JARVIS server
process (started from `instrumentation.ts` on Windows/Node), not in a browser tab.
It keeps working while the server runs; if the app is closed nothing executes and
queued work simply runs after the next start. There is no separate Windows
service - run `npm run dev` / `npm start` to keep JARVIS alive.

**Voice commands**: "remind me to follow up with the recruiter tomorrow",
"what tasks are pending?", "what should I focus on today?", "mark my portfolio
task as completed", "keep checking for new AI jobs every morning",
"stop monitoring my portfolio project", "give me my briefing".

## Multi-agent system

The orchestrator (`src/lib/agent/agents/`) sits in front of the single-agent
planner. When a request spans several domains (or names an agent explicitly), it
coordinates specialists and returns one combined answer.

| Agent | Handles |
| --- | --- |
| 🔎 Research Agent | Web research, comparisons, summaries, sources, fact-checking |
| 🧑‍💻 Coding Agent | Concept explanations, code analysis, debugging help, snippets, reviews |
| 🖥️ Computer Agent | Apps, desktop, browser navigation, workspace files (V3 automation) |
| 💼 Job Agent | Opportunities, applications, follow-ups, application materials |
| ✍️ Writing Agent | Emails, messages, documents, rewrites, tone |
| 🧠 Memory Agent | Memory retrieval/saving and preference context (V5 system) |

**Protocol** (`types.ts`): every agent receives a validated request
(task, context, output format, constraints, permissions) and returns a validated
response (status, result, sources, errors, actions performed, remaining work).

**Coordination** (`orchestrator.ts`): the memory agent runs first so its context
informs the rest; the others run in parallel with a 60 s timeout each, max 3
agents, no agent-to-agent conversations. Results are aggregated, failures are
reported honestly, and every run is stored in `AgentRun` for the dashboard.

**Models** (`ollama.ts`): all agents share one Ollama runtime/model by default
(`OLLAMA_MODEL`); a different model per agent can be added by extending
`runSpecialist` without loading several models at once.

Agents can be enabled/disabled in the **Agents** panel; the setting persists.
Examples: "research AI coding tools and draft an email to a recruiter",
"use the writing agent to write a leave email".

## Memory system

Four layers, implemented in `src/lib/agent/memory/`:

| Layer | What it holds | Where |
| --- | --- | --- |
| **Working** | Current conversation: recent messages within a char budget + the active task/pending action | `working.ts` (computed per request, nothing extra sent to the model) |
| **Episodic** | Important events, decisions, completed tasks, corrections | `Memory` rows with `layer = episodic` |
| **Semantic** | Stable facts and preferences (language, style, stack, goals) | `Memory` rows with `layer = semantic` |
| **Project** | Per-project purpose, stack, location, commands, decisions, issues, progress | `ProjectMemory` (structured `field` rows upserted per project) |

**Extraction** (`extraction.ts`): after a conversation idles, the client triggers
`POST /api/memory/process`. The server hashes the conversation (idempotent,
unique constraint = no duplicate/concurrent processing), asks the local model for
structured candidates (validated by Zod), scores importance, filters secrets and
sensitive attributes, and stores via `saveMemory` - which detects duplicates and
resolves contradictions by confidence/importance instead of silently
overwriting important facts. Without the model, explicit statements
("remember that…", "I prefer…", "we decided…") are extracted deterministically.
Toggle automatic extraction in the Memory panel.

**Retrieval** (`retrieval.ts`): lexical relevance (token overlap) + importance +
recency + pinned boost, injected into planner/chat prompts before answering.
`EmbeddingProvider` is the extension point for vector search
(`OLLAMA_EMBED_MODEL`); no paid APIs are involved.

**Personalization**: stable `preference` memories are injected as user
preferences; every memory is user-visible and editable in the Memory panel, so
wrong assumptions can be corrected.

**Memory commands**: "remember that…", "what do you remember about me?",
"what projects am I working on?", "forget…", "update my … to …",
"what did we decide about…", "continue where we left off".

## Coding agent

The coding agent is a separate module (`src/lib/agent/coding/`) that reuses the
same runtime and tool registry:

- **Project scaffolding** - `project_create` templates: `portfolio`, `static`,
  `node-cli`, `next-app`, `react-app`, `express-api`, `fastapi` (each is a runnable
  starter, git-initialized for rollback).
- **Codebase intelligence** - `project_inspect` reports the stack, dependencies,
  npm scripts, config files, entry points, git status and a file tree;
  `code_search` greps sources by text or regex.
- **Safe editing** - `file_patch` applies an exact find/replace, refuses missing
  or ambiguous matches, and keeps a timestamped backup in `.jarvis/backups`.
- **Self-debugging loop** - `self_debug` runs a build/test command, feeds the
  failure to the local model for a structured diagnosis, applies only validated
  patches and reruns - bounded by `maxAttempts`. It never reports success unless
  the command actually passes.
- **Browser testing** - `browser_test` opens a running app, waits for it to
  settle, collects console/page errors, counts UI elements, checks expected text
  and captures a screenshot.
- **Development memory** - `project_memory_save/search` store per-project notes
  (purpose, stack, commands, decisions, known issues) in their own table,
  separate from personal memory.

Typical flow for "build me a task app using Next.js":
1. `project_create` (`next-app`)
2. `project_inspect` to confirm the layout
3. feature files via `file_write` / `file_patch`
4. `terminal_execute` (`npm install` - approval) 
5. `self_debug` with `npm run build`
6. `dev_server_start` + `browser_test`
7. final report with location, stack, tests and how to run it

## Using JARVIS

1. Click the microphone and speak (Chromium browsers), or type in the composer.
2. For multi-step work JARVIS shows its plan and each step's result.
3. When a step needs approval, a card appears - Approve or Reject.
4. Jobs you add appear instantly in the dashboard; memories you save appear in the
   memory panel and persist across chats.

Voice: continuous mode (repeat icon) keeps listening after replies; starting to
listen interrupts JARVIS' speech; the speaker icon mutes replies.

## Tests

```bash
npm run test:e2e
```

Runs Playwright against a dedicated SQLite test database on port 3100 with the local
model disabled (deterministic fallback planner). Covered: the add-job conversation,
persistence after reload, listing/statistics, dashboard add/edit/search, workspace
folder creation, the code-execution approval gate, and memory save/delete/secret refusal.

## API

| Method & path | Purpose |
| --- | --- |
| `GET/POST /api/jobs`, `GET/PATCH/DELETE /api/jobs/:id` | Job CRUD |
| `GET /api/stats` | Dashboard counters |
| `POST /api/assistant` | Conversation turn: `{ messages, pending }` → `{ reply, pending, steps?, refreshJobs? }` |
| `GET/POST /api/memory`, `DELETE /api/memory?confirm=true` | List (q/layer/category), save, delete all |
| `PATCH/DELETE /api/memory/:id` | Edit or delete one memory |
| `GET /api/memory/export`, `POST /api/memory/import` | Export / import memory JSON |
| `POST /api/memory/process` | Background extraction for an idle conversation |
| `GET/POST /api/project-memory`, `DELETE /api/project-memory/:id` | Project memory |
| `GET/PATCH /api/settings` | Auto-extraction toggle |
| `GET/PATCH /api/agents` | Specialist agents (status, recent runs, enable/disable) |
| `GET/POST /api/tasks`, `PATCH/DELETE /api/tasks/:id` | Personal tasks |
| `GET/POST /api/reminders`, `PATCH/DELETE /api/reminders/:id` | Reminders (snooze/dismiss) |
| `GET /api/notifications`, `PATCH/DELETE /api/notifications/:id` | Notification feed |
| `GET/POST /api/monitors`, `PATCH/DELETE /api/monitors/:id` | Monitoring rules (toggle / run now) |
| `GET/POST /api/briefing` | Latest / generate a briefing |
| `GET/POST /api/proactive` | Proactive dashboard state / force a scheduler pass |
| `GET /api/agent/logs` | Recent tool activity |
| `GET /api/health` | DB + Ollama availability |

## Project structure

```text
src/
  app/                     # pages + API routes (jobs, stats, assistant, memory, agent logs, health)
  components/              # Sidebar, AssistantPanel, MemoryPanel, JobList, JobDialog, StatCards
  hooks/useSpeech.ts       # Web Speech recognition + synthesis
  lib/
    assistant.ts           # conversation state machine (job flows + universal agent)
    tools.ts               # job tool registry
    agent/
      tools.ts             # agent tool registry (validated, permissioned)
      runtime.ts           # multi-step execution, retry, approvals, report
      planner.ts           # LLM planner + deterministic fallback router
      workspace.ts         # sandboxed paths
      shell.ts             # restricted command runner
      browser.ts           # shared Playwright session
      webSearch.ts         # Bing results parser
      memory.ts            # memory facade with secret refusal
      memory/              # V5 layers: store, retrieval, extraction, jobs, project, settings, working
      coding/              # coding agent: templates, inspector, patcher, self-debug, browser test, project memory
prisma/schema.prisma        # Job, Memory, ProjectMemory, MemoryJob, Setting, AgentRun, Task, Reminder, Notification, MonitorRule, ScheduledRun, Briefing, ActionLog
tests/                     # Playwright E2E
```

## Known limitations

- Voice recognition depends on the browser (Chrome/Edge); typing always works.
- 7B CPU inference is slow: JARVIS caps each model call (25 s) and falls back to the
  deterministic planner/router, so tasks always progress.
- `web_search` depends on Bing's public HTML; if it blocks, the tool reports it.
- Browser automation is headless and shares one page per server process.
- Rust snippets are compiled and executed; other languages run via their interpreters.
- Single-user app: no authentication layer.
