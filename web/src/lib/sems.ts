import "server-only";

export type SolarLiveTelemetry = {
  pvPowerW: number;
  houseLoadW: number;
  batteryPowerW: number; // positivo = cargando, negativo = descargando
  batterySoc: number; // 0..100
  gridPowerW: number; // positivo = importando de red, negativo = exportando a red
  todayGenerationKwh: number;
  inverterStatus: string;
  updatedAt: string;
};

export type SemsResult = {
  configured: boolean;
  data: SolarLiveTelemetry | null;
  error: string | null;
};

const CACHE_TTL_MS = 3 * 60 * 1000;
const g = globalThis as unknown as {
  __semsCache?: { at: number; result: SemsResult };
};

const BASE_CLIENT_HEADER = JSON.stringify({
  version: "v2.1.0",
  client: "ios",
  language: "en",
});

function parsePowerWatts(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return Math.round(val);
  if (typeof val === "string") {
    const clean = parseFloat(val.replace(/[^\d.,-]/g, "").replace(",", "."));
    if (!Number.isNaN(clean)) {
      if (val.toLowerCase().includes("kw")) return Math.round(clean * 1000);
      return Math.round(clean);
    }
  }
  return 0;
}

/**
 * Conector Cloud de lectura para GoodWe SEMS / SEMS+ Portal.
 * Requiere SEMS_ACCOUNT, SEMS_PASSWORD y SEMS_STATION_ID en las variables de entorno.
 */
export async function getSemsTelemetry(): Promise<SemsResult> {
  const account = process.env.SEMS_ACCOUNT?.trim();
  const pwd = process.env.SEMS_PASSWORD?.trim();
  const stationId = process.env.SEMS_STATION_ID?.trim();
  const initialBase = (process.env.SEMS_API_BASE?.trim() || "https://www.semsportal.com/api/").replace(/\/+$/, "/");

  if (!account || !pwd || !stationId) {
    return { configured: false, data: null, error: null };
  }

  if (g.__semsCache && Date.now() - g.__semsCache.at < CACHE_TTL_MS) {
    return g.__semsCache.result;
  }

  try {
    // 1. CrossLogin para obtener gateway regional y token
    const loginRes = await fetch(`${initialBase}v1/Common/CrossLogin`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Token: BASE_CLIENT_HEADER,
      },
      body: JSON.stringify({ account, pwd }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });

    if (!loginRes.ok) {
      return { configured: true, data: null, error: `SEMS login HTTP ${loginRes.status}` };
    }

    const loginJson = (await loginRes.json()) as {
      code?: number;
      msg?: string;
      api?: string;
      data?: Record<string, unknown>;
    };

    if (loginJson.code !== 0 || !loginJson.data) {
      return {
        configured: true,
        data: null,
        error: loginJson.msg || "Credenciales de SEMS+ rechazadas",
      };
    }

    const apiGateway = (loginJson.api || initialBase).replace(/\/+$/, "/");
    const tokenHeader = JSON.stringify({
      version: "v2.1.0",
      client: "ios",
      language: "en",
      timestamp: loginJson.data.timestamp ?? Date.now(),
      uid: loginJson.data.uid ?? "",
      token: loginJson.data.token ?? "",
    });

    // 2. Telemetría en vivo de la planta
    const detailRes = await fetch(`${apiGateway}v2/PowerStation/GetMonitorDetailByPowerstationId`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Token: tokenHeader,
      },
      body: JSON.stringify({ powerStationId: stationId }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });

    if (!detailRes.ok) {
      return { configured: true, data: null, error: `SEMS monitor HTTP ${detailRes.status}` };
    }

    const detailJson = (await detailRes.json()) as {
      code?: number;
      msg?: string;
      data?: {
        info?: { status?: number; stationname?: string };
        kpi?: { pac?: number; power?: number; month_generation?: number };
        powerflow?: {
          pv?: string | number;
          pvStatus?: number;
          load?: string | number;
          loadStatus?: number;
          grid?: string | number;
          gridStatus?: number;
          bettery?: string | number;
          battery?: string | number;
          betteryStatus?: number;
          soc?: number;
        };
      };
    };

    if (detailJson.code !== 0 || !detailJson.data) {
      return {
        configured: true,
        data: null,
        error: detailJson.msg || "No se pudo leer la estación en SEMS+",
      };
    }

    const pf = detailJson.data.powerflow ?? {};
    const kpi = detailJson.data.kpi ?? {};
    const pvPowerW = parsePowerWatts(pf.pv ?? kpi.pac);
    const houseLoadW = parsePowerWatts(pf.load);

    // gridStatus: 1 = exportando, -1 = importando (o signo directo según versión SEMS)
    const rawGridW = parsePowerWatts(pf.grid);
    const gridPowerW =
      pf.gridStatus === 1 ? -Math.abs(rawGridW) : pf.gridStatus === -1 ? Math.abs(rawGridW) : rawGridW;

    // betteryStatus: 2 / -1 = descargando, 3 / 1 = cargando
    const rawBatW = parsePowerWatts(pf.bettery ?? pf.battery);
    const batteryPowerW =
      pf.betteryStatus === 2 || pf.betteryStatus === -1
        ? -Math.abs(rawBatW)
        : pf.betteryStatus === 3 || pf.betteryStatus === 1
        ? Math.abs(rawBatW)
        : rawBatW;

    const batterySoc = Math.max(0, Math.min(100, Number(pf.soc ?? 0)));
    const todayGenerationKwh = Number(Number(kpi.power ?? 0).toFixed(2));
    const statusCode = detailJson.data.info?.status;
    const inverterStatus = statusCode === 1 ? "En línea" : statusCode === 2 ? "En espera" : "Conectado";

    const result: SemsResult = {
      configured: true,
      data: {
        pvPowerW,
        houseLoadW,
        batteryPowerW,
        batterySoc,
        gridPowerW,
        todayGenerationKwh,
        inverterStatus,
        updatedAt: new Date().toISOString(),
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
