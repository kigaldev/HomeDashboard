import { NextResponse } from "next/server";
import { askAssistant } from "@/lib/assistant";
import { type ChatMsg } from "@/lib/llm";

export async function POST(req: Request) {
  try {
    const { message, history } = (await req.json()) as { message?: string; history?: ChatMsg[] };
    if (!message || typeof message !== "string") {
      return NextResponse.json({ error: "Missing message" }, { status: 400 });
    }
    const safeMessage = message.trim().slice(0, 4000);
    if (!safeMessage) {
      return NextResponse.json({ error: "Empty message" }, { status: 400 });
    }
    const safeHistory: ChatMsg[] = Array.isArray(history)
      ? history
          .slice(-20)
          .filter(
            (m): m is ChatMsg =>
              Boolean(m) &&
              (m.role === "user" || m.role === "assistant" || m.role === "system") &&
              typeof m.content === "string",
          )
          .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }))
      : [];

    const reply = await askAssistant(safeMessage, safeHistory);
    return NextResponse.json({ reply });
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Error";
    return NextResponse.json({ error: errMsg }, { status: 500 });
  }
}
