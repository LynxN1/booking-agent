import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";
import { logEntry } from "./log.js";
import { askOperator } from "./operator.js";
import { buildSystemPrompt, KICKOFF_MESSAGE } from "./prompt.js";

type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type ContentBlockParam = Anthropic.Beta.Messages.BetaContentBlockParam;
type Tool = Anthropic.Beta.Messages.BetaTool;
type ToolUseBlock = Anthropic.Beta.Messages.BetaToolUseBlock;
type ToolResultBlockParam = Anthropic.Beta.Messages.BetaToolResultBlockParam;

type FinishStatus = "confirmed" | "declined" | "gave_up";

const TOOLS: Tool[] = [
  {
    name: "send_message",
    description: "Send one Telegram message to the restaurant manager.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The exact message text the manager will see." },
        understood: {
          type: "string",
          description: "One sentence: what you understood from the manager's latest message(s).",
        },
        decision: { type: "string", description: "One sentence: why you are sending this message." },
      },
      required: ["text", "understood", "decision"],
      additionalProperties: false,
    },
  },
  {
    name: "ask_operator",
    description:
      "Ask the human operator for a fact you do not have or for approval of a change to the booking. Blocks until they answer.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        question: { type: "string", description: "A short, specific question." },
        reason: { type: "string", description: "Why you need this, e.g. what the manager asked." },
      },
      required: ["question", "reason"],
      additionalProperties: false,
    },
  },
  {
    name: "finish",
    description:
      "Mark the booking task as done once the outcome is clear in the chat. Never call it while you are waiting for the manager's reply: a slow reply is normal. Use gave_up only if the operator tells you to stop.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["confirmed", "declined", "gave_up"] },
        summary: {
          type: "string",
          description: "The final booking (restaurant, date, time, party size, name) or why it failed.",
        },
      },
      required: ["status", "summary"],
      additionalProperties: false,
    },
  },
];

export class BookingAgent {
  private readonly client = new Anthropic();
  private readonly system = buildSystemPrompt(config.booking);
  private readonly messages: MessageParam[] = [];
  // Turns run strictly one after another, even if manager messages arrive mid-turn.
  private queue: Promise<void> = Promise.resolve();
  private status: FinishStatus | null = null;

  constructor(private readonly sendToManager: (text: string) => Promise<void>) {}

  start(): Promise<void> {
    return this.enqueue(KICKOFF_MESSAGE);
  }

  handleManagerMessages(texts: string[]): Promise<void> {
    return this.enqueue(texts.map((text) => `[manager] ${text}`).join("\n"));
  }

  get finishStatus(): FinishStatus | null {
    return this.status;
  }

  private enqueue(userText: string): Promise<void> {
    this.queue = this.queue
      .then(() => this.runTurn(userText))
      .catch((error) => logEntry({ kind: "system", text: `turn failed: ${String(error)}` }));
    return this.queue;
  }

  private async runTurn(userText: string): Promise<void> {
    this.appendUser([{ type: "text", text: userText }]);

    while (true) {
      const response = await this.client.beta.messages.create({
        model: config.model,
        max_tokens: 16000,
        system: this.system,
        tools: TOOLS,
        // One question at a time: parallel ask_operator calls are written before the first answer arrives.
        tool_choice: { type: "auto", disable_parallel_tool_use: true },
        messages: this.messages,
        output_config: { effort: "medium" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });

      // Thinking blocks must go back unchanged, so the whole content is kept.
      if (response.content.length > 0) {
        this.messages.push({ role: "assistant", content: response.content });
      }

      if (response.stop_reason === "refusal") {
        logEntry({ kind: "system", text: "model refused to continue this turn" });
        return;
      }
      if (response.stop_reason !== "tool_use") return;

      const toolUses = response.content.filter((block): block is ToolUseBlock => block.type === "tool_use");
      const results: ToolResultBlockParam[] = [];
      for (const toolUse of toolUses) {
        results.push(await this.runTool(toolUse));
      }
      this.appendUser(results);
    }
  }

  // Consecutive user content (a tool result followed by a new manager message) is merged into one turn.
  private appendUser(content: ContentBlockParam[]): void {
    const last = this.messages.at(-1);
    if (last?.role === "user" && Array.isArray(last.content)) {
      last.content.push(...content);
      return;
    }
    this.messages.push({ role: "user", content });
  }

  private async runTool(toolUse: ToolUseBlock): Promise<ToolResultBlockParam> {
    const input = toolUse.input as Record<string, string>;
    const result = (content: string, isError = false): ToolResultBlockParam => ({
      type: "tool_result",
      tool_use_id: toolUse.id,
      content,
      is_error: isError,
    });

    switch (toolUse.name) {
      case "send_message": {
        await this.sendToManager(input.text);
        logEntry({ kind: "agent", text: input.text, understood: input.understood, decision: input.decision });
        return result("Sent. End your turn now and wait for the manager's reply.");
      }
      case "ask_operator": {
        logEntry({ kind: "operator_question", text: input.question, reason: input.reason });
        const answer = await askOperator(input.question);
        logEntry({ kind: "operator_answer", text: answer });
        return result(answer || "The operator gave no answer. Do not guess; tell the manager you do not have this detail yet.");
      }
      case "finish": {
        this.status = input.status as FinishStatus;
        logEntry({ kind: "finish", status: input.status, summary: input.summary });
        return result("Recorded. Stay quiet unless the manager writes something that needs a reply.");
      }
      default:
        return result(`Unknown tool ${toolUse.name}`, true);
    }
  }
}
