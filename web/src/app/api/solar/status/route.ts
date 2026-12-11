import { NextResponse } from "next/server";
import { getSemsDiagnostics } from "@/lib/sems";
import { getOctopusSnapshot } from "@/lib/octopus";
import { getHomeAssistantSnapshot } from "@/lib/homeAssistant";
import { getSolarForecast } from "@/lib/solarForecast";

export const dynamic = "force-dynamic";

export async function GET() {
  const [sems, octopus, ha, forecast] = await Promise.all([
    getSemsDiagnostics().catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
    getOctopusSnapshot().catch((e) => ({ configured: false, data: null, error: String(e) })),
    getHomeAssistantSnapshot().catch((e) => ({ configured: false, connected: false, error: String(e) })),
    getSolarForecast().catch(() => null),
  ]);

  return NextResponse.json({
    timestamp: new Date().toISOString(),
    sems,
    octopus: {
      configured: octopus.configured,
      connected: Boolean(octopus.data),
      solarWalletEur: octopus.data?.solarWalletEur ?? null,
      error: octopus.error,
    },
    homeAssistant: {
      configured: ha.configured,
      connected: ha.connected,
      error: ha.error,
    },
    openMeteoForecast: {
      ok: Boolean(forecast),
      todayTotalKwh: forecast?.todayTotalKwh ?? null,
      tomorrowTotalKwh: forecast?.tomorrowTotalKwh ?? null,
    },
  });
}
