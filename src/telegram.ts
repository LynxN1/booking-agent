import fs from "node:fs";
import { Api, TelegramClient } from "telegram";
import { CustomFile } from "telegram/client/uploads.js";
import { NewMessage, type NewMessageEvent } from "telegram/events/index.js";
import { LogLevel } from "telegram/extensions/Logger.js";
import { StringSession } from "telegram/sessions/index.js";
import { config } from "./config.js";
import { logEntry } from "./log.js";
import { promptLine } from "./operator.js";
import { synthesize, transcribe } from "./voice.js";

// A bot cannot message a person first, and the manager never writes first,
// so the agent runs as a regular user account over MTProto.
export async function connectTelegram(): Promise<TelegramClient> {
  const { apiId, apiHash, sessionFile } = config.telegram;
  const savedSession = fs.existsSync(sessionFile) ? fs.readFileSync(sessionFile, "utf8").trim() : "";

  const client = new TelegramClient(new StringSession(savedSession), apiId, apiHash, {
    connectionRetries: 5,
  });
  client.setLogLevel(LogLevel.ERROR);

  await client.start({
    phoneNumber: () => promptLine("Phone number of the agent's Telegram account: "),
    phoneCode: () => promptLine("Login code from Telegram: "),
    password: () => promptLine("2FA password (leave empty if none): "),
    onError: (error) => console.error("Telegram login error:", error),
  });

  fs.writeFileSync(sessionFile, String(client.session.save()), { mode: 0o600 });
  return client;
}

export async function resolveUser(client: TelegramClient, username: string): Promise<Api.User> {
  const entity = await client.getEntity(username);
  if (!(entity instanceof Api.User)) throw new Error(`${username} is not a user account`);
  return entity;
}

export type Incoming = { text: string; isVoice: boolean };

export async function readIncoming(message: Api.Message): Promise<Incoming> {
  if (message.voice) return { text: await describeVoice(message), isVoice: true };
  return { text: describeNonVoice(message), isVoice: false };
}

const UNHEARD_VOICE = "[voice message: the agent could not listen to it]";

async function describeVoice(message: Api.Message): Promise<string> {
  if (!config.voice.enabled) return UNHEARD_VOICE;
  try {
    const audio = await message.downloadMedia();
    if (!Buffer.isBuffer(audio)) return UNHEARD_VOICE;
    const transcript = await transcribe(audio);
    return transcript ? `[voice message, transcribed] ${transcript}` : UNHEARD_VOICE;
  } catch (error) {
    logEntry({ kind: "system", text: `speech-to-text failed: ${String(error)}` });
    return UNHEARD_VOICE;
  }
}

function describeNonVoice(message: Api.Message): string {
  if (message.message) return message.message;
  if (message.media) return "[non-text message: photo, sticker or file]";
  return "[empty message]";
}

export function onMessageFrom(
  client: TelegramClient,
  user: Api.User,
  handler: (message: Api.Message) => void,
): void {
  const userId = user.id.toString();
  client.addEventHandler((event: NewMessageEvent) => {
    const message = event.message;
    if (!event.isPrivate || message.out) return;
    if (message.senderId?.toString() !== userId) return;
    handler(message);
  }, new NewMessage({ incoming: true }));
}

const TYPING_MS_PER_CHAR = 35;
const MAX_TYPING_MS = 4000;

// A short "typing..." pause makes the chat feel like a person rather than an instant wall of text.
export async function sendWithTyping(client: TelegramClient, user: Api.User, text: string): Promise<void> {
  await client.invoke(
    new Api.messages.SetTyping({ peer: user, action: new Api.SendMessageTypingAction() }),
  );
  const typingMs = Math.min(text.length * TYPING_MS_PER_CHAR, MAX_TYPING_MS);
  await new Promise((resolve) => setTimeout(resolve, typingMs));
  await client.sendMessage(user, { message: text });
}

// The text goes along as the caption, so the reply is never lost if the audio does not play.
export async function sendVoiceWithCaption(client: TelegramClient, user: Api.User, text: string): Promise<void> {
  let note;
  try {
    note = await synthesize(text);
  } catch (error) {
    logEntry({ kind: "system", text: `text-to-speech failed, sending text instead: ${String(error)}` });
    return sendWithTyping(client, user, text);
  }
  await client.invoke(
    new Api.messages.SetTyping({ peer: user, action: new Api.SendMessageRecordAudioAction() }),
  );
  await client.sendFile(user, {
    file: new CustomFile("reply.ogg", note.audio.length, "", note.audio),
    caption: text,
    voiceNote: true,
    attributes: [new Api.DocumentAttributeAudio({ voice: true, duration: note.durationSec })],
  });
}
