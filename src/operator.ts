import readline from "node:readline/promises";

// The operator is the human running the agent. One terminal prompt serves both the
// Telegram login and the agent's questions, so they never fight over stdin.
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

export function promptLine(question: string): Promise<string> {
  return rl.question(question);
}

export async function askOperator(question: string): Promise<string> {
  const answer = await rl.question(`\n[agent asks you] ${question}\n> `);
  return answer.trim();
}

export function closeOperator(): void {
  rl.close();
}
