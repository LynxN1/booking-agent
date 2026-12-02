# Booking agent

A Telegram agent that books a table for two at 17:00 today at a London restaurant. It opens the conversation with the manager itself, writes in English with British manners, reacts to whatever the manager says, never invents details, and restates the confirmed booking at the end.

## How it works

```
manager (Telegram) ──> GramJS user client ──> debounce 4 s ──> BookingAgent ──> Claude (tool use)
                                                                     │
                       send_message ──> Telegram (with a short "typing..." pause)
                       ask_operator ──> terminal: the human running the agent answers
                       finish       ──> records the outcome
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

## Decision log format (illustrative)

```
16:02:11 -> agent: Good afternoon! I was hoping to book a table for two this evening at 17:00, if you have anything available? | understood: The manager has not written yet. | decided: Open the conversation and state the request.
16:02:40 <- manager: Hi! Yes we can do that. What name should I put it under?
16:02:45 ?? asked operator: What name should the booking be under? | why: The manager asked for a name and I do not have one.
16:02:58 !! operator: Vladyslav
...
```
