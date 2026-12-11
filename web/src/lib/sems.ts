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

export type SolarHistoryRange = "today" | "yesterday" | "7d" | "15d";

export type SemsMultiDayBar = {
  date: string;
  label: string;
  generationKwh: number;
  loadKwh: number;
  exportKwh: number;
  cloudCover?: number;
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function semsLogin(): Promise<{
  ok: boolean;
  apiGateway?: string;
  tokenHeader?: string;
  stationId?: string;
  error?: string;
}> {
  const account = process.env.SEMS_ACCOUNT?.trim();
  const pwd = process.env.SEMS_PASSWORD?.trim();
  const configuredStationId = process.env.SEMS_STATION_ID?.trim() || "";
  const initialBase = (process.env.SEMS_API_BASE?.trim() || "https://www.semsportal.com/api/").replace(/\/+$/, "/");

  if (!account || !pwd) {
    return { ok: false, error: "Falta SEMS_ACCOUNT o SEMS_PASSWORD" };
  }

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
    return { ok: false, error: `SEMS login HTTP ${loginRes.status}` };
  }

  const loginJson = (await loginRes.json()) as {
    code?: number | string;
    msg?: string;
    api?: string;
    data?: Record<string, unknown>;
  };

  if (Number(loginJson.code) !== 0 || !loginJson.data) {
    return {
      ok: false,
      error: `${loginJson.msg || "Credenciales de SEMS+ rechazadas"} (código ${loginJson.code ?? "?"})`,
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

  // Auto-descubrir el powerStationId GUID real si el configurado está vacío o no es un UUID de 36 caracteres
  let stationId = configuredStationId;
  if (!UUID_RE.test(stationId)) {
    const discoveryEndpoints = [
      { path: "v2/PowerStation/GetPowerStationByUser", body: { page_index: 1, page_size: 20 } },
      { path: "v3/PowerStation/GetPowerStationByUser", body: { page_index: 1, page_size: 20 } },
      { path: "v1/PowerStation/GetPowerStationByUser", body: { page_index: 1, page_size: 20 } },
      { path: "v2/PowerStationMonitor/QueryPowerStationMonitorForApp", body: { page_index: 1, page_size: 20 } },
    ];
    for (const ep of discoveryEndpoints) {
      try {
        const listRes = await fetch(`${apiGateway}${ep.path}`, {
          method: "POST",
          headers: { "content-type": "application/json", Token: tokenHeader },
          body: JSON.stringify(ep.body),
          signal: AbortSignal.timeout(8000),
          cache: "no-store",
        });
        if (!listRes.ok) continue;
        const listJson = (await listRes.json()) as {
          code?: number | string;
          data?:
            | { list?: { id?: string; powerstation_id?: string }[]; powerstation_id?: string }
            | { id?: string; powerstation_id?: string }[];
        };
        if (Number(listJson.code) !== 0 || !listJson.data) continue;
        const arr = Array.isArray(listJson.data) ? listJson.data : listJson.data.list ?? [];
        const found =
          arr[0]?.powerstation_id ||
          arr[0]?.id ||
          (!Array.isArray(listJson.data) ? listJson.data.powerstation_id : undefined);
        if (found && UUID_RE.test(found)) {
          stationId = found;
          break;
        }
      } catch {
        // probar siguiente endpoint
      }
    }
  }

  if (!stationId) {
    return { ok: false, error: "No se encontró ninguna planta asociada a tu cuenta SEMS+" };
  }

  return { ok: true, apiGateway, tokenHeader, stationId };
}

/**
 * Conector Cloud de lectura para GoodWe SEMS / SEMS+ Portal.
 * Requiere SEMS_ACCOUNT y SEMS_PASSWORD (SEMS_STATION_ID se autodescubre si no es un UUID).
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
    const auth = await semsLogin();
    if (!auth.ok || !auth.apiGateway || !auth.tokenHeader || !auth.stationId) {
      return { configured: true, data: null, error: auth.error || "Error autenticando en SEMS+" };
    }

    type DetailPayload = {
      code?: number | string;
      msg?: string;
      data?: {
        info?: { status?: number; stationname?: string };
        kpi?: { pac?: number; power?: number; month_generation?: number };
        powerflow?: {
          pv?: string | number;
          load?: string | number;
          grid?: string | number;
          gridStatus?: number;
          bettery?: string | number;
          battery?: string | number;
          betteryStatus?: number;
          soc?: number;
        };
        inverter?: { invert_full?: { soc?: number } }[];
      } | null;
    };

    let detailJson: DetailPayload | null = null;
    for (const ver of ["v2", "v3"]) {
      const detailRes = await fetch(`${auth.apiGateway}${ver}/PowerStation/GetMonitorDetailByPowerstationId`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Token: auth.tokenHeader,
        },
        body: JSON.stringify({ powerStationId: auth.stationId }),
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });

      if (!detailRes.ok) {
        if (ver === "v3") {
          return { configured: true, data: null, error: `SEMS monitor HTTP ${detailRes.status}` };
        }
        continue;
      }

      const candidate = (await detailRes.json()) as DetailPayload;
      detailJson = candidate;
      if (Number(candidate.code) === 0 && candidate.data) {
        break;
      }
    }

    if (!detailJson || Number(detailJson.code) !== 0 || !detailJson.data) {
      const okCodeButEmpty = detailJson && Number(detailJson.code) === 0 && !detailJson.data;
      return {
        configured: true,
        data: null,
        error: okCodeButEmpty
          ? `Login SEMS+ correcto, pero la estación "${auth.stationId}" no devolvió datos. Verifica el UUID de 36 caracteres en semsportal.com o deja SEMS_STATION_ID vacío.`
          : detailJson?.msg || "No se pudo leer la estación en SEMS+",
      };
    }

    const pf = detailJson.data.powerflow ?? {};
    const kpi = detailJson.data.kpi ?? {};
    const pvPowerW = parsePowerWatts(pf.pv ?? kpi.pac);
    const houseLoadW = parsePowerWatts(pf.load);

    const rawGridW = parsePowerWatts(pf.grid);
    const gridPowerW =
      pf.gridStatus === 1 ? -Math.abs(rawGridW) : pf.gridStatus === -1 ? Math.abs(rawGridW) : rawGridW;

    const rawBatW = parsePowerWatts(pf.bettery ?? pf.battery);
    const batteryPowerW =
      pf.betteryStatus === 2 || pf.betteryStatus === -1
        ? -Math.abs(rawBatW)
        : pf.betteryStatus === 3 || pf.betteryStatus === 1
        ? Math.abs(rawBatW)
        : rawBatW;

    const rawSoc = pf.soc ?? detailJson.data.inverter?.[0]?.invert_full?.soc ?? 0;
    const batterySoc = Math.max(0, Math.min(100, Number(rawSoc)));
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

/**
 * Obtiene histórico real de generación diaria desde SEMS+ (7 o 15 días) cuando el login es válido.
 */
export async function getSemsDailyBars(daysCount: 7 | 15): Promise<{
  ok: boolean;
  bars: SemsMultiDayBar[];
  error: string | null;
}> {
  try {
    const auth = await semsLogin();
    if (!auth.ok || !auth.apiGateway || !auth.tokenHeader || !auth.stationId) {
      return { ok: false, bars: [], error: auth.error || "SEMS+ no autenticado" };
    }

    const today = new Date().toISOString().slice(0, 10);
    const res = await fetch(`${auth.apiGateway}v2/PowerStationMonitor/GetPowerStationPowerAndIncomeByDay`, {
      method: "POST",
      headers: { "content-type": "application/json", Token: auth.tokenHeader },
      body: JSON.stringify({ id: auth.stationId, date: today, range: 2 }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, bars: [], error: `SEMS history HTTP ${res.status}` };

    const json = (await res.json()) as {
      code?: number;
      data?: { p?: { d?: string; p?: number; c?: number; e?: number }[] };
    };
    const rows = json?.data?.p ?? [];
    if (rows.length === 0) return { ok: false, bars: [], error: "SEMS+ no devolvió histórico diario" };

    const bars: SemsMultiDayBar[] = rows.slice(-daysCount).map((r) => {
      const dateStr = String(r.d || "");
      const label = dateStr.length >= 10 ? `${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}` : dateStr;
      return {
        date: dateStr,
        label,
        generationKwh: Number(Number(r.p ?? 0).toFixed(2)),
        loadKwh: Number(Number(r.c ?? 0).toFixed(2)),
        exportKwh: Number(Number(r.e ?? 0).toFixed(2)),
      };
    });

    return { ok: true, bars, error: null };
  } catch (err) {
    return {
      ok: false,
      bars: [],
      error: err instanceof Error ? err.message : "Error leyendo histórico SEMS+",
    };
  }
}
