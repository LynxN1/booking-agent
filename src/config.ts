import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name} in .env (see .env.example)`);
  return value;
}

function optional(name: string): string | null {
  return process.env[name]?.trim() || null;
}

export const config = {
  telegram: {
    apiId: Number(required("TG_API_ID")),
    apiHash: required("TG_API_HASH"),
    sessionFile: process.env.TG_SESSION_FILE ?? ".session",
  },
  managerUsername: required("MANAGER_USERNAME"),
  model: process.env.MODEL ?? "claude-opus-5-5",
  // Facts the agent may use. Anything else it has to ask the operator for.
  booking: {
    city: "London",
    timeZone: "Europe/London",
    time: "17:00",
    partySize: 2,
    guestName: optional("GUEST_NAME"),
    guestPhone: optional("GUEST_PHONE"),
    restaurantName: optional("RESTAURANT_NAME"),
  },
  // Star task: understand the manager's voice notes and answer a voice note with a voice note.
  voice: {
    enabled: process.env.VOICE_ENABLED === "true",
    ttsVoice: "en-GB-SoniaNeural",
  },
  // Managers often split one thought into several messages; wait for a pause before replying.
  replyDebounceMs: 4000,
};

export type BookingFacts = typeof config.booking;
