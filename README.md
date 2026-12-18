# Sana (سند) — a small personal AI assistant

Sana is a working AI assistant you can read end to end: a React + TypeScript chat
front end, a Node backend, a Gemini model behind it, a Postgres database, and a
tool loop that lets the model actually do things instead of only talking.

- **Chat** in Arabic or English, with a face that changes with the assistant's
  state (idle, thinking, speaking).
- **Long-term memory.** The assistant saves facts about you and reads them back
  in later conversations, even weeks later.
- **A tool loop.** The model chooses a tool, the app runs it, the result goes
  back to the model, and the UI shows every step.
- **Accounts.** Each person has their own conversations and facts.
- **Owner dashboard.** The owner sees who signed up, when they were last active,
  their conversations and their saved facts.

Live demo: (to be filled after deploy)

---

## The tools it can use

| Tool | What it does | Where the code is |
| --- | --- | --- |
| `fetch_web_page` | Opens a URL and returns its readable text | `agent/tools.ts` |
| `save_memory` | Saves one durable fact about the user | `agent/tools.ts` |
| `search_memory` | Searches the saved facts | `agent/tools.ts` |
| `create_reminder` | Stores a reminder or task, with an optional due time | `agent/tools.ts` |
| `list_reminders` | Lists reminders that are still open | `agent/tools.ts` |
| `write_file` | Writes a text/markdown file and returns a download link | `agent/tools.ts` |

---

## How one message flows

```
Browser (React)
   │  POST /api/chat  { threadId, text, language }
   ▼
api/chat.ts  ──────────────►  agent/http.ts        (sign in? rate limit? thread?)
                                  │
                                  ▼
                              agent/agent.ts       (the loop)
                                  │
              1. save the user message             →  Postgres (messages)
              2. build context:
                   last 30 messages                 →  Postgres (messages)
                   saved facts (recent + matching)  →  Postgres (memories)
                   open reminders                   →  Postgres (reminders)
              3. ask Gemini  ───────────────────────►  agent/gemini.ts
                   │
                   ├─ model asks for a tool
                   │     run it                     →  agent/tools.ts
                   │     save the tool row          →  Postgres (messages, role='tool')
                   │     send the result back to the model, ask again
                   │
                   └─ model answers with text
              4. save the reply                    →  Postgres (messages)
   ▼
Browser shows the reply, plus every tool call and what it returned
```

The loop is capped at 6 model turns per message, so one question can never spin
forever.

---

## Every file, one line each

```
index.html                the page Vite builds from
vite.config.ts            dev server + /api proxy to the local API
package.json              scripts and dependencies

src/main.tsx              starts React
src/App.tsx               the app shell: auth, thread list, chat, routing
src/api.ts                every fetch call to the backend, typed
src/i18n.ts               all UI text in Arabic and English
src/styles.css            the whole design
src/components/AuthScreen.tsx    sign in / sign up form
src/components/Sidebar.tsx       conversation list
src/components/MessageList.tsx   messages, tool rows, typing effect
src/components/Composer.tsx      the message box
src/components/SanaAvatar.tsx    the SVG face and its three states
src/components/Admin.tsx         owner dashboard

agent/http.ts             the API handlers (shared by Vercel and local dev)
agent/agent.ts            the tool-calling loop
agent/gemini.ts           a tiny Gemini client (fetch, no SDK)
agent/tools.ts            tool declarations + implementations
agent/prompt.ts           the system prompt and memory retrieval
agent/store.ts            every database query, in one place
agent/auth.ts             password hashing and sessions

api/*.ts                  six thin files Vercel turns into /api functions
server/index.ts           the same API as a local Express server
db/schema.sql             the tables
db/client.ts              the Postgres pool
db/init.ts                creates the tables (npm run db:init)
```

---

## Run it locally

You need Node 20+ and a free Postgres database.

1. **Get a Gemini key.** Open <https://aistudio.google.com/apikey>, sign in, and
   create a key. The free tier is enough.
2. **Get a database.** Create a free project at <https://neon.tech>, then copy
   the connection string (use the pooled one, it has `-pooler` in the host).
3. **Install and configure:**

   ```bash
   npm install
   cp .env.example .env      # then paste your two values into .env
   npm run db:init           # creates the tables
   npm run dev               # API on :3001, app on :5173
   ```

4. Open <http://localhost:5173> and create an account.

`.env` is in `.gitignore`. The API key never reaches the browser: only the
server reads it.

### Make yourself the owner

Set `OWNER_EMAIL` to the email you will sign up with. That account gets
`is_owner = true`, which unlocks `#/admin`. Anyone else who signs up is a normal
user and never sees the dashboard.

---

## Deploy to Vercel

```bash
npx vercel --prod          # first run links the project
```

Then add the environment variables in the Vercel project settings
(Settings → Environment Variables):

| Name | Value |
| --- | --- |
| `GEMINI_API_KEY` | your key from AI Studio |
| `DATABASE_URL` | your Postgres connection string |
| `OWNER_EMAIL` | the owner's email |
| `GEMINI_MODEL` | optional, defaults to `gemini-2.5-flash` |

Vercel builds the front end with Vite and turns every file in `api/` into a
serverless function. Nothing else to configure.

---

## Add a new tool

Three small edits, all in `agent/tools.ts`:

1. Write the function. It takes the arguments and a context (which holds
   `userId` and `threadId`), and returns `{ result, summary }`.
   `result` goes back to the model; `summary` is the one line the UI shows.
2. Add its declaration to `toolDeclarations`: a name, a description written for
   the model, and the parameters.
3. Add a `case` for it in `runTool`.

That is the whole contract. The loop in `agent/agent.ts` picks it up
automatically, and the UI shows the call without any change.

---

## Notes on privacy and cost

This is a demo project. It stores every message, every saved fact and every
file in your database, and the owner can read them from the dashboard. If you
run it for other people, tell them exactly that before they sign up, and give
them a way to delete their data.

The Gemini free tier has daily limits. The app also caps each account at 60
messages per hour so one person cannot use up the whole quota.
