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

Live demo: <https://sana-assistant-kappa.vercel.app>

There is also a **Telegram bot**: the same assistant, the same memory and the
same six tools, in a chat she already uses. She writes or sends a voice note;
Sana answers with text and with a voice note in her own Egyptian Arabic. See
[The Telegram bot](#the-telegram-bot).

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

## Which model, and what it costs

The model is one value: `GEMINI_MODEL` in `.env`, defaulting to
**`gemini-3-flash-preview`**.

Checked on the Gemini API pricing page on 18 December 2026:

- **Gemini 4 Hydrogen** is the strongest model that is free on paper (free
  input and output, 1M context). In testing with this project's free key it did
  not answer on the `generateContent` API at all: the request hung until it
  timed out. The same happened with **Gemini 3.8 Flash**. Those newer models are
  served through Google's newer Interactions API, which this project does not
  use yet, so they are not the default here.
- **Gemini 4 Carbon** and **Gemini 4 Neon** are paid only. **Gemini 3.1 Pro
  Preview** returned a 429 (rate limit) on the free tier.
- **`gemini-3-flash-preview`** answered in under a second and is free, so it is
  the default. `gemini-3.1-flash-lite` also works if you want something cheaper.
- To move to the Interactions API later, change `agent/gemini.ts` only: the rest
  of the app does not care which model or endpoint answers.

Free-tier notes:

- Google lists the exact requests-per-minute and requests-per-day limits for
  your own project inside AI Studio, because they depend on the project. The
  app also caps each account at 60 messages per hour.
- On the free tier Google may use your prompts to improve their products.
  That is another reason not to paste secrets into the chat.
- To swap models, change `GEMINI_MODEL` (for example to `gemini-3.8-flash`).
  Nothing else in the code changes.

---

## How the memory works

There is no hidden magic: memory is a table and a retrieval step.

1. When the assistant decides something is worth keeping, it calls
   `save_memory`, and one row goes into the `memories` table with the user id.
2. On every new message the server loads two sets of facts: the 25 most recent,
   and up to 10 whose text matches words from the new message
   (`agent/prompt.ts` and `searchMemories` in `agent/store.ts`).
3. Those facts are pasted into the system prompt under "Saved facts about this
   user", so the model can answer from them even months later.
4. The model can also call `search_memory` itself when it needs to look further
   back.

Conversation history works the same way: the last 30 messages of the thread are
loaded and sent with the new message, so the thread stays coherent.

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
agent/telegram.ts         the Telegram bot: messages in, replies out
agent/tts.ts              text to speech (Gemini TTS, then Edge as a fallback)
agent/ogg.ts              PCM to OGG/Opus, the format of a Telegram voice note
tests/telegram.test.ts    the bot tested end to end with fake Telegram + Gemini

api/*.ts                  thin files Vercel turns into /api functions
                          (chat, threads, messages, auth, files, admin,
                          telegram, health)
server/index.ts           the same API as a local Express server
db/schema.ts              the tables, as SQL the server can run itself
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
   npm run db:init           # creates the tables (optional: the server also
                             # creates them on the first request)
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
| `GEMINI_MODEL` | optional, defaults to `gemini-3-flash-preview` |
| `ALLOW_SIGNUP` | optional, set to `false` to close sign-ups |
| `TELEGRAM_BOT_TOKEN` | the token BotFather gives you (only for the bot) |
| `TELEGRAM_ALLOWED_USER_IDS` | the Telegram user ids allowed to talk to the bot |
| `TELEGRAM_WEBHOOK_SECRET` | any random string, checked on every webhook call |

---

## The Telegram bot

She opens the bot, presses Start, and talks to it like a person: text or voice
notes, in Arabic or English. It is the same assistant as the website, not a
second one: it uses the same `runTurn` loop, the same six tools, the same
`memories` table and the same persona.

**One account, two doors.** The first time a Telegram chat writes to the bot,
`linkTelegramChat` looks up the account named by `OWNER_EMAIL` and attaches the
chat to it. So a fact saved from the website is already known in Telegram, and
the other way round. Only the conversation thread is separate: Telegram keeps
one thread of its own, and `/new` starts a fresh one without losing the facts.

**A voice note in.** `getFile` gives a path, the file is downloaded, and the
audio goes to Gemini inline with one instruction: transcribe exactly, in the
same dialect. The transcript is what the agent loop receives, so the tools work
the same as for typed text.

**A voice note out.** Gemini TTS speaks the reply in Egyptian Arabic with a
male voice, and the raw PCM it returns is packed into OGG/Opus by
`agent/ogg.ts` (opusscript for the encoding, plus the OGG pages and their CRC).
Telegram shows that as a real voice message with a waveform. If Gemini TTS is
unavailable the app falls back to Microsoft Edge's free Egyptian Arabic voice,
and if that fails too the reply still goes out as text: a voice problem never
costs her the answer.

**Only her.** `TELEGRAM_ALLOWED_USER_IDS` is the whole door policy. Anyone else
is logged and ignored, except a private `/start`, which gets one line saying the
bot is private so its owner can see it is alive before her id is added.

**Once per message.** Telegram resends an update when a reply is slow, so every
`update_id` is written to `telegram_updates` before any work starts and a repeat
is dropped. The answer is a 200 even when the work failed, so Telegram does not
retry a message that already ran.

**Setting the webhook.** After the token is in the environment, one call points
Telegram at the deployment:

```bash
curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -d "url=https://YOUR-DEPLOYMENT/api/telegram" \
  -d "secret_token=$TELEGRAM_WEBHOOK_SECRET" \
  -d 'allowed_updates=["message","edited_message"]'
```

`GET /api/health` says whether the deployment can see its configuration and
whether the voice encoder works there, without printing any secret. And
`npm run test:telegram` runs the whole handler against a fake Telegram API, a
fake Gemini and a stand-in database: text in, voice in, a repeated update, a
stranger's message, and `/new`.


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

## How to explain it out loud

A short version you can say in an interview:

> "It is a chat app with an agent loop. The browser sends the message to a
> serverless function, which loads the last 30 messages of the thread plus the
> facts saved about the user, and sends all of that to Gemini with a list of
> tool definitions. If the model wants a tool, the server runs it, writes the
> result to Postgres, and sends it back to the model, up to six rounds. When the
> model answers with text, that is saved and returned. The UI shows every tool
> call so nothing is hidden. Memory is a table plus a retrieval step, not a
> vector database. Accounts are sessions in Postgres with httpOnly cookies, and
> the owner dashboard is the same data filtered by an owner flag the server
> checks."

The three ideas worth naming: **a tool-calling loop**, **retrieval over stored
facts**, and **the server owns the authority** (the browser never sees the API
key, and the owner check happens on the server, not in the UI).

---

## Notes on privacy and cost

This is a demo project. It stores every message, every saved fact and every
file in your database, and the owner can read them from the dashboard. If you
run it for other people, tell them exactly that before they sign up, and give
them a way to delete their data.

The Gemini free tier has daily limits. The app also caps each account at 60
messages per hour so one person cannot use up the whole quota.
