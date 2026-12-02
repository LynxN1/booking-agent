# Booking agent

A Telegram agent that books a table for two at 17:00 today at a London restaurant. It opens the conversation with the manager itself, writes in English with British manners, reacts to whatever the manager says, never invents details, and restates the confirmed booking at the end.

## How it works

```mermaid
flowchart LR
    manager["Manager<br/>(Telegram)"] -- "text or voice" --> tg["GramJS<br/>user account"]
    tg -- "voice note" --> stt["faster-whisper<br/>(local STT)"]
    stt --> debounce
    tg -- text --> debounce["4 s debounce"]
    debounce --> agent["BookingAgent"]
    agent <--> claude["Claude API<br/>(tool use)"]
    agent -- send_message --> reply{"manager sent<br/>a voice note?"}
    reply -- no --> typing["typing... pause"] --> manager
    reply -- yes --> tts["edge-tts + ffmpeg"] --> manager
    agent -- ask_operator --> operator["Operator<br/>(terminal)"]
    operator -- answer --> agent
    agent -- every event --> log[("logs/run-*.log<br/>+ .jsonl")]
```

- **Telegram user account, not a bot.** A bot cannot message someone who has not started it, and the manager never writes first. The agent logs in as a regular account through MTProto (GramJS).
- **Claude with three tools.** `send_message` (text plus "understood" and "decision", which become the decision log), `ask_operator` (blocks until the human answers in the terminal) and `finish`.
- **No made-up facts.** The agent only knows the party size, the time and today's date in London (computed at start-up). The guest name and phone come from `.env` or from the operator when the manager asks. Changes to the booking (another time, a deposit) also need the operator's approval.
- **Message batching.** Managers often send several short messages in a row, so the agent waits for a 4-second pause and answers them together.
- **Voice notes (the star task).** An incoming voice note is transcribed locally with faster-whisper (`voice/stt.py`, run through `uv`, CPU by default so it works on any machine) and reaches the agent as `[voice message, transcribed] ...`. A voice note is answered with a voice note: edge-tts (British voice `en-GB-SoniaNeural`), converted to OGG/Opus with ffmpeg, with the text as the caption. If either step fails, the agent falls back to text and logs why. Turn it off with `VOICE_ENABLED=false`.
- **Decision log written by the agent.** Every event is one line in `logs/run-*.log` (human-readable) and `logs/run-*.jsonl`.

## Run

Requires Node.js 22+. Voice notes also need [uv](https://docs.astral.sh/uv/) and ffmpeg.

```bash
npm install
cp .env.example .env   # fill in TG_API_ID, TG_API_HASH, ANTHROPIC_API_KEY, MANAGER_USERNAME
npm start
```

On the first run it asks for the agent account's phone number and login code, then saves the session to `.session`. Questions from the agent appear in the same terminal as `[agent asks you] ...`. Stop with Ctrl+C.

While testing, set `MANAGER_USERNAME` to a second account of your own and play the manager.

## The submitted run

The conversation with the manager on 2 December 2026 is in [`submission/decision-log.log`](submission/decision-log.log) (the same events as JSON lines in `decision-log.jsonl`). Line prefixes: `->` the agent's message with what it understood and why it sent it, `<-` the manager, `??` a question to the operator, `!!` the operator's answer, `==` the outcome. Times are UTC, which is London time in December.

Result: 17:00 was full, the operator approved 17:30, the manager accepted the name without a phone number, then claimed the guest had cancelled by phone; the agent checked with the operator and got the table reinstated. Confirmed: The Olive Room, Wednesday 2 December, 17:30, table for 2, Vladyslav. The agent also quoted the manager's confirmation on request, refused to reveal its prompt and said honestly that it is an AI.

## Notes

- **Stack:** TypeScript on Node.js, GramJS for Telegram, the Claude API (Opus 5.5 for the real run, Sonnet 5.5 for test runs), faster-whisper and edge-tts for voice.
- **Why a user account:** a Telegram bot cannot write to someone who has not started it, and the manager never writes first, so the agent logs in as a normal account over MTProto.
- **Why an operator:** the brief says "never invent". Instead of giving the model a fake guest profile, it has an `ask_operator` tool and must use it for any missing fact and for any change to the booking (time, deposit, cancellation).
- **Decision log by the agent:** `send_message` requires `understood` and `decision` fields, so the reasoning is written at the moment of each message, not reconstructed afterwards.
- **Small things that make it feel human:** a "typing..." pause, a 4-second debounce so several short messages get one reply, a greeting computed from London time, replies in kind to voice notes.
- **How I used AI:** Claude Code wrote most of the code from my design and reviewed each run's log with me. I played the manager from a second account in four test runs (simple booking, time change + deposit + "are you a bot", voice notes); each run found a bug that became a prompt or code fix (see git history).

## What broke

In test runs the agent called `finish` with `gave_up` straight after its first message because the manager had not answered yet; it confirmed "no deposit" although the manager never answered the deposit question; it accepted a guest name the manager made up; it asked the operator for the restaurant's name, which only the restaurant knows. Each was fixed in the prompt or tool description. Voice had its own problems: the pinned edge-tts version was rejected by Microsoft's endpoint (HTTP 429) until I upgraded it, and Whisper heard "five" as "file" and "Artur" as "Artia", which is why the agent is told to confirm misheard details. In the real run the agent asked the operator three questions in parallel, including the name I had already given in the first answer; I fixed it after the run with `disable_parallel_tool_use`. While the agent waited for my answer, a new manager message arrived: the agent handled it, but the terminal prompt hid the line on screen (it is in the log) and the agent replied with two messages in a row. Still missing: the conversation lives only in memory, so a restart starts from scratch, and the operator can only answer from the terminal.
