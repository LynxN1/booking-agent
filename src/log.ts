import fs from "node:fs";

type LogEntry =
  | { kind: "manager"; text: string }
  | { kind: "agent"; text: string; understood: string; decision: string }
  | { kind: "operator_question"; text: string; reason: string }
  | { kind: "operator_answer"; text: string }
  | { kind: "finish"; status: string; summary: string }
  | { kind: "system"; text: string };

const LOG_DIR = "logs";
fs.mkdirSync(LOG_DIR, { recursive: true });

const runId = new Date().toISOString().replace(/[:.]/g, "-");
const jsonlPath = `${LOG_DIR}/run-${runId}.jsonl`;
const textPath = `${LOG_DIR}/run-${runId}.log`;

// One line per event: the JSONL is for machines, the .log is the human-readable decision log.
export function logEntry(entry: LogEntry): void {
  const time = new Date().toISOString();
  fs.appendFileSync(jsonlPath, JSON.stringify({ time, ...entry }) + "\n");
  const line = `${time.slice(11, 19)} ${formatLine(entry)}`;
  fs.appendFileSync(textPath, line + "\n");
  console.log(line);
}

function formatLine(entry: LogEntry): string {
  switch (entry.kind) {
    case "manager":
      return `<- manager: ${entry.text}`;
    case "agent":
      return `-> agent: ${entry.text} | understood: ${entry.understood} | decided: ${entry.decision}`;
    case "operator_question":
      return `?? asked operator: ${entry.text} | why: ${entry.reason}`;
    case "operator_answer":
      return `!! operator: ${entry.text || "(no answer)"}`;
    case "finish":
      return `== finished (${entry.status}): ${entry.summary}`;
    case "system":
      return `.. ${entry.text}`;
  }
}

export const logPaths = { jsonlPath, textPath };
