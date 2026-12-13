import "server-only";
import crypto from "node:crypto";
import type { DailyEnergyCurvePoint } from "./solarForecast";

export type SolarLiveTelemetry = {
  pvPowerW: number;
  houseLoadW: number;
  batteryPowerW: number; // positivo = cargando, negativo = descargando
  batterySoc: number; // 0..100
  gridPowerW: number; // positivo = importando de red, negativo = exportando a red
  todayGenerationKwh: number;
  todayChargeKwh?: number;
  todayDischargeKwh?: number;
  inverterStatus: string;
  stationName?: string;
  updatedAt: string;
};

export type SemsResult = {
  configured: boolean;
  data: SolarLiveTelemetry | null;
  dailyCurve?: DailyEnergyCurvePoint[];
  error: string | null;
};

export type SolarHistoryRange = "today" | "yesterday" | "7d" | "15d";

export type SemsMultiDayBar = {
  date: string;
  label: string;
  generationKwh: number;
  loadKwh: number;
  exportKwh: number;
  cloudCover?: number;
};

const SEMSPLUS_BASE = "https://semsplus.goodwe.com/web/sems";
const CACHE_TTL_MS = 2 * 60 * 1000;
const g = globalThis as unknown as {
  __semsCache?: { at: number; result: SemsResult };
};

type SemsPlusStation = {
  id: string;
  name?: string;
  status?: number | string;
  installedPower?: number;
  productionToday?: number;
  proCharStatsToday?: number;
  proDischarStatsToday?: number;
  pSystem?: number;
};

type SemsPlusSession = {
  ok: boolean;
  tokenHeader?: string;
  region?: string;
  station?: SemsPlusStation;
  error?: string;
};

function encodeSemsPlusPassword(plain: string): string {
  const md5Hex = crypto.createHash("md5").update(plain).digest("hex");
  return Buffer.from(md5Hex).toString("base64");
}

async function semsPlusLoginAndDiscover(): Promise<SemsPlusSession> {
  const account = process.env.SEMS_ACCOUNT?.trim();
  const pwd = process.env.SEMS_PASSWORD?.trim();
  const configuredStationId = process.env.SEMS_STATION_ID?.trim() || "";

  if (!account || !pwd) {
    return { ok: false, error: "Falta SEMS_ACCOUNT o SEMS_PASSWORD" };
  }

  // 1. Login en SEMS+ (semsplus.goodwe.com) con pwd = base64(md5_hex(pwd))
  const loginRes = await fetch(`${SEMSPLUS_BASE}/sems-user/api/v1/auth/cross-login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Accept: "application/json, */*;q=0.5",
      token: JSON.stringify({ version: "v2.1.0", client: "web", language: "en" }),
    },
    body: JSON.stringify({
      account,
      pwd: encodeSemsPlusPassword(pwd),
      isChinese: false,
      agreement: 1,
      isLocal: true,
    }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });

  if (!loginRes.ok) {
    return { ok: false, error: `SEMS+ login HTTP ${loginRes.status}` };
  }

  const loginJson = (await loginRes.json()) as {
    code?: string | number;
    description?: string;
    errorMsg?: string;
    data?: Record<string, unknown>;
  };

  if (loginJson.code !== "00000" || !loginJson.data) {
    return {
      ok: false,
      error: `${loginJson.errorMsg || loginJson.description || "Credenciales de SEMS+ rechazadas"} (código ${loginJson.code ?? "?"})`,
    };
  }

  const tokenHeader = JSON.stringify(loginJson.data);
  const region = typeof loginJson.data.region === "string" ? loginJson.data.region : "eu";

  // 2. Autodescubrimiento de planta en SEMS+ (encuentra el UUID real aunque SEMS_STATION_ID sea el nombre o esté vacío)
  const pageRes = await fetch(`${SEMSPLUS_BASE}/sems-plant/api/stations/page`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Accept: "application/json, */*;q=0.5",
      token: tokenHeader,
    },
    body: JSON.stringify({ pageNum: 1, pageSize: 20 }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });

  if (!pageRes.ok) {
    return { ok: false, error: `SEMS+ stations HTTP ${pageRes.status}` };
  }

  const pageJson = (await pageRes.json()) as {
    code?: string | number;
    description?: string;
    errorMsg?: string;
    data?: { dataList?: SemsPlusStation[] };
  };

  const list = pageJson?.data?.dataList ?? [];
  if (pageJson.code !== "00000" || list.length === 0) {
    return {
      ok: false,
      tokenHeader,
      region,
      error: pageJson.errorMsg || "No se encontró ninguna planta en tu cuenta SEMS+",
    };
  }

  const station =
    list.find(
      (s) =>
        configuredStationId &&
        (s.id.toLowerCase() === configuredStationId.toLowerCase() ||
          (s.name || "").toLowerCase() === configuredStationId.toLowerCase()),
    ) ?? list[0];

  return { ok: true, tokenHeader, region, station };
}

/**
 * Conector Cloud oficial-compatible para GoodWe SEMS+ (semsplus.goodwe.com).
 * Devuelve telemetría real en vivo (PV, consumo casa, % batería, flujo de red y kWh hoy).
 */
export async function getSemsTelemetry(): Promise<SemsResult> {
  const account = process.env.SEMS_ACCOUNT?.trim();
  const pwd = process.env.SEMS_PASSWORD?.trim();

  if (!account || !pwd) {
    return { configured: false, data: null, error: null };
  }

  if (g.__semsCache && Date.now() - g.__semsCache.at < CACHE_TTL_MS) {
    return g.__semsCache.result;
  }

  try {
    const session = await semsPlusLoginAndDiscover();
    if (!session.ok || !session.tokenHeader || !session.station) {
      return { configured: true, data: null, error: session.error || "Error autenticando en SEMS+" };
    }

    const station = session.station;
    const flowRes = await fetch(
      `${SEMSPLUS_BASE}/sems-plant/api/stations/flow?stationId=${encodeURIComponent(station.id)}`,
      {
        method: "GET",
        headers: {
          "content-type": "application/json",
          Accept: "application/json, */*;q=0.5",
          token: session.tokenHeader,
        },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      },
    );

    if (!flowRes.ok) {
      return { configured: true, data: null, error: `SEMS+ flow HTTP ${flowRes.status}` };
    }

    const flowJson = (await flowRes.json()) as {
      code?: string | number;
      errorMsg?: string;
      description?: string;
      data?: {
        id?: string;
        name?: string;
        status?: string | number;
        flows?: {
          pSystem?: string[];
          pBat?: string[];
          pGrid?: string[];
        };
        pSystem?: number; // kW PV
        pAc?: number;
        pBat?: number; // kW Batería
        pGrid?: number; // kW Red
        soc?: number; // % Batería
        pConsum?: number; // kW Consumo Casa
        refreshTime?: string;
      };
    };

    if (flowJson.code !== "00000" || !flowJson.data) {
      return {
        configured: true,
        data: null,
        error: flowJson.errorMsg || flowJson.description || "SEMS+ no devolvió datos de flujo",
      };
    }

    const d = flowJson.data;
    const flows = d.flows ?? {};

    const pvPowerW = Math.round(Math.max(0, Number(d.pSystem ?? station.pSystem ?? 0)) * 1000);
    const houseLoadW = Math.round(Math.max(0, Number(d.pConsum ?? 0)) * 1000);

    // Dirección de batería: si flows.pBat envía a pConsum/pGrid => descargando (-); si pSystem/pGrid envía a pBat => cargando (+)
    const rawBatW = Math.round(Math.abs(Number(d.pBat ?? 0)) * 1000);
    const isBatDischarging =
      Array.isArray(flows.pBat) && (flows.pBat.includes("pConsum") || flows.pBat.includes("pGrid"));
    const isBatCharging =
      (Array.isArray(flows.pSystem) && flows.pSystem.includes("pBat")) ||
      (Array.isArray(flows.pGrid) && flows.pGrid.includes("pBat"));
    const batteryPowerW = isBatDischarging ? -rawBatW : isBatCharging ? rawBatW : Number(d.pBat ?? 0) >= 0 ? -rawBatW : rawBatW;

    // Dirección de red: positivo = importando de red, negativo = exportando excedentes
    const rawGridW = Math.round(Math.abs(Number(d.pGrid ?? 0)) * 1000);
    const isGridImporting =
      Array.isArray(flows.pGrid) && (flows.pGrid.includes("pConsum") || flows.pGrid.includes("pBat"));
    const isGridExporting =
      (Array.isArray(flows.pSystem) && flows.pSystem.includes("pGrid")) ||
      (Array.isArray(flows.pBat) && flows.pBat.includes("pGrid"));
    const gridPowerW = isGridImporting ? rawGridW : isGridExporting ? -rawGridW : Math.round(-Number(d.pGrid ?? 0) * 1000);

    const batterySoc = Math.max(0, Math.min(100, Math.round(Number(d.soc ?? 0))));
    const todayGenerationKwh = Number(Number(station.productionToday ?? 0).toFixed(2));
    const statusVal = String(d.status ?? station.status ?? "1");
    const inverterStatus = statusVal === "1" ? "En línea" : statusVal === "2" ? "En espera" : "Conectado";

    const result: SemsResult = {
      configured: true,
      data: {
        pvPowerW,
        houseLoadW,
        batteryPowerW,
        batterySoc,
        gridPowerW,
        todayGenerationKwh,
        todayChargeKwh: typeof station.proCharStatsToday === "number" ? Number(station.proCharStatsToday.toFixed(2)) : undefined,
        todayDischargeKwh: typeof station.proDischarStatsToday === "number" ? Number(station.proDischarStatsToday.toFixed(2)) : undefined,
        inverterStatus,
        stationName: d.name || station.name,
        updatedAt: d.refreshTime || new Date().toISOString(),
      },
      error: null,
    };

    g.__semsCache = { at: Date.now(), result };
    return result;
  } catch (err) {
    return {
      configured: true,
      data: null,
      error: err instanceof Error ? err.message : "Error conectando con SEMS+",
    };
  }
}

export async function getSemsDailyCurve(_dateStr: string): Promise<DailyEnergyCurvePoint[] | null> {
  return null;
}

export async function getSemsDailyBars(_daysCount: 7 | 15): Promise<{
  ok: boolean;
  bars: SemsMultiDayBar[];
  error: string | null;
}> {
  return { ok: false, bars: [], error: null };
}

/** Diagnóstico seguro (sin exponer contraseñas ni tokens) para /api/solar/status. */
export async function getSemsDiagnostics() {
  const session = await semsPlusLoginAndDiscover();
  const telemetry = await getSemsTelemetry();
  return {
    platform: "semsplus.goodwe.com",
    envConfigured: Boolean(process.env.SEMS_ACCOUNT && process.env.SEMS_PASSWORD),
    loginOk: session.ok,
    region: session.region ?? null,
    stationName: session.station?.name ?? null,
    stationUuid: session.station?.id ?? null,
    hasRealTelemetry: Boolean(telemetry.data),
    batterySoc: telemetry.data?.batterySoc ?? null,
    pvPowerW: telemetry.data?.pvPowerW ?? null,
    houseLoadW: telemetry.data?.houseLoadW ?? null,
    gridPowerW: telemetry.data?.gridPowerW ?? null,
    todayGenerationKwh: telemetry.data?.todayGenerationKwh ?? null,
    updatedAt: telemetry.data?.updatedAt ?? null,
    error: telemetry.error ?? session.error ?? null,
  };
}
