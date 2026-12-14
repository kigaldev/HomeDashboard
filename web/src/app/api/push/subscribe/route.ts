import { NextResponse } from "next/server";
import { isValidSubscription, savePushSubscription, removePushSubscription } from "@/lib/push";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { subscription?: unknown } | null;
  if (!isValidSubscription(body?.subscription)) {
    return NextResponse.json({ ok: false, error: "Suscripción no válida" }, { status: 400 });
  }
  await savePushSubscription(body!.subscription as never, req.headers.get("user-agent"));
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
  if (!body?.endpoint || typeof body.endpoint !== "string") {
    return NextResponse.json({ ok: false, error: "Falta endpoint" }, { status: 400 });
  }
  await removePushSubscription(body.endpoint);
  return NextResponse.json({ ok: true });
}
