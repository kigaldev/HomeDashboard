import "server-only";
import type { DailyEnergyCurvePoint } from "./solarForecast";

export type SolarLiveTelemetry = {
  pvPowerW: number;
  houseLoadW: number;
  batteryPowerW: number; // positivo = cargando, negativo = descargando
  batterySoc: number; // 0..100
  gridPowerW: number; // positivo = importando de red, negativo = exportando a red
  todayGenerationKwh: number;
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

/** Busca recursivamente el primer UUID de planta en cualquier respuesta de GoodWe. */
function findStationUuid(obj: unknown, depth = 0): string | null {
  if (!obj || depth > 5) return null;
  if (typeof obj === "string") return UUID_RE.test(obj) ? obj : null;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = findStationUuid(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof obj === "object") {
    const rec = obj as Record<string, unknown>;
    for (const key of ["powerstation_id", "powerStationId", "stationId", "id"]) {
      const v = rec[key];
      if (typeof v === "string" && UUID_RE.test(v)) return v;
    }
    for (const v of Object.values(rec)) {
      const found = findStationUuid(v, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

type SemsAuth = {
  ok: boolean;
  apiGateway?: string;
  tokenHeader?: string;
  stationId?: string;
  stationIdIsUuid?: boolean;
  discoveryTried?: string[];
  error?: string;
};

async function semsLogin(): Promise<SemsAuth> {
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

  let stationId = configuredStationId;
  const discoveryTried: string[] = [];

  if (!UUID_RE.test(stationId)) {
    const discoveryEndpoints = [
      { path: "PowerStationMonitor/QueryPowerStationMonitorForApp", body: {} },
      { path: "v1/PowerStationMonitor/QueryPowerStationMonitorForApp", body: {} },
      { path: "v2/PowerStationMonitor/QueryPowerStationMonitorForApp", body: { status: "" } },
      {
        path: "v2/PowerStationMonitor/QueryPowerStationMonitor",
        body: { key: "", orderby: "", powerstation_type: "", powerstation_status: "", page_index: 1, page_size: 20 },
      },
      { path: "v2/PowerStation/GetPowerStationByUser", body: { page_index: 1, page_size: 20 } },
      { path: "v3/PowerStation/GetPowerStationByUser", body: { page_index: 1, page_size: 20 } },
      { path: "v1/PowerStation/GetPowerStationByUser", body: { page_index: 1, page_size: 20 } },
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
        if (!listRes.ok) {
          discoveryTried.push(`${ep.path}:HTTP${listRes.status}`);
          continue;
        }
        const listJson = (await listRes.json()) as { code?: number | string; data?: unknown };
        const found = Number(listJson.code) === 0 && listJson.data ? findStationUuid(listJson.data) : null;
        discoveryTried.push(`${ep.path}:code=${listJson.code ?? "?"}:uuid=${Boolean(found)}`);
        if (found) {
          stationId = found;
          break;
        }
      } catch {
        discoveryTried.push(`${ep.path}:err`);
      }
    }
  }

  if (!stationId) {
    return {
      ok: false,
      apiGateway,
      discoveryTried,
      error: "Login SEMS+ correcto, pero no se encontró ningún UUID de planta. Copia el UUID de 36 caracteres desde la URL de semsportal.com en SEMS_STATION_ID.",
    };
  }

  return {
    ok: true,
    apiGateway,
    tokenHeader,
    stationId,
    stationIdIsUuid: UUID_RE.test(stationId),
    discoveryTried,
  };
}

/**
 * Obtiene la curva real de 24h de SEMS+ para una fecha YYYY-MM-DD (PV, Consumo, Batería % SoC, Red).
 */
export async function getSemsDailyCurve(
  dateStr: string,
  existingAuth?: SemsAuth,
): Promise<DailyEnergyCurvePoint[] | null> {
  try {
    const auth = existingAuth ?? (await semsLogin());
    if (!auth.ok || !auth.apiGateway || !auth.tokenHeader || !auth.stationId) return null;

    const res = await fetch(`${auth.apiGateway}v2/Charts/GetChartByPlant`, {
      method: "POST",
      headers: { "content-type": "application/json", Token: auth.tokenHeader },
      body: JSON.stringify({ id: auth.stationId, date: dateStr, range: 2, chartIndexId: "3" }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      code?: number | string;
      data?: {
        lines?: { key?: string; xy?: { x?: string; y?: number }[] }[];
      };
    };
    if (Number(json.code) !== 0 || !Array.isArray(json.data?.lines)) return null;

    // Agrupar por hora (HH:00) para alinear con el gráfico 24h
    const byHour = new Map<string, { pv: number[]; load: number[]; soc: number[]; grid: number[] }>();
    for (const line of json.data.lines) {
      const k = String(line.key || "").toLowerCase();
      const pts = line.xy ?? [];
      for (const pt of pts) {
        const x = String(pt.x || "");
        const hourMatch = x.match(/(\d{2}):\d{2}/);
        if (!hourMatch) continue;
        const hKey = `${hourMatch[1]}:00`;
        const bucket = byHour.get(hKey) ?? { pv: [], load: [], soc: [], grid: [] };
        const val = Number(pt.y ?? 0);
        if (k.includes("pv") || k.includes("pcu")) bucket.pv.push(val);
        else if (k.includes("load") || k.includes("consume")) bucket.load.push(val);
        else if (k.includes("soc")) bucket.soc.push(val);
        else if (k.includes("meter") || k.includes("grid") || k.includes("buy") || k.includes("sell")) bucket.grid.push(val);
        byHour.set(hKey, bucket);
      }
    }

    if (byHour.size === 0) return null;

    const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
    const toKw = (v: number) => (Math.abs(v) > 50 ? v / 1000 : v); // si viene en W, convertir a kW

    const points: DailyEnergyCurvePoint[] = Array.from(byHour.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([hour, b]) => ({
        hour,
        pvKw: Number(Math.max(0, toKw(avg(b.pv))).toFixed(2)),
        loadKw: Number(Math.max(0, toKw(avg(b.load))).toFixed(2)),
        batterySoc: Math.max(0, Math.min(100, Math.round(avg(b.soc)))),
        gridKw: Number(toKw(avg(b.grid)).toFixed(2)),
      }));

    return points.length > 0 ? points : null;
  } catch {
    return null;
  }
}

/**
 * Conector Cloud de lectura para GoodWe SEMS / SEMS+ Portal.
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
        kpi?: { pac?: number; power?: number; eday?: number; month_generation?: number };
        powerflow?: {
          pv?: string | number;
          load?: string | number;
          grid?: string | number;
          gridStatus?: number;
          bettery?: string | number;
          battery?: string | number;
          betteryStatus?: number;
          soc?: number;
          hasEquipment?: boolean;
        } | null;
        inverter?: { invert_full?: { soc?: number; eday?: number; pac?: number; pload?: number } }[];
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
      const hasRealPayload = Boolean(
        candidate.data &&
          (candidate.data.powerflow?.hasEquipment ||
            candidate.data.powerflow?.pv !== undefined ||
            candidate.data.powerflow?.soc !== undefined ||
            (candidate.data.inverter && candidate.data.inverter.length > 0) ||
            candidate.data.info?.stationname),
      );
      if (Number(candidate.code) === 0 && hasRealPayload) {
        break;
      }
    }

    const dataObj = detailJson?.data ?? null;
    const pf = dataObj?.powerflow ?? null;
    const kpi = dataObj?.kpi ?? null;
    const firstInv = dataObj?.inverter?.[0]?.invert_full ?? null;

    const hasRealPayload = Boolean(
      dataObj &&
        (pf?.hasEquipment ||
          pf?.pv !== undefined ||
          pf?.soc !== undefined ||
          firstInv !== null ||
          dataObj.info?.stationname),
    );

    if (!detailJson || Number(detailJson.code) !== 0 || !hasRealPayload) {
      return {
        configured: true,
        data: null,
        error: `Login SEMS+ OK, pero GoodWe devolvió datos vacíos para SEMS_STATION_ID="${auth.stationId}" (¿es el UUID de 36 caracteres de semsportal.com? Ejemplo: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx).`,
      };
    }

    const pvPowerW = parsePowerWatts(pf?.pv ?? firstInv?.pac ?? kpi?.pac);
    const houseLoadW = parsePowerWatts(pf?.load ?? firstInv?.pload);

    const rawGridW = parsePowerWatts(pf?.grid);
    const gridPowerW =
      pf?.gridStatus === 1 ? -Math.abs(rawGridW) : pf?.gridStatus === -1 ? Math.abs(rawGridW) : rawGridW;

    const rawBatW = parsePowerWatts(pf?.bettery ?? pf?.battery);
    const batteryPowerW =
      pf?.betteryStatus === 2 || pf?.betteryStatus === -1
        ? -Math.abs(rawBatW)
        : pf?.betteryStatus === 3 || pf?.betteryStatus === 1
        ? Math.abs(rawBatW)
        : rawBatW;

    const rawSoc = pf?.soc ?? firstInv?.soc ?? 0;
    const batterySoc = Math.max(0, Math.min(100, Number(rawSoc)));
    const todayGenerationKwh = Number(Number(kpi?.eday ?? kpi?.power ?? firstInv?.eday ?? 0).toFixed(2));
    const statusCode = dataObj?.info?.status;
    const inverterStatus = statusCode === 1 ? "En línea" : statusCode === 2 ? "En espera" : "Conectado";

    const todayMadrid = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
    const dailyCurve = (await getSemsDailyCurve(todayMadrid, auth)) ?? undefined;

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
        stationName: dataObj?.info?.stationname,
        updatedAt: new Date().toISOString(),
      },
      dailyCurve,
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

    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
    const res = await fetch(`${auth.apiGateway}v2/PowerStationMonitor/GetPowerStationPowerAndIncomeByDay`, {
      method: "POST",
      headers: { "content-type": "application/json", Token: auth.tokenHeader },
      body: JSON.stringify({ id: auth.stationId, date: today, range: 2 }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, bars: [], error: `SEMS history HTTP ${res.status}` };

    const json = (await res.json()) as {
      code?: number | string;
      data?: { p?: { d?: string; p?: number; c?: number; e?: number }[] };
    };
    const rows = json?.data?.p ?? [];
    if (Number(json.code) !== 0 || rows.length === 0) {
      return { ok: false, bars: [], error: "SEMS+ no devolvió histórico diario" };
    }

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

/** Diagnóstico seguro (sin exponer contraseñas ni tokens) para /api/solar/status. */
export async function getSemsDiagnostics() {
  const configuredStationId = process.env.SEMS_STATION_ID?.trim() || "";
  const auth = await semsLogin();
  const telemetry = await getSemsTelemetry();
  return {
    envConfigured: Boolean(process.env.SEMS_ACCOUNT && process.env.SEMS_PASSWORD),
    stationIdLength: configuredStationId.length,
    stationIdLooksLikeUuid: UUID_RE.test(configuredStationId),
    loginOk: auth.ok,
    apiGateway: auth.apiGateway ?? null,
    resolvedStationIdIsUuid: auth.stationIdIsUuid ?? false,
    discoveryTried: auth.discoveryTried ?? [],
    hasRealTelemetry: Boolean(telemetry.data),
    hasRealDailyCurve: Boolean(telemetry.dailyCurve && telemetry.dailyCurve.length > 0),
    batterySoc: telemetry.data?.batterySoc ?? null,
    pvPowerW: telemetry.data?.pvPowerW ?? null,
    houseLoadW: telemetry.data?.houseLoadW ?? null,
    error: telemetry.error ?? auth.error ?? null,
  };
}
