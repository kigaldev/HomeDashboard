import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { upsertExternalEvents, setSchoolMenu } from "@/lib/repo";

function safeTokenMatch(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")?.trim();
  const expected = process.env.INGEST_TOKEN?.trim();

  // Validación de seguridad estricta en tiempo constante: rechazar si falta o no coincide
  if (!safeTokenMatch(token, expected)) {
    return NextResponse.json({ error: "Unauthorized: Token inválido o no configurado" }, { status: 401 });
  }

  try {
    const body = await req.json();
    if (body.type === "calendar_events" && Array.isArray(body.events)) {
      await upsertExternalEvents(body.events);
      return NextResponse.json({ success: true, count: body.events.length });
    }
    if (body.type === "school_menu" && body.date && body.lunch) {
      await setSchoolMenu(body.date, body.lunch);
      return NextResponse.json({ success: true });
    }
    return NextResponse.json({ error: "Unknown payload type" }, { status: 400 });
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Error";
    return NextResponse.json({ error: errMsg }, { status: 500 });
  }
}
