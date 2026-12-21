import "server-only";
import crypto from "node:crypto";
import { getSetting, setSetting } from "./repo";
import type { DailyEnergyCurvePoint } from "./solarForecast";
import { getEffectiveConnectionsConfig } from "./connectionsConfig";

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

const SEMSPLUS_LOGIN_URLS = [
  "https://semsplus.goodwe.com/web/sems/sems-user/api/v1/auth/cross-login",
  "https://eu-semsplus.goodwe.com/web/sems/sems-user/api/v1/auth/cross-login",
];

const REGIONAL_ORIGINS: Record<string, string> = {
  eu: "https://eu-gateway.semsportal.com",
  us: "https://us-semsplus.goodwe.com",
  au: "https://au-semsplus.goodwe.com",
  hk: "https://hk-semsplus.goodwe.com",
  cn: "https://cn-semsplus.goodwe.com",
};

const SEMS_SESSION_SETTING_KEY = "sems_plus_session_v2";
const CACHE_TTL_MS = 2 * 60 * 1000;
const SESSION_TTL_MS = 6 * 60 * 60 * 1000; // 6h reutilizando token regional en DB
const ERROR_COOLDOWN_MS = 90 * 1000;

type SemsTokenObject = {
  uid?: string;
  timestamp?: string | number;
  token?: string;
  client?: string;
  version?: string;
  language?: string;
  api?: string;
  region?: string;
  [key: string]: unknown;
};

type SemsDiagMeta = {
  sessionSource: "memory" | "db" | "fresh_login" | "none";
  region: string | null;
  apiOrigin: string | null;
  stationName: string | null;
  stationUuid: string | null;
  errorCode: string | null;
  translationCode: string | null;
};

const g = globalThis as unknown as {
  __semsCache?: { at: number; result: SemsResult; meta: SemsDiagMeta };
  __semsErrorCooldown?: { at: number; result: SemsResult; meta: SemsDiagMeta };
};

export function invalidateSemsCache() {
  g.__semsCache = undefined;
  g.__semsErrorCooldown = undefined;
}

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

type CachedSemsSession = {
  at: number;
  credFingerprint: string;
  apiOrigin: string;
  tokenObj: SemsTokenObject;
  region: string;
  station: SemsPlusStation;
};

type SemsPlusSession = {
  ok: boolean;
  source?: "db" | "fresh_login";
  apiOrigin?: string;
  tokenObj?: SemsTokenObject;
  region?: string;
  station?: SemsPlusStation;
  error?: string;
  errorCode?: string | null;
  translationCode?: string | null;
};

function md5Hex(input: string): string {
  return crypto.createHash("md5").update(input).digest("hex");
}

function toBase64(input: string): string {
  return Buffer.from(input).toString("base64");
}

function encodeSemsPlusPassword(plain: string): string {
  return toBase64(md5Hex(plain));
}

function buildSemsHeaders(tokenObj: SemsTokenObject): Record<string, string> {
  const normalizedTokenObj: SemsTokenObject = {
    ...tokenObj,
    language: "en",
  };
  const tokenStr = JSON.stringify(normalizedTokenObj);
  const nowMs = Date.now();
  const uid = typeof normalizedTokenObj.uid === "string" ? normalizedTokenObj.uid : "";
  const tok = typeof normalizedTokenObj.token === "string" ? normalizedTokenObj.token : "";
  const signature = toBase64(`${md5Hex(`${nowMs}@${uid}@${tok}`)}@${nowMs}`);

  return {
    "content-type": "application/json",
    Accept: "application/json, */*;q=0.5",
    neutral: "0",
    currentLang: "en",
    "X-Signature": signature,
    token: tokenStr,
  };
}

function resolveRegionalOrigin(data: SemsTokenObject): { apiOrigin: string; region: string } {
  const region = typeof data.region === "string" && data.region ? data.region.toLowerCase() : "eu";
  const rawApi = typeof data.api === "string" ? data.api.trim() : "";
  const originMatch = rawApi.match(/^(https?:\/\/[^/]+)/i);
  if (originMatch?.[1]) {
    return { apiOrigin: originMatch[1], region };
  }
  return {
    apiOrigin: REGIONAL_ORIGINS[region] || REGIONAL_ORIGINS.eu,
    region,
  };
}

function makeCredFingerprint(account: string, pwd: string): string {
  return crypto.createHash("sha256").update(`${account}:${pwd}`).digest("hex").slice(0, 16);
}

function formatSemsError(json: {
  code?: string | number;
  translationCode?: string;
  errorMsg?: string;
  description?: string;
}): string {
  const code = String(json.code ?? "?");
  const tCode = json.translationCode || "";
  const msg = (json.errorMsg || json.description || "").trim();

  if (code === "U0216" || tCode === "account_lock_tip") {
    const mins = /^\d+$/.test(msg) ? msg : "10";
    return `Cuenta bloqueada temporalmente por GoodWe (${mins} min) tras varios intentos fallidos (código ${code})`;
  }
  if (tCode === "code_fault_tip") {
    return `Contraseña incorrecta en SEMS+ (te quedan ${msg || "?"} intentos; código ${code})`;
  }
  if (code === "U0122" || tCode === "server_account_incorrect") {
    return `Usuario o servidor incorrecto en SEMS+ (código ${code})`;
  }
  if (msg.includes("跨区") || code === "C0602" || tCode === "account_login_abnormal") {
    return `Sesión regional de SEMS+ caducada o desincronizada (${code})`;
  }
  return `${msg || "Respuesta de SEMS+ no válida"} (código ${code}${tCode ? ` · ${tCode}` : ""})`;
}

async function loadCachedSession(credFingerprint: string): Promise<CachedSemsSession | null> {
  try {
    const raw = await getSetting(SEMS_SESSION_SETTING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedSemsSession;
    if (
      !parsed ||
      parsed.credFingerprint !== credFingerprint ||
      !parsed.apiOrigin ||
      !parsed.tokenObj?.token ||
      !parsed.station?.id ||
      Date.now() - Number(parsed.at || 0) > SESSION_TTL_MS
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function saveCachedSession(session: CachedSemsSession): Promise<void> {
  try {
    await setSetting(SEMS_SESSION_SETTING_KEY, JSON.stringify(session));
  } catch {
    // Nunca romper telemetría si la caché de settings falla
  }
}

async function clearCachedSession(): Promise<void> {
  try {
    await setSetting(SEMS_SESSION_SETTING_KEY, "");
  } catch {
    // ignorar
  }
}

async function semsPlusLoginAndDiscover(forceFreshLogin = false): Promise<SemsPlusSession> {
  const effective = await getEffectiveConnectionsConfig();
  const account = effective.values.semsAccount.trim();
  const pwd = effective.secrets.semsPassword.trim();
  const configuredStationId = effective.values.semsStationId.trim();

  if (!account || !pwd) {
    return { ok: false, error: "Falta SEMS_ACCOUNT o SEMS_PASSWORD" };
  }

  const credFingerprint = makeCredFingerprint(account, pwd);

  if (!forceFreshLogin) {
    const cached = await loadCachedSession(credFingerprint);
    if (cached) {
      return {
        ok: true,
        source: "db",
        apiOrigin: cached.apiOrigin,
        tokenObj: cached.tokenObj,
        region: cached.region,
        station: cached.station,
      };
    }
  }

  const initToken: SemsTokenObject = {
    uid: "",
    timestamp: 0,
    token: "",
    client: "semsPlusWeb",
    version: "",
    language: "en",
  };

  type SemsLoginResponse = {
    code?: string | number;
    translationCode?: string;
    description?: string;
    errorMsg?: string;
    data?: SemsTokenObject;
  };
  let loginJson: SemsLoginResponse | null = null;
  let lastHttpErr: string | null = null;

  for (const loginUrl of SEMSPLUS_LOGIN_URLS) {
    try {
      const loginRes = await fetch(loginUrl, {
        method: "POST",
        headers: buildSemsHeaders(initToken),
        body: JSON.stringify({
          account,
          pwd: encodeSemsPlusPassword(pwd),
          isChinese: false,
          agreement: 1,
          isLocal: false,
        }),
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      if (!loginRes.ok) {
        lastHttpErr = `SEMS+ login HTTP ${loginRes.status}`;
        continue;
      }
      loginJson = (await loginRes.json()) as SemsLoginResponse;
      break;
    } catch (e) {
      lastHttpErr = e instanceof Error ? e.message : "Error de red en login SEMS+";
    }
  }

  if (!loginJson) {
    return { ok: false, error: lastHttpErr || "No se pudo conectar con SEMS+" };
  }

  if (loginJson.code !== "00000" || !loginJson.data) {
    return {
      ok: false,
      error: formatSemsError(loginJson),
      errorCode: loginJson.code != null ? String(loginJson.code) : null,
      translationCode: loginJson.translationCode ?? null,
    };
  }

  const tokenObj: SemsTokenObject = { ...loginJson.data, language: "en" };
  const { apiOrigin, region } = resolveRegionalOrigin(tokenObj);

  // Importante: usar SIEMPRE el gateway regional devuelto por cross-login (p. ej. https://eu-gateway.semsportal.com)
  // para evitar el rechazo "跨区请求异常" cuando Vercel ejecuta desde EE. UU. (iad1).
  const pageRes = await fetch(`${apiOrigin}/web/sems/sems-plant/api/stations/page`, {
    method: "POST",
    headers: buildSemsHeaders(tokenObj),
    body: JSON.stringify({ pageNum: 1, pageSize: 20 }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });

  if (!pageRes.ok) {
    return {
      ok: false,
      apiOrigin,
      region,
      error: `SEMS+ stations HTTP ${pageRes.status}`,
      errorCode: String(pageRes.status),
    };
  }

  const pageJson = (await pageRes.json()) as {
    code?: string | number;
    translationCode?: string;
    description?: string;
    errorMsg?: string;
    data?: { dataList?: SemsPlusStation[] };
  };

  const list = pageJson?.data?.dataList ?? [];
  if (pageJson.code !== "00000" || list.length === 0) {
    return {
      ok: false,
      apiOrigin,
      tokenObj,
      region,
      error: pageJson.code !== "00000" ? formatSemsError(pageJson) : "No se encontró ninguna planta en tu cuenta SEMS+",
      errorCode: pageJson.code != null ? String(pageJson.code) : null,
      translationCode: pageJson.translationCode ?? null,
    };
  }

  const station =
    list.find(
      (s) =>
        configuredStationId &&
        (s.id.toLowerCase() === configuredStationId.toLowerCase() ||
          (s.name || "").toLowerCase() === configuredStationId.toLowerCase()),
    ) ?? list[0];

  await saveCachedSession({
    at: Date.now(),
    credFingerprint,
    apiOrigin,
    tokenObj,
    region,
    station,
  });

  return { ok: true, source: "fresh_login", apiOrigin, tokenObj, region, station };
}

async function getValidSemsSession(): Promise<SemsPlusSession> {
  const session = await semsPlusLoginAndDiscover(false);
  return session;
}

async function fetchSemsFlow(apiOrigin: string, tokenObj: SemsTokenObject, stationId: string) {
  const flowRes = await fetch(
    `${apiOrigin}/web/sems/sems-plant/api/stations/flow?stationId=${encodeURIComponent(stationId)}`,
    {
      method: "GET",
      headers: buildSemsHeaders(tokenObj),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    },
  );

  if (!flowRes.ok) {
    return { ok: false as const, status: flowRes.status, json: null };
  }

  const json = (await flowRes.json()) as {
    code?: string | number;
    translationCode?: string;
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

  return { ok: true as const, status: flowRes.status, json };
}

type SemsCompareChartResponse = {
  code?: string | number;
  translationCode?: string;
  errorMsg?: string;
  description?: string;
  data?: Array<{
    pid?: string;
    stationName?: string;
    dataList?: Array<{
      item?: string;
      unit?: string;
      dateValueRespList?: Array<{
        date?: string;
        val?: number | null;
      }>;
    }>;
  }>;
};

async function fetchSemsDayCurveWithSession(
  apiOrigin: string,
  tokenObj: SemsTokenObject,
  stationId: string,
  dateStr: string,
): Promise<DailyEnergyCurvePoint[] | null> {
  const res = await fetch(`${apiOrigin}/sems/sems-report/api/v2/compare/station/chart`, {
    method: "POST",
    headers: buildSemsHeaders(tokenObj),
    body: JSON.stringify({
      stationIds: [stationId],
      reportingPeriod: "day",
      dimension: "5min",
      startTime: `${dateStr} 00:00:00`,
      endTime: `${dateStr} 23:59:59`,
      metrics: [
        { metric: "pSystem", metricType: "real_time", unit: "kW" },
        { metric: "pConsum", metricType: "real_time", unit: "kW" },
        { metric: "soc", metricType: "real_time", unit: "%" },
        { metric: "pGrid", metricType: "real_time", unit: "kW" },
      ],
    }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });

  if (!res.ok) return null;
  const json = (await res.json()) as SemsCompareChartResponse;
  if (json.code !== "00000" || !Array.isArray(json.data) || !json.data[0]?.dataList) {
    return null;
  }

  const seriesMap = new Map<string, Array<{ date?: string; val?: number | null }>>();
  for (const item of json.data[0].dataList) {
    if (item.item && Array.isArray(item.dateValueRespList)) {
      seriesMap.set(item.item, item.dateValueRespList);
    }
  }

  type HourBucket = {
    pvSum: number;
    pvCount: number;
    loadSum: number;
    loadCount: number;
    gridSum: number;
    gridCount: number;
    lastSoc: number | null;
  };

  const buckets: HourBucket[] = Array.from({ length: 24 }, () => ({
    pvSum: 0,
    pvCount: 0,
    loadSum: 0,
    loadCount: 0,
    gridSum: 0,
    gridCount: 0,
    lastSoc: null,
  }));

  const extractHour = (dt?: string): number => {
    if (!dt) return -1;
    const m = dt.match(/\s(\d{2}):\d{2}/);
    return m ? Number(m[1]) : -1;
  };

  for (const pt of seriesMap.get("pSystem") ?? []) {
    const h = extractHour(pt.date);
    if (h >= 0 && h < 24 && typeof pt.val === "number" && Number.isFinite(pt.val)) {
      buckets[h].pvSum += Math.max(0, pt.val);
      buckets[h].pvCount++;
    }
  }
  for (const pt of seriesMap.get("pConsum") ?? []) {
    const h = extractHour(pt.date);
    if (h >= 0 && h < 24 && typeof pt.val === "number" && Number.isFinite(pt.val)) {
      buckets[h].loadSum += Math.max(0, pt.val);
      buckets[h].loadCount++;
    }
  }
  for (const pt of seriesMap.get("pGrid") ?? []) {
    const h = extractHour(pt.date);
    if (h >= 0 && h < 24 && typeof pt.val === "number" && Number.isFinite(pt.val)) {
      // En GoodWe SEMS+, pGrid negativo = importación de red y positivo = exportación; invertimos al convenio del gráfico
      buckets[h].gridSum += -pt.val;
      buckets[h].gridCount++;
    }
  }
  for (const pt of seriesMap.get("soc") ?? []) {
    const h = extractHour(pt.date);
    if (h >= 0 && h < 24 && typeof pt.val === "number" && Number.isFinite(pt.val)) {
      buckets[h].lastSoc = Math.max(0, Math.min(100, Math.round(pt.val)));
    }
  }

  const todayMadrid = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
  const nowHourMadrid = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", hour12: false }).format(new Date()),
  );
  const maxHour = dateStr === todayMadrid ? Math.min(23, nowHourMadrid) : 23;

  const points: DailyEnergyCurvePoint[] = [];
  let carrySoc = 20;
  for (let h = 0; h <= maxHour; h++) {
    const b = buckets[h];
    const hasAny = b.pvCount > 0 || b.loadCount > 0 || b.gridCount > 0 || b.lastSoc !== null;
    if (!hasAny) continue;
    if (b.lastSoc !== null) carrySoc = b.lastSoc;
    points.push({
      hour: `${String(h).padStart(2, "0")}:00`,
      pvKw: b.pvCount > 0 ? Number((b.pvSum / b.pvCount).toFixed(2)) : 0,
      loadKw: b.loadCount > 0 ? Number((b.loadSum / b.loadCount).toFixed(2)) : 0,
      batterySoc: carrySoc,
      gridKw: b.gridCount > 0 ? Number((b.gridSum / b.gridCount).toFixed(2)) : 0,
    });
  }

  return points.length > 0 ? points : null;
}

async function getSemsTelemetryInternal(): Promise<{ result: SemsResult; meta: SemsDiagMeta }> {
  const effective = await getEffectiveConnectionsConfig();
  const account = effective.values.semsAccount.trim();
  const pwd = effective.secrets.semsPassword.trim();

  if (!account || !pwd) {
    return {
      result: { configured: false, data: null, error: null },
      meta: {
        sessionSource: "none",
        region: null,
        apiOrigin: null,
        stationName: null,
        stationUuid: null,
        errorCode: null,
        translationCode: null,
      },
    };
  }

  if (g.__semsCache && Date.now() - g.__semsCache.at < CACHE_TTL_MS) {
    return {
      result: g.__semsCache.result,
      meta: { ...g.__semsCache.meta, sessionSource: "memory" },
    };
  }

  if (g.__semsErrorCooldown && Date.now() - g.__semsErrorCooldown.at < ERROR_COOLDOWN_MS) {
    return {
      result: g.__semsErrorCooldown.result,
      meta: g.__semsErrorCooldown.meta,
    };
  }

  try {
    let session = await semsPlusLoginAndDiscover(false);
    if (!session.ok || !session.apiOrigin || !session.tokenObj || !session.station) {
      const result: SemsResult = {
        configured: true,
        data: null,
        error: session.error || "Error autenticando en SEMS+",
      };
      const meta: SemsDiagMeta = {
        sessionSource: "none",
        region: session.region ?? null,
        apiOrigin: session.apiOrigin ?? null,
        stationName: session.station?.name ?? null,
        stationUuid: session.station?.id ?? null,
        errorCode: session.errorCode ?? null,
        translationCode: session.translationCode ?? null,
      };
      if (session.errorCode === "U0216" || session.translationCode === "account_lock_tip") {
        g.__semsErrorCooldown = { at: Date.now(), result, meta };
      }
      return { result, meta };
    }

    let flowResp = await fetchSemsFlow(session.apiOrigin, session.tokenObj, session.station.id);

    // Si el token cacheado en DB caducó o cambió de región, re-autenticar una única vez
    if (
      session.source === "db" &&
      (!flowResp.ok || flowResp.json?.code !== "00000" || !flowResp.json?.data)
    ) {
      await clearCachedSession();
      session = await semsPlusLoginAndDiscover(true);
      if (!session.ok || !session.apiOrigin || !session.tokenObj || !session.station) {
        const result: SemsResult = {
          configured: true,
          data: null,
          error: session.error || "Error renovando sesión en SEMS+",
        };
        const meta: SemsDiagMeta = {
          sessionSource: "none",
          region: session.region ?? null,
          apiOrigin: session.apiOrigin ?? null,
          stationName: null,
          stationUuid: null,
          errorCode: session.errorCode ?? null,
          translationCode: session.translationCode ?? null,
        };
        if (session.errorCode === "U0216" || session.translationCode === "account_lock_tip") {
          g.__semsErrorCooldown = { at: Date.now(), result, meta };
        }
        return { result, meta };
      }
      flowResp = await fetchSemsFlow(session.apiOrigin, session.tokenObj, session.station.id);
    }

    if (!flowResp.ok || !flowResp.json) {
      return {
        result: { configured: true, data: null, error: `SEMS+ flow HTTP ${flowResp.status}` },
        meta: {
          sessionSource: session.source ?? "fresh_login",
          region: session.region ?? null,
          apiOrigin: session.apiOrigin,
          stationName: session.station.name ?? null,
          stationUuid: session.station.id,
          errorCode: String(flowResp.status),
          translationCode: null,
        },
      };
    }

    const flowJson = flowResp.json;
    if (flowJson.code !== "00000" || !flowJson.data) {
      return {
        result: {
          configured: true,
          data: null,
          error: formatSemsError(flowJson),
        },
        meta: {
          sessionSource: session.source ?? "fresh_login",
          region: session.region ?? null,
          apiOrigin: session.apiOrigin,
          stationName: session.station.name ?? null,
          stationUuid: session.station.id,
          errorCode: flowJson.code != null ? String(flowJson.code) : null,
          translationCode: flowJson.translationCode ?? null,
        },
      };
    }

    const station = session.station;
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
    const batteryPowerW = isBatDischarging
      ? -rawBatW
      : isBatCharging
      ? rawBatW
      : Number(d.pBat ?? 0) >= 0
      ? -rawBatW
      : rawBatW;

    // Dirección de red: positivo = importando de red, negativo = exportando excedentes
    const rawGridW = Math.round(Math.abs(Number(d.pGrid ?? 0)) * 1000);
    const isGridImporting =
      Array.isArray(flows.pGrid) && (flows.pGrid.includes("pConsum") || flows.pGrid.includes("pBat"));
    const isGridExporting =
      (Array.isArray(flows.pSystem) && flows.pSystem.includes("pGrid")) ||
      (Array.isArray(flows.pBat) && flows.pBat.includes("pGrid"));
    const gridPowerW = isGridImporting
      ? rawGridW
      : isGridExporting
      ? -rawGridW
      : Math.round(-Number(d.pGrid ?? 0) * 1000);

    const batterySoc = Math.max(0, Math.min(100, Math.round(Number(d.soc ?? 0))));

    // Si la sesión vino de caché DB (de horas antes), refrescar también la curva real de hoy (que da kWh exactos y curva 24h)
    const todayMadrid = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
    const dailyCurve = await fetchSemsDayCurveWithSession(
      session.apiOrigin,
      session.tokenObj,
      station.id,
      todayMadrid,
    ).catch(() => null);

    const curveGenerationKwh =
      dailyCurve && dailyCurve.length > 0
        ? Number(dailyCurve.reduce((sum, p) => sum + p.pvKw, 0).toFixed(2))
        : null;
    const stationProdToday =
      typeof station.productionToday === "number" ? Number(station.productionToday.toFixed(2)) : 0;
    const todayGenerationKwh =
      session.source === "fresh_login" && stationProdToday > 0
        ? stationProdToday
        : curveGenerationKwh !== null && curveGenerationKwh > 0
        ? curveGenerationKwh
        : stationProdToday;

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
        todayChargeKwh:
          typeof station.proCharStatsToday === "number" ? Number(station.proCharStatsToday.toFixed(2)) : undefined,
        todayDischargeKwh:
          typeof station.proDischarStatsToday === "number"
            ? Number(station.proDischarStatsToday.toFixed(2))
            : undefined,
        inverterStatus,
        stationName: d.name || station.name,
        updatedAt: d.refreshTime || new Date().toISOString(),
      },
      dailyCurve: dailyCurve ?? undefined,
      error: null,
    };

    const meta: SemsDiagMeta = {
      sessionSource: session.source ?? "fresh_login",
      region: session.region ?? null,
      apiOrigin: session.apiOrigin,
      stationName: d.name || station.name || null,
      stationUuid: station.id,
      errorCode: null,
      translationCode: null,
    };

    g.__semsCache = { at: Date.now(), result, meta };
    g.__semsErrorCooldown = undefined;
    return { result, meta };
  } catch (err) {
    return {
      result: {
        configured: true,
        data: null,
        error: err instanceof Error ? err.message : "Error conectando con SEMS+",
      },
      meta: {
        sessionSource: "none",
        region: null,
        apiOrigin: null,
        stationName: null,
        stationUuid: null,
        errorCode: null,
        translationCode: null,
      },
    };
  }
}

/**
 * Conector Cloud oficial-compatible para GoodWe SEMS+ (semsplus.goodwe.com -> gateway regional).
 * Devuelve telemetría real en vivo (PV, consumo casa, % batería, flujo de red y curva real 24h).
 */
export async function getSemsTelemetry(): Promise<SemsResult> {
  const { result } = await getSemsTelemetryInternal();
  return result;
}

/**
 * Curva horaria real de 24h (PV kW, Consumo kW, % SoC Batería y Red kW) para una fecha YYYY-MM-DD.
 */
export async function getSemsDailyCurve(dateStr: string): Promise<DailyEnergyCurvePoint[] | null> {
  try {
    let session = await getValidSemsSession();
    if (!session.ok || !session.apiOrigin || !session.tokenObj || !session.station) return null;

    let curve = await fetchSemsDayCurveWithSession(session.apiOrigin, session.tokenObj, session.station.id, dateStr);
    if (!curve && session.source === "db") {
      await clearCachedSession();
      session = await semsPlusLoginAndDiscover(true);
      if (session.ok && session.apiOrigin && session.tokenObj && session.station) {
        curve = await fetchSemsDayCurveWithSession(session.apiOrigin, session.tokenObj, session.station.id, dateStr);
      }
    }
    return curve;
  } catch {
    return null;
  }
}

/**
 * Histórico diario real de SEMS+ para los últimos 7 o 15 días (kWh generados, consumidos y exportados).
 */
export async function getSemsDailyBars(daysCount: 7 | 15): Promise<{
  ok: boolean;
  bars: SemsMultiDayBar[];
  error: string | null;
}> {
  try {
    let session = await getValidSemsSession();
    if (!session.ok || !session.apiOrigin || !session.tokenObj || !session.station) {
      return { ok: false, bars: [], error: session.error || "Sin sesión SEMS+" };
    }

    const todayMadridStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
    const [ty, tm, td] = todayMadridStr.split("-").map(Number);
    const startDt = new Date(Date.UTC(ty, tm - 1, td - (daysCount - 1), 12));
    const startStr = startDt.toISOString().slice(0, 10);

    const doFetch = async (apiOrigin: string, tokenObj: SemsTokenObject, stationId: string) => {
      const res = await fetch(`${apiOrigin}/sems/sems-report/api/v2/compare/station/chart`, {
        method: "POST",
        headers: buildSemsHeaders(tokenObj),
        body: JSON.stringify({
          stationIds: [stationId],
          reportingPeriod: "custom",
          dimension: "day",
          startTime: `${startStr} 00:00:00`,
          endTime: `${todayMadridStr} 23:59:59`,
          metrics: [
            { metric: "proSystemTotalStats", metricType: "stats", unit: "kWh" },
            { metric: "proConsumStats", metricType: "stats", unit: "kWh" },
            { metric: "proGridStats", metricType: "stats", unit: "kWh" },
          ],
        }),
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      if (!res.ok) return null;
      const json = (await res.json()) as SemsCompareChartResponse;
      if (json.code !== "00000" || !Array.isArray(json.data) || !json.data[0]?.dataList) return null;
      return json.data[0].dataList;
    };

    let dataList = await doFetch(session.apiOrigin, session.tokenObj, session.station.id);
    if (!dataList && session.source === "db") {
      await clearCachedSession();
      session = await semsPlusLoginAndDiscover(true);
      if (session.ok && session.apiOrigin && session.tokenObj && session.station) {
        dataList = await doFetch(session.apiOrigin, session.tokenObj, session.station.id);
      }
    }

    if (!dataList) {
      return { ok: false, bars: [], error: "SEMS+ no devolvió histórico diario" };
    }

    const genMap = new Map<string, number>();
    const loadMap = new Map<string, number>();
    const expMap = new Map<string, number>();

    for (const m of dataList) {
      for (const pt of m.dateValueRespList ?? []) {
        if (!pt.date || typeof pt.val !== "number" || !Number.isFinite(pt.val)) continue;
        const dKey = pt.date.slice(0, 10);
        if (m.item === "proSystemTotalStats") genMap.set(dKey, Number(pt.val.toFixed(2)));
        if (m.item === "proConsumStats") loadMap.set(dKey, Number(pt.val.toFixed(2)));
        if (m.item === "proGridStats") expMap.set(dKey, Number(pt.val.toFixed(2)));
      }
    }

    const bars: SemsMultiDayBar[] = [];
    for (let i = daysCount - 1; i >= 0; i--) {
      const dt = new Date(Date.UTC(ty, tm - 1, td - i, 12));
      const dStr = dt.toISOString().slice(0, 10);
      const label =
        dStr === todayMadridStr
          ? "Hoy"
          : dt.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", timeZone: "UTC" });
      bars.push({
        date: dStr,
        label,
        generationKwh: genMap.get(dStr) ?? 0,
        loadKwh: loadMap.get(dStr) ?? 0,
        exportKwh: expMap.get(dStr) ?? 0,
      });
    }

    const hasAnyReal = bars.some((b) => b.generationKwh > 0 || b.loadKwh > 0);
    return { ok: hasAnyReal, bars: hasAnyReal ? bars : [], error: null };
  } catch (e) {
    return { ok: false, bars: [], error: e instanceof Error ? e.message : "Error consultando histórico SEMS+" };
  }
}

/** Diagnóstico seguro (sin exponer contraseñas ni tokens) para /api/solar/status. */
export async function getSemsDiagnostics() {
  const effective = await getEffectiveConnectionsConfig();
  const account = effective.values.semsAccount.trim();
  const pwd = effective.secrets.semsPassword.trim();
  const { result, meta } = await getSemsTelemetryInternal();
  return {
    platform: "semsplus.goodwe.com",
    envConfigured: Boolean(account && pwd),
    accountLength: account.length,
    passwordLength: pwd.length,
    loginOk: Boolean(result.data),
    sessionSource: meta.sessionSource,
    region: meta.region,
    apiOrigin: meta.apiOrigin,
    stationName: meta.stationName,
    stationUuid: meta.stationUuid,
    hasRealTelemetry: Boolean(result.data),
    hasRealDailyCurve: Boolean(result.dailyCurve && result.dailyCurve.length > 0),
    dailyCurvePoints: result.dailyCurve?.length ?? 0,
    batterySoc: result.data?.batterySoc ?? null,
    pvPowerW: result.data?.pvPowerW ?? null,
    houseLoadW: result.data?.houseLoadW ?? null,
    gridPowerW: result.data?.gridPowerW ?? null,
    todayGenerationKwh: result.data?.todayGenerationKwh ?? null,
    updatedAt: result.data?.updatedAt ?? null,
    errorCode: meta.errorCode,
    translationCode: meta.translationCode,
    error: result.error,
  };
}
