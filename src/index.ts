import { BookingAgent } from "./agent.js";
import { config } from "./config.js";
import { logEntry, logPaths } from "./log.js";
import { closeOperator } from "./operator.js";
import { connectTelegram, describeIncoming, onMessageFrom, resolveUser, sendWithTyping } from "./telegram.js";

const telegram = await connectTelegram();
const manager = await resolveUser(telegram, config.managerUsername);
logEntry({ kind: "system", text: `connected; manager is @${manager.username}; model ${config.model}` });

const agent = new BookingAgent((text) => sendWithTyping(telegram, manager, text));

let pending: string[] = [];
let debounceTimer: NodeJS.Timeout | undefined;

onMessageFrom(telegram, manager, (message) => {
  const text = describeIncoming(message);
  logEntry({ kind: "manager", text });
  pending.push(text);
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    const batch = pending;
    pending = [];
    void agent.handleManagerMessages(batch);
  }, config.replyDebounceMs);
});

await agent.start();
console.log(`\nAgent is running. Decision log: ${logPaths.textPath}. Press Ctrl+C to stop.\n`);

process.on("SIGINT", async () => {
  logEntry({ kind: "system", text: `stopped by operator; final status: ${agent.finishStatus ?? "not finished"}` });
  closeOperator();
  await telegram.destroy();
  process.exit(0);
});
