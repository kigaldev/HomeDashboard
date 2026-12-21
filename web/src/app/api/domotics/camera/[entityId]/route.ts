import { NextResponse } from "next/server";
import { fetchHaCameraProxyImage } from "@/lib/homeAssistant";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ entityId: string }> },
) {
  const { entityId } = await context.params;
  const decodedId = decodeURIComponent(entityId || "");
  const url = new URL(req.url);
  const refresh = url.searchParams.get("refresh") === "1";

  const result = await fetchHaCameraProxyImage(decodedId, { refresh });
  if (!result.ok || !result.buffer) {
    return NextResponse.json(
      { error: result.error || "No se pudo obtener la imagen de la cámara." },
      { status: result.status },
    );
  }

  return new NextResponse(new Uint8Array(result.buffer), {
    status: 200,
    headers: {
      "Content-Type": result.contentType || "image/jpeg",
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
