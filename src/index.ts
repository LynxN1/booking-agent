import { BookingAgent } from "./agent.js";
import { config } from "./config.js";
import { logEntry, logPaths } from "./log.js";
import { closeOperator } from "./operator.js";
import {
  connectTelegram,
  type Incoming,
  onMessageFrom,
  readIncoming,
  resolveUser,
  sendVoiceWithCaption,
  sendWithTyping,
} from "./telegram.js";

const telegram = await connectTelegram();
const manager = await resolveUser(telegram, config.managerUsername);
logEntry({ kind: "system", text: `connected; manager is @${manager.username}; model ${config.model}` });

// Answer in kind: if the manager's latest messages included a voice note, the reply is a voice note too.
let replyWithVoice = false;
const agent = new BookingAgent((text) =>
  replyWithVoice ? sendVoiceWithCaption(telegram, manager, text) : sendWithTyping(telegram, manager, text),
);

// Transcribing takes a few seconds, so messages are kept as promises to preserve their order.
let pending: Promise<Incoming>[] = [];
let debounceTimer: NodeJS.Timeout | undefined;

function scheduleReply(): void {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(async () => {
    const taken = pending;
    pending = [];
    const batch = await Promise.all(taken);
    replyWithVoice = batch.some((incoming) => incoming.isVoice);
    void agent.handleManagerMessages(batch.map((incoming) => incoming.text));
  }, config.replyDebounceMs);
}

onMessageFrom(telegram, manager, (message) => {
  const incoming = readIncoming(message).then((result) => {
    logEntry({ kind: "manager", text: result.text });
    return result;
  });
  pending.push(incoming);
  scheduleReply();
});

await agent.start();
console.log(`\nAgent is running. Decision log: ${logPaths.textPath}. Press Ctrl+C to stop.\n`);

process.on("SIGINT", async () => {
  logEntry({ kind: "system", text: `stopped by operator; final status: ${agent.finishStatus ?? "not finished"}` });
  closeOperator();
  await telegram.destroy();
  process.exit(0);
});
