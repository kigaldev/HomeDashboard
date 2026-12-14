"use client";

import { useState, useTransition, useEffect } from "react";
import type {
  EnergyContract,
  FamilyInsurance,
  Warranty,
  PriceComparison,
  SolarAutomationConfig,
  SmartPlugConfig,
} from "@/lib/repo";
import type { DayWeather } from "@/lib/weather";
import {
  buildDailyEnergyCurve,
  type SolarForecast,
  type DailyEnergyCurvePoint,
  type MultiDaySolarBar,
} from "@/lib/solarForecast";
import type { SemsResult, SolarHistoryRange } from "@/lib/sems";
import type { OctopusResult } from "@/lib/octopus";
import type { HomeAssistantSnapshot, DomoticDeviceId, GoodWeMode } from "@/lib/homeAssistant";
import { getEnergyRecommendations, SOLAR_PLANT_CONFIG } from "@/lib/energyShared";
import {
  toggleDomoticDeviceAction,
  setGoodWeModeAction,
  updateSolarAutomationConfigAction,
  getSolarPeriodDataAction,
} from "@/app/actions";
import { SemsGenerationStorageChart, SolarMultiDayChart } from "./ChartsLazy";
import { TipsModule } from "./TipsModule";
import { PushNotificationsCard } from "./PushNotificationsCard";

const FALLBACK_PLUGS: SmartPlugConfig[] = [
  {
    id: "ev_charger",
    name: "Cargador Coche Eléctrico (10A)",
    brandModel: "Enchufe Inteligente Wi-Fi #1",
    haEntityId: "switch.cargador_coche",
    maxWatts: 2300,
    maxAmps: 10,
    solarPriority: 1,
    status: "pending",
    autoSolar: true,
  },
  {
    id: "radiator_1",
    name: "Radiador Eléctrico 1",
    brandModel: "Enchufe Inteligente Wi-Fi #2",
    haEntityId: "switch.radiador_1",
    maxWatts: 1500,
    maxAmps: 10,
    solarPriority: 2,
    status: "pending",
    autoSolar: true,
  },
  {
    id: "radiator_2",
    name: "Radiador Eléctrico 2",
    brandModel: "Enchufe Inteligente Wi-Fi #3",
    haEntityId: "switch.radiador_2",
    maxWatts: 1500,
    maxAmps: 10,
    solarPriority: 3,
    status: "pending",
    autoSolar: true,
  },
  {
    id: "cecotec",
    name: "Cecotec Ready Warm (Wi-Fi)",
    brandModel: "Cecotec Tuya Local",
    haEntityId: "climate.cecotec_ready_warm",
    maxWatts: 1500,
    maxAmps: 10,
    solarPriority: 1,
    status: "pending",
    autoSolar: true,
  },
];

export function SolarOptimizationModule({
  energyContracts = [],
  insurances = [],
  warranties = [],
  priceComparisons = [],
  todayWeather = null,
  solarForecast = null,
  semsTelemetry = null,
  octopusSnapshot = null,
  haSnapshot = null,
  solarAutomationConfig = null,
}: {
  energyContracts?: EnergyContract[];
  insurances?: FamilyInsurance[];
  warranties?: Warranty[];
  priceComparisons?: PriceComparison[];
  todayWeather?: DayWeather | null;
  solarForecast?: SolarForecast | null;
  semsTelemetry?: SemsResult | null;
  octopusSnapshot?: OctopusResult | null;
  haSnapshot?: HomeAssistantSnapshot | null;
  solarAutomationConfig?: SolarAutomationConfig | null;
}) {
  const [subTab, setSubTab] = useState<"sems" | "control" | "setup" | "tips">("sems");
  const [chartRange, setChartRange] = useState<SolarHistoryRange>("today");
  const [periodData, setPeriodData] = useState<{
    source: "sems-real" | "open-meteo-estimated";
    periodLabel: string;
    hourlyCurve: DailyEnergyCurvePoint[];
    dailyBars: MultiDaySolarBar[];
    totalGenerationKwh: number;
  } | null>(null);
  const [isLoadingPeriod, startPeriodTransition] = useTransition();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [editingPlugId, setEditingPlugId] = useState<SmartPlugConfig["id"] | null>(null);

  const [cfg, setCfg] = useState<SolarAutomationConfig>(() => ({
    autoSurplusRadiators: solarAutomationConfig?.autoSurplusRadiators ?? true,
    surplusThresholdW: solarAutomationConfig?.surplusThresholdW ?? 1500,
    autoNightBatteryCharge: solarAutomationConfig?.autoNightBatteryCharge ?? true,
    protectValleyPowerLimit: solarAutomationConfig?.protectValleyPowerLimit ?? true,
    evMaxAmps: solarAutomationConfig?.evMaxAmps ?? 10,
    poolInterlockEnabled: solarAutomationConfig?.poolInterlockEnabled ?? true,
    plantPeakKwp: solarAutomationConfig?.plantPeakKwp ?? SOLAR_PLANT_CONFIG.peakKw,
    batteryCapacityKwh: solarAutomationConfig?.batteryCapacityKwh ?? SOLAR_PLANT_CONFIG.batteryCapacityKwh,
    minReserveSoc: solarAutomationConfig?.minReserveSoc ?? 20,
    tiltDeg: solarAutomationConfig?.tiltDeg ?? SOLAR_PLANT_CONFIG.tiltDeg,
    azimuthDeg: solarAutomationConfig?.azimuthDeg ?? SOLAR_PLANT_CONFIG.azimuthDeg,
    smartPlugs: solarAutomationConfig?.smartPlugs?.length ? solarAutomationConfig.smartPlugs : FALLBACK_PLUGS,
  }));

  useEffect(() => {
    if (solarAutomationConfig) {
      setCfg((prev) => ({
        ...prev,
        ...solarAutomationConfig,
        smartPlugs: solarAutomationConfig.smartPlugs?.length ? solarAutomationConfig.smartPlugs : prev.smartPlugs,
      }));
    }
  }, [solarAutomationConfig]);

  const live = haSnapshot?.goodweLive ?? semsTelemetry?.data ?? null;
  const plugs = (cfg.smartPlugs?.length ? cfg.smartPlugs : FALLBACK_PLUGS).filter(
    (p) => p.id !== "pool_pump" && p.id !== "pool_heater",
  );

  const handleSelectRange = (range: SolarHistoryRange) => {
    setChartRange(range);
    if (range === "today") {
      setPeriodData(null);
      return;
    }
    startPeriodTransition(async () => {
      try {
        const res = await getSolarPeriodDataAction(range);
        setPeriodData(res);
      } catch {
        setPeriodData(null);
      }
    });
  };

  const recs = getEnergyRecommendations(
    energyContracts,
    todayWeather,
    new Date(),
    live
      ? {
          pvPowerW: live.pvPowerW,
          houseLoadW: live.houseLoadW,
          batterySoc: live.batterySoc,
          batteryPowerW: live.batteryPowerW,
          gridPowerW: live.gridPowerW,
          forecastTomorrowKwh: solarForecast?.tomorrowTotalKwh ?? null,
        }
      : solarForecast
      ? {
          pvPowerW: 0,
          houseLoadW: 0,
          batterySoc: 50,
          gridPowerW: 0,
          forecastTomorrowKwh: solarForecast.tomorrowTotalKwh,
        }
      : null,
  );

  // Curva 24h estilo SEMS+: prioriza datos reales de SEMS+, con respaldo explícito de previsión Open-Meteo
  const hasRealTodayCurve = Boolean(semsTelemetry?.dailyCurve && semsTelemetry.dailyCurve.length > 0);
  const nowHourMadrid = Number(
    new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", hour12: false }).format(new Date()),
  );
  const dailyCurve = hasRealTodayCurve
    ? semsTelemetry!.dailyCurve!
    : buildDailyEnergyCurve(solarForecast, {
        batteryCapacityKwh: cfg.batteryCapacityKwh ?? SOLAR_PLANT_CONFIG.batteryCapacityKwh,
        minReserveSoc: cfg.minReserveSoc ?? 20,
        liveNowHour: live ? nowHourMadrid : undefined,
        liveSoc: live?.batterySoc,
        livePvKw: live ? live.pvPowerW / 1000 : undefined,
        liveLoadKw: live ? live.houseLoadW / 1000 : undefined,
      });

  const currentSoc = live ? live.batterySoc : null;
  const currentPvKw = live ? live.pvPowerW / 1000 : null;
  const currentLoadKw = live ? live.houseLoadW / 1000 : null;
  const currentGridKw = live ? live.gridPowerW / 1000 : null;

  const saveConfigPatch = (patch: Partial<SolarAutomationConfig>, okMsg = "Configuración guardada en base de datos.") => {
    setCfg((prev) => ({ ...prev, ...patch }));
    setFeedback(null);
    startTransition(async () => {
      try {
        await updateSolarAutomationConfigAction(patch);
        setFeedback(`✅ ${okMsg}`);
      } catch (err) {
        setFeedback(`⚠️ ${err instanceof Error ? err.message : "Error guardando configuración"}`);
      }
    });
  };

  const updatePlug = (id: SmartPlugConfig["id"], patch: Partial<SmartPlugConfig>) => {
    const nextPlugs = plugs.map((p) => (p.id === id ? { ...p, ...patch } : p));
    saveConfigPatch({ smartPlugs: nextPlugs }, `Enchufe "${nextPlugs.find((p) => p.id === id)?.name}" actualizado.`);
  };

  const configuredPlugsCount = plugs.filter((p) => p.status === "configured").length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem", width: "100%", minWidth: 0 }}>
      {/* ── Cabecera Maestra de Optimización Energética ── */}
      <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.85rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <div
              className="squircle-icon"
              style={{
                background: "rgba(255, 159, 10, 0.16)",
                color: "#ff9f0a",
                width: "44px",
                height: "44px",
                borderRadius: "13px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "1.35rem",
                border: "1px solid rgba(255, 159, 10, 0.35)",
              }}
            >
              ☀️
            </div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                <h2 style={{ fontSize: "1.2rem", fontWeight: 700, margin: 0, letterSpacing: "-0.02em" }}>
                  Optimización Energética & Solar
                </h2>
                <span
                  style={{
                    fontSize: "0.7rem",
                    padding: "0.12rem 0.5rem",
                    borderRadius: "var(--radius-full)",
                    background: recs.periodInfo.period === "P3" ? "rgba(48, 209, 88, 0.15)" : recs.periodInfo.period === "P1" ? "rgba(255, 69, 58, 0.15)" : "rgba(255, 159, 10, 0.15)",
                    color: recs.periodInfo.period === "P3" ? "#30d158" : recs.periodInfo.period === "P1" ? "var(--apple-red)" : "#ff9f0a",
                    fontWeight: 700,
                  }}
                >
                  {recs.periodInfo.period} · {recs.periodInfo.name} ({recs.periodInfo.priceKwh.toFixed(3)} €/kWh)
                </span>
              </div>
              <p style={{ fontSize: "0.78rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.15rem" }}>
                {SOLAR_PLANT_CONFIG.inverterModel} · {cfg.plantPeakKwp ?? SOLAR_PLANT_CONFIG.peakKw} kWp Sureste · Batería {cfg.batteryCapacityKwh ?? SOLAR_PLANT_CONFIG.batteryCapacityKwh} kWh · Octopus Solar (0,07 € exced.)
              </p>
            </div>
          </div>

          {octopusSnapshot?.data && (
            <div
              style={{
                padding: "0.45rem 0.85rem",
                borderRadius: "var(--radius-md)",
                background: "rgba(48, 209, 88, 0.12)",
                border: "1px solid rgba(48, 209, 88, 0.3)",
                fontSize: "0.8rem",
              }}
            >
              <span style={{ color: "var(--apple-text-secondary)" }}>🐙 Solar Wallet (Real): </span>
              <strong style={{ color: "#30d158" }}>{octopusSnapshot.data.solarWalletEur.toFixed(2)} €</strong>
            </div>
          )}
        </div>

        {/* Sub-pestañas de Optimización */}
        <div
          style={{
            display: "flex",
            gap: "0.35rem",
            marginTop: "1.1rem",
            paddingTop: "0.85rem",
            borderTop: "1px solid var(--apple-border)",
            overflowX: "auto",
          }}
        >
          <button
            type="button"
            onClick={() => setSubTab("sems")}
            className={`tab-btn ${subTab === "sems" ? "active" : ""}`}
            style={{ fontSize: "0.8rem", padding: "0.4rem 0.85rem" }}
          >
            ☀️ Generación & Batería (SEMS+)
          </button>
          <button
            type="button"
            onClick={() => setSubTab("control")}
            className={`tab-btn ${subTab === "control" ? "active" : ""}`}
            style={{ fontSize: "0.8rem", padding: "0.4rem 0.85rem" }}
          >
            🔌 Enchufes & Control ({configuredPlugsCount}/{plugs.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("setup")}
            className={`tab-btn ${subTab === "setup" ? "active" : ""}`}
            style={{ fontSize: "0.8rem", padding: "0.4rem 0.85rem" }}
          >
            ⚙️ Configurar Instalación
          </button>
          <button
            type="button"
            onClick={() => setSubTab("tips")}
            className={`tab-btn ${subTab === "tips" ? "active" : ""}`}
            style={{ fontSize: "0.8rem", padding: "0.4rem 0.85rem" }}
          >
            💡 Tips Compra & Seguros
          </button>
        </div>
      </div>

      {feedback && (
        <div
          style={{
            padding: "0.7rem 1rem",
            borderRadius: "var(--radius-md)",
            background: "rgba(10, 132, 255, 0.12)",
            border: "1px solid rgba(10, 132, 255, 0.35)",
            fontSize: "0.8rem",
            color: "var(--apple-text)",
          }}
        >
          {feedback}
        </div>
      )}

      {/* ── SUB-TAB 1: GENERACIÓN Y ALMACENAMIENTO ESTILO SEMS+ ── */}
      {subTab === "sems" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          {/* Diagrama de Flujo Energético estilo SEMS+ */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
              <div>
                <h3 style={{ fontSize: "0.98rem", fontWeight: 700, margin: 0 }}>
                  ⚡ Flujo de Energía en Tiempo Real
                </h3>
                <p style={{ fontSize: "0.75rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.15rem" }}>
                  {live
                    ? `Datos reales en vivo (${haSnapshot?.goodweLive ? "GoodWe Local · Home Assistant" : "GoodWe SEMS+ Cloud"})`
                    : "Sin telemetría real de GoodWe SEMS+ todavía (revisa el aviso inferior)"}
                </p>
              </div>
              <span
                style={{
                  fontSize: "0.7rem",
                  padding: "0.14rem 0.55rem",
                  borderRadius: "var(--radius-full)",
                  background: live ? "rgba(48, 209, 88, 0.16)" : "rgba(255, 69, 58, 0.16)",
                  color: live ? "#30d158" : "var(--apple-red)",
                  fontWeight: 700,
                }}
              >
                {live ? "🟢 GoodWe Real" : "⚠️ GoodWe sin conexión"}
              </span>
            </div>

            {!live && semsTelemetry?.error && (
              <div
                style={{
                  marginBottom: "0.9rem",
                  padding: "0.75rem 1rem",
                  borderRadius: "var(--radius-md)",
                  background: "rgba(255, 69, 58, 0.1)",
                  border: "1px solid rgba(255, 69, 58, 0.35)",
                  fontSize: "0.78rem",
                  color: "#ffb4ae",
                  lineHeight: 1.45,
                }}
              >
                <strong>⚠️ GoodWe SEMS+ rechazó el acceso:</strong> {semsTelemetry.error}. Comprueba que <code>SEMS_ACCOUNT</code> y <code>SEMS_PASSWORD</code> en Vercel coinciden exactamente con tu login en <code>semsplus.goodwe.com</code> (en cuanto valide, el ID de planta se autodescubre y verás tu % real de batería).
              </div>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "0.85rem" }}>
              {/* Placas PV */}
              <div style={{ padding: "1rem", borderRadius: "var(--radius-lg)", background: "var(--apple-surface-secondary)", border: "1px solid rgba(255, 159, 10, 0.35)" }}>
                <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#ff9f0a", textTransform: "uppercase" }}>☀️ Generación PV</div>
                <div style={{ fontSize: "1.6rem", fontWeight: 800, color: "#ff9f0a", marginTop: "0.25rem" }}>
                  {currentPvKw !== null ? (
                    <>
                      {currentPvKw.toFixed(2)} <span style={{ fontSize: "0.85rem" }}>kW</span>
                    </>
                  ) : (
                    <span style={{ fontSize: "1.15rem", color: "var(--apple-text-secondary)" }}>— kW</span>
                  )}
                </div>
                <div style={{ fontSize: "0.73rem", color: "var(--apple-text-secondary)", marginTop: "0.2rem" }}>
                  {live ? `Hoy real: ${live.todayGenerationKwh.toFixed(1)} kWh` : solarForecast ? `Prev. hoy: ~${solarForecast.todayTotalKwh.toFixed(1)} kWh` : "11 × 540 W"}
                </div>
              </div>

              {/* Batería 8,3 kWh */}
              <div style={{ padding: "1rem", borderRadius: "var(--radius-lg)", background: "var(--apple-surface-secondary)", border: "1px solid rgba(48, 209, 88, 0.35)" }}>
                <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#30d158", textTransform: "uppercase" }}>
                  🔋 Batería ({cfg.batteryCapacityKwh ?? 8.3} kWh)
                </div>
                <div style={{ fontSize: "1.6rem", fontWeight: 800, color: currentSoc !== null ? "#30d158" : "var(--apple-text-secondary)", marginTop: "0.25rem" }}>
                  {currentSoc !== null ? `${currentSoc}%` : "— %"}
                </div>
                <div style={{ width: "100%", height: "7px", background: "rgba(255,255,255,0.08)", borderRadius: "999px", overflow: "hidden", marginTop: "0.35rem" }}>
                  <div style={{ width: `${currentSoc ?? 0}%`, height: "100%", background: (currentSoc ?? 0) <= 25 ? "#ff9f0a" : "#30d158", transition: "width 0.4s ease" }} />
                </div>
                <div style={{ fontSize: "0.71rem", color: "var(--apple-text-secondary)", marginTop: "0.25rem" }}>
                  {currentSoc !== null
                    ? `~${Math.max(0, ((currentSoc - (cfg.minReserveSoc ?? 20)) / 100) * (cfg.batteryCapacityKwh ?? 8.3)).toFixed(1)} kWh útiles disponibles`
                    : "Esperando conexión SEMS+ / HA"}
                </div>
              </div>

              {/* Consumo Casa */}
              <div style={{ padding: "1rem", borderRadius: "var(--radius-lg)", background: "var(--apple-surface-secondary)", border: "1px solid rgba(10, 132, 255, 0.35)" }}>
                <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--apple-blue)", textTransform: "uppercase" }}>🏠 Consumo Casa</div>
                <div style={{ fontSize: "1.6rem", fontWeight: 800, color: "var(--apple-text)", marginTop: "0.25rem" }}>
                  {currentLoadKw !== null ? (
                    <>
                      {currentLoadKw.toFixed(2)} <span style={{ fontSize: "0.85rem" }}>kW</span>
                    </>
                  ) : (
                    <span style={{ fontSize: "1.15rem", color: "var(--apple-text-secondary)" }}>— kW</span>
                  )}
                </div>
                <div style={{ fontSize: "0.73rem", color: "var(--apple-text-secondary)", marginTop: "0.2rem" }}>
                  Potencia máx: {recs.periodInfo.powerPeriod === "P2" ? `${recs.tariffPrices.powerP2Kw} kW (Valle)` : `${recs.tariffPrices.powerP1Kw} kW (Día)`}
                </div>
              </div>

              {/* Red Octopus */}
              <div style={{ padding: "1rem", borderRadius: "var(--radius-lg)", background: "var(--apple-surface-secondary)", border: "1px solid rgba(191, 90, 242, 0.35)" }}>
                <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#bf5af2", textTransform: "uppercase" }}>🔌 Red Octopus</div>
                <div
                  style={{
                    fontSize: "1.6rem",
                    fontWeight: 800,
                    color:
                      currentGridKw === null
                        ? "var(--apple-text-secondary)"
                        : currentGridKw < -0.05
                        ? "#30d158"
                        : currentGridKw > 0.05
                        ? "var(--apple-orange)"
                        : "var(--apple-text)",
                    marginTop: "0.25rem",
                  }}
                >
                  {currentGridKw !== null ? (
                    <>
                      {currentGridKw < 0 ? `+${Math.abs(currentGridKw).toFixed(2)}` : currentGridKw.toFixed(2)}{" "}
                      <span style={{ fontSize: "0.85rem" }}>kW</span>
                    </>
                  ) : (
                    <span style={{ fontSize: "1.15rem" }}>— kW</span>
                  )}
                </div>
                <div style={{ fontSize: "0.73rem", color: "var(--apple-text-secondary)", marginTop: "0.2rem" }}>
                  {currentGridKw === null
                    ? `Excedentes: ${recs.tariffPrices.surplus.toFixed(2)} €/kWh`
                    : currentGridKw < -0.05
                    ? `Vertiendo a ${recs.tariffPrices.surplus.toFixed(2)} €/kWh`
                    : currentGridKw > 0.05
                    ? `Comprando a ${recs.periodInfo.priceKwh.toFixed(3)} €/kWh`
                    : "Autoconsumo 100%"}
                </div>
              </div>
            </div>
          </div>

          {/* Gráfico de Generación y Almacenamiento estilo SEMS+ con selector de periodo */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.75rem", marginBottom: "0.85rem" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                  <h3 style={{ fontSize: "0.98rem", fontWeight: 700, margin: 0 }}>
                    📈 Generación y Almacenamiento ({chartRange === "today" ? "Hoy · 24h" : periodData?.periodLabel || "Cargando..."})
                  </h3>
                  <span
                    style={{
                      fontSize: "0.68rem",
                      padding: "0.1rem 0.5rem",
                      borderRadius: "var(--radius-full)",
                      background:
                        (chartRange === "today" && hasRealTodayCurve) || periodData?.source === "sems-real"
                          ? "rgba(48, 209, 88, 0.16)"
                          : "rgba(255, 159, 10, 0.16)",
                      color:
                        (chartRange === "today" && hasRealTodayCurve) || periodData?.source === "sems-real"
                          ? "#30d158"
                          : "#ff9f0a",
                      fontWeight: 700,
                    }}
                  >
                    {(chartRange === "today" && hasRealTodayCurve) || periodData?.source === "sems-real"
                      ? "🟢 Datos Reales GoodWe SEMS+"
                      : "🌤️ Estimación Open-Meteo (no es telemetría real)"}
                  </span>
                </div>
                <p style={{ fontSize: "0.75rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.15rem" }}>
                  {chartRange === "today" || chartRange === "yesterday"
                    ? "Curva 24h de placas PV (kW), consumo (kW), batería (% SoC) e intercambio con red"
                    : `Histórico acumulado: ${periodData ? `${periodData.totalGenerationKwh.toFixed(1)} kWh generados` : "..."} (${periodData?.source === "sems-real" ? "datos reales SEMS+" : "irradiancia histórica Open-Meteo Salamanca"})`}
                </p>
              </div>

              {/* Selector de periodo: Hoy / Ayer / 7 días / 15 días */}
              <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                {(
                  [
                    { id: "today", label: "Hoy" },
                    { id: "yesterday", label: "Ayer" },
                    { id: "7d", label: "7 días" },
                    { id: "15d", label: "15 días" },
                  ] as { id: SolarHistoryRange; label: string }[]
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    disabled={isLoadingPeriod}
                    onClick={() => handleSelectRange(r.id)}
                    style={{
                      padding: "0.28rem 0.7rem",
                      borderRadius: "var(--radius-full)",
                      fontSize: "0.75rem",
                      fontWeight: chartRange === r.id ? 700 : 500,
                      background: chartRange === r.id ? "var(--apple-blue)" : "rgba(255,255,255,0.06)",
                      color: chartRange === r.id ? "#fff" : "var(--apple-text-secondary)",
                      border: chartRange === r.id ? "1px solid var(--apple-blue)" : "1px solid var(--apple-border)",
                      cursor: "pointer",
                    }}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            {isLoadingPeriod ? (
              <div style={{ height: 290, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--apple-text-secondary)", fontSize: "0.85rem" }}>
                Cargando datos del periodo seleccionado...
              </div>
            ) : chartRange === "today" ? (
              <SemsGenerationStorageChart data={dailyCurve} />
            ) : chartRange === "yesterday" ? (
              <SemsGenerationStorageChart data={periodData?.hourlyCurve ?? dailyCurve} />
            ) : (
              <SolarMultiDayChart data={periodData?.dailyBars ?? []} />
            )}

            {/* Previsión próximos 3 días */}
            {solarForecast && (
              <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", marginTop: "0.85rem" }}>
                {solarForecast.days.map((d) => (
                  <div
                    key={d.date}
                    style={{
                      padding: "0.3rem 0.65rem",
                      borderRadius: "var(--radius-md)",
                      background: "var(--apple-surface-secondary)",
                      border: "1px solid var(--apple-border)",
                      fontSize: "0.74rem",
                    }}
                  >
                    <span style={{ color: "var(--apple-text-secondary)" }}>Previsión {d.label}: </span>
                    <strong style={{ color: "#ff9f0a" }}>{d.totalKwh.toFixed(1)} kWh</strong>
                    <span style={{ color: "var(--apple-text-tertiary)", marginLeft: "0.25rem" }}>({d.avgCloudCover}%☁️)</span>
                  </div>
                ))}
              </div>
            )}

            {/* Estrategia nocturna de batería */}
            <div
              style={{
                marginTop: "0.9rem",
                padding: "0.85rem 1rem",
                borderRadius: "var(--radius-md)",
                background: recs.batteryStrategy.shouldChargeTonight ? "rgba(255, 159, 10, 0.1)" : "rgba(48, 209, 88, 0.08)",
                border: recs.batteryStrategy.shouldChargeTonight ? "1px solid rgba(255, 159, 10, 0.35)" : "1px solid rgba(48, 209, 88, 0.25)",
              }}
            >
              <div style={{ fontSize: "0.82rem", fontWeight: 700, color: recs.batteryStrategy.shouldChargeTonight ? "#ff9f0a" : "#30d158" }}>
                🔋 Estrategia Batería esta noche: {recs.batteryStrategy.title}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--apple-text-secondary)", marginTop: "0.2rem", lineHeight: 1.45 }}>
                {recs.batteryStrategy.reason}
              </div>
            </div>
          </div>

          {/* Semáforo de Consumos */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0, marginBottom: "0.2rem" }}>
              🚦 Semáforo de Optimización Ahora
            </h3>
            <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: 0, marginBottom: "0.85rem" }}>
              {recs.generalSummary}
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(225px, 1fr))", gap: "0.75rem" }}>
              {[recs.ev, recs.heating, recs.pool, recs.washer, recs.dishwasher].map((rec) => (
                <div
                  key={rec.device}
                  style={{
                    padding: "0.9rem",
                    borderRadius: "var(--radius-md)",
                    background: "var(--apple-surface-secondary)",
                    border: "1px solid var(--apple-border)",
                    borderLeft: `4px solid ${rec.statusColor}`,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem" }}>
                    <span style={{ fontSize: "0.84rem", fontWeight: 700 }}>{rec.icon} {rec.title}</span>
                    <span style={{ fontSize: "0.66rem", padding: "0.1rem 0.45rem", borderRadius: "999px", background: `${rec.statusColor}22`, color: rec.statusColor, fontWeight: 700 }}>
                      {rec.statusLabel}
                    </span>
                  </div>
                  <p style={{ fontSize: "0.73rem", color: "var(--apple-text-secondary)", margin: "0.45rem 0", lineHeight: 1.4 }}>
                    {rec.tip}
                  </p>
                  <div style={{ fontSize: "0.7rem", color: "var(--apple-text-tertiary)" }}>⏰ {rec.bestHours}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── SUB-TAB 2: ENCHUFES INTELIGENTES & CONTROL DOMÓTICO ── */}
      {subTab === "control" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <PushNotificationsCard />
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1rem" }}>
              <div>
                <h3 style={{ fontSize: "0.98rem", fontWeight: 700, margin: 0 }}>
                  🔌 Tus Enchufes Inteligentes & Cargas Controlables
                </h3>
                <p style={{ fontSize: "0.75rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.15rem" }}>
                  Configura tus 3 enchufes Wi-Fi (coche 10 A + 2 radiadores) y tu Cecotec Ready Warm. Pulsa ⚙️ para editar cada dispositivo.
                </p>
              </div>

              <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                {(
                  [
                    { id: "general", label: "☀️ Autoconsumo" },
                    { id: "eco_charge", label: "🌙 Carga Valle" },
                    { id: "backup", label: "🛡️ Backup" },
                  ] as { id: GoodWeMode; label: string }[]
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled={!haSnapshot?.connected || isPending}
                    onClick={() => {
                      setFeedback(null);
                      startTransition(async () => {
                        try {
                          const res = await setGoodWeModeAction(m.id);
                          setFeedback(`✅ ${res.message}`);
                        } catch (err) {
                          setFeedback(`⚠️ ${err instanceof Error ? err.message : "Error cambiando modo"}`);
                        }
                      });
                    }}
                    style={{
                      padding: "0.3rem 0.65rem",
                      borderRadius: "var(--radius-full)",
                      fontSize: "0.73rem",
                      fontWeight: 600,
                      background: "rgba(255,255,255,0.06)",
                      color: "var(--apple-text-secondary)",
                      border: "1px solid var(--apple-border)",
                      cursor: haSnapshot?.connected ? "pointer" : "not-allowed",
                      opacity: haSnapshot?.connected ? 1 : 0.6,
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "0.85rem" }}>
              {plugs.map((plug) => {
                const liveDev = haSnapshot?.devices.find((d) => d.id === plug.id);
                const isEditing = editingPlugId === plug.id;
                const isOn = Boolean(liveDev?.isOn);
                const canToggle = Boolean(haSnapshot?.connected && liveDev?.available);

                return (
                  <div
                    key={plug.id}
                    style={{
                      padding: "0.95rem",
                      borderRadius: "var(--radius-md)",
                      background: "var(--apple-surface-secondary)",
                      border: isOn
                        ? "1px solid rgba(48, 209, 88, 0.5)"
                        : plug.status === "configured"
                        ? "1px solid rgba(10, 132, 255, 0.35)"
                        : "1px solid var(--apple-border)",
                      display: "flex",
                      flexDirection: "column",
                      gap: "0.6rem",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
                      <div>
                        <div style={{ fontSize: "0.88rem", fontWeight: 700, color: "var(--apple-text)" }}>
                          {liveDev?.icon || "🔌"} {plug.name}
                        </div>
                        <div style={{ fontSize: "0.72rem", color: "var(--apple-text-secondary)", marginTop: "0.15rem" }}>
                          {plug.brandModel} · Máx. {plug.maxAmps} A ({plug.maxWatts} W) · Prioridad #{plug.solarPriority}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!canToggle || isPending}
                        onClick={() => {
                          startTransition(async () => {
                            try {
                              const res = await toggleDomoticDeviceAction(plug.id as DomoticDeviceId, !isOn);
                              setFeedback(`✅ ${res.message}`);
                            } catch (err) {
                              setFeedback(`⚠️ ${err instanceof Error ? err.message : "Error"}`);
                            }
                          });
                        }}
                        style={{
                          padding: "0.25rem 0.7rem",
                          borderRadius: "999px",
                          fontSize: "0.72rem",
                          fontWeight: 700,
                          border: "none",
                          background: isOn ? "#30d158" : "rgba(255,255,255,0.08)",
                          color: isOn ? "#000" : "var(--apple-text-secondary)",
                          cursor: canToggle ? "pointer" : "not-allowed",
                          opacity: canToggle ? 1 : 0.55,
                        }}
                      >
                        {isOn ? "ON" : "OFF"}
                      </button>
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.72rem" }}>
                      <span
                        style={{
                          padding: "0.1rem 0.45rem",
                          borderRadius: "999px",
                          background: plug.status === "configured" ? "rgba(48, 209, 88, 0.14)" : "rgba(255, 159, 10, 0.14)",
                          color: plug.status === "configured" ? "#30d158" : "#ff9f0a",
                          fontWeight: 700,
                        }}
                      >
                        {plug.status === "configured" ? "🟢 Configurado" : "🟡 Pendiente de configurar"}
                      </span>

                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        {liveDev?.powerW != null && <strong style={{ color: "#ff9f0a" }}>⚡ {liveDev.powerW} W</strong>}
                        <button
                          type="button"
                          onClick={() => setEditingPlugId(isEditing ? null : plug.id)}
                          className="btn-ghost"
                          style={{ fontSize: "0.72rem", padding: "0.2rem 0.5rem", border: "1px solid var(--apple-border)", borderRadius: "var(--radius-md)" }}
                        >
                          {isEditing ? "Cerrar" : "⚙️ Configurar"}
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div
                        style={{
                          marginTop: "0.25rem",
                          paddingTop: "0.65rem",
                          borderTop: "1px solid var(--apple-border)",
                          display: "flex",
                          flexDirection: "column",
                          gap: "0.45rem",
                          fontSize: "0.74rem",
                        }}
                      >
                        <label style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                          <span style={{ color: "var(--apple-text-secondary)" }}>Nombre del enchufe / carga</span>
                          <input
                            className="input-field"
                            value={plug.name}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCfg((prev) => ({
                                ...prev,
                                smartPlugs: plugs.map((p) => (p.id === plug.id ? { ...p, name: val } : p)),
                              }));
                            }}
                            style={{ fontSize: "0.76rem", padding: "0.35rem 0.5rem" }}
                          />
                        </label>
                        <label style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                          <span style={{ color: "var(--apple-text-secondary)" }}>Marca / Modelo (ej. Shelly Plug S Gen3, Tapo P110)</span>
                          <input
                            className="input-field"
                            value={plug.brandModel}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCfg((prev) => ({
                                ...prev,
                                smartPlugs: plugs.map((p) => (p.id === plug.id ? { ...p, brandModel: val } : p)),
                              }));
                            }}
                            style={{ fontSize: "0.76rem", padding: "0.35rem 0.5rem" }}
                          />
                        </label>
                        <label style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                          <span style={{ color: "var(--apple-text-secondary)" }}>Entidad Home Assistant</span>
                          <input
                            className="input-field"
                            value={plug.haEntityId}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCfg((prev) => ({
                                ...prev,
                                smartPlugs: plugs.map((p) => (p.id === plug.id ? { ...p, haEntityId: val } : p)),
                              }));
                            }}
                            style={{ fontSize: "0.76rem", padding: "0.35rem 0.5rem" }}
                          />
                        </label>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.4rem" }}>
                          <label style={{ display: "flex", flexDirection: "column", gap: "0.15rem" }}>
                            <span style={{ color: "var(--apple-text-secondary)", fontSize: "0.68rem" }}>Máx. W</span>
                            <input
                              type="number"
                              className="input-field"
                              value={plug.maxWatts}
                              onChange={(e) => {
                                const val = Number(e.target.value) || 0;
                                setCfg((prev) => ({
                                  ...prev,
                                  smartPlugs: plugs.map((p) => (p.id === plug.id ? { ...p, maxWatts: val } : p)),
                                }));
                              }}
                              style={{ fontSize: "0.75rem", padding: "0.3rem 0.45rem" }}
                            />
                          </label>
                          <label style={{ display: "flex", flexDirection: "column", gap: "0.15rem" }}>
                            <span style={{ color: "var(--apple-text-secondary)", fontSize: "0.68rem" }}>Máx. A</span>
                            <input
                              type="number"
                              className="input-field"
                              value={plug.maxAmps}
                              onChange={(e) => {
                                const val = Number(e.target.value) || 0;
                                setCfg((prev) => ({
                                  ...prev,
                                  smartPlugs: plugs.map((p) => (p.id === plug.id ? { ...p, maxAmps: val } : p)),
                                }));
                              }}
                              style={{ fontSize: "0.75rem", padding: "0.3rem 0.45rem" }}
                            />
                          </label>
                          <label style={{ display: "flex", flexDirection: "column", gap: "0.15rem" }}>
                            <span style={{ color: "var(--apple-text-secondary)", fontSize: "0.68rem" }}>Prioridad</span>
                            <input
                              type="number"
                              min={1}
                              max={6}
                              className="input-field"
                              value={plug.solarPriority}
                              onChange={(e) => {
                                const val = Number(e.target.value) || 1;
                                setCfg((prev) => ({
                                  ...prev,
                                  smartPlugs: plugs.map((p) => (p.id === plug.id ? { ...p, solarPriority: val } : p)),
                                }));
                              }}
                              style={{ fontSize: "0.75rem", padding: "0.3rem 0.45rem" }}
                            />
                          </label>
                        </div>

                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "0.3rem" }}>
                          <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", cursor: "pointer" }}>
                            <input
                              type="checkbox"
                              checked={plug.status === "configured"}
                              onChange={(e) => {
                                const nextSt = e.target.checked ? "configured" : "pending";
                                setCfg((prev) => ({
                                  ...prev,
                                  smartPlugs: plugs.map((p) => (p.id === plug.id ? { ...p, status: nextSt } : p)),
                                }));
                              }}
                            />
                            <span>Marcar como configurado</span>
                          </label>

                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => {
                              updatePlug(plug.id, plug);
                              setEditingPlugId(null);
                            }}
                            className="btn-primary"
                            style={{ fontSize: "0.74rem", padding: "0.3rem 0.75rem" }}
                          >
                            Guardar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Reglas del Piloto Automático */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0, marginBottom: "0.75rem" }}>
              🤖 Reglas de Piloto Automático Solar
            </h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: "0.65rem", fontSize: "0.78rem" }}>
              {(
                [
                  { key: "autoSurplusRadiators", label: `Encender radiadores Wi-Fi solo con excedente > ${cfg.surplusThresholdW} W` },
                  { key: "autoNightBatteryCharge", label: "Activar carga batería en Valle P3 si mañana < 10 kWh" },
                  { key: "protectValleyPowerLimit", label: `Proteger potencia nocturna P2 (5,1 kW · EV máx. ${cfg.evMaxAmps} A)` },
                  { key: "pushOpportunityAlerts", label: "Avisarme por push cuando sobre sol (lavadora, coche, etc.)" },
                ] as const
              ).map((rule) => (
                <label key={rule.key} style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={Boolean(cfg[rule.key])}
                    disabled={isPending}
                    onChange={(e) => saveConfigPatch({ [rule.key]: e.target.checked })}
                  />
                  <span>{rule.label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── SUB-TAB 3: CONFIGURACIÓN DE LA INSTALACIÓN ENERGÉTICA ── */}
      {subTab === "setup" && (
        <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
          <h3 style={{ fontSize: "0.98rem", fontWeight: 700, margin: 0, marginBottom: "0.25rem" }}>
            ⚙️ Parámetros de tu Instalación Fotovoltaica & Batería
          </h3>
          <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: 0, marginBottom: "1rem" }}>
            Estos parámetros se guardan en Supabase y alimentan la curva estilo SEMS+, la previsión solar y el piloto automático.
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "0.85rem", marginBottom: "1rem" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.76rem" }}>
              <span style={{ color: "var(--apple-text-secondary)" }}>Potencia pico placas (kWp)</span>
              <input
                type="number"
                step="0.01"
                className="input-field"
                value={cfg.plantPeakKwp ?? 5.94}
                onChange={(e) => setCfg((p) => ({ ...p, plantPeakKwp: Number(e.target.value) || 5.94 }))}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.76rem" }}>
              <span style={{ color: "var(--apple-text-secondary)" }}>Capacidad Batería (kWh)</span>
              <input
                type="number"
                step="0.1"
                className="input-field"
                value={cfg.batteryCapacityKwh ?? 8.3}
                onChange={(e) => setCfg((p) => ({ ...p, batteryCapacityKwh: Number(e.target.value) || 8.3 }))}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.76rem" }}>
              <span style={{ color: "var(--apple-text-secondary)" }}>Reserva mínima batería (% DoD)</span>
              <input
                type="number"
                min={5}
                max={50}
                className="input-field"
                value={cfg.minReserveSoc ?? 20}
                onChange={(e) => setCfg((p) => ({ ...p, minReserveSoc: Number(e.target.value) || 20 }))}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.76rem" }}>
              <span style={{ color: "var(--apple-text-secondary)" }}>Umbral excedente radiadores (W)</span>
              <input
                type="number"
                step="100"
                className="input-field"
                value={cfg.surplusThresholdW}
                onChange={(e) => setCfg((p) => ({ ...p, surplusThresholdW: Number(e.target.value) || 1500 }))}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.76rem" }}>
              <span style={{ color: "var(--apple-text-secondary)" }}>Inclinación tejado (°)</span>
              <input
                type="number"
                className="input-field"
                value={cfg.tiltDeg ?? 28}
                onChange={(e) => setCfg((p) => ({ ...p, tiltDeg: Number(e.target.value) || 28 }))}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.76rem" }}>
              <span style={{ color: "var(--apple-text-secondary)" }}>Orientación (-45° = Sureste)</span>
              <input
                type="number"
                className="input-field"
                value={cfg.azimuthDeg ?? -45}
                onChange={(e) => setCfg((p) => ({ ...p, azimuthDeg: Number(e.target.value) || -45 }))}
              />
            </label>
          </div>

          <button
            type="button"
            disabled={isPending}
            onClick={() => saveConfigPatch(cfg, "Parámetros de la instalación guardados.")}
            className="btn-primary"
            style={{ fontSize: "0.82rem", padding: "0.45rem 1.1rem" }}
          >
            💾 Guardar Configuración de Instalación
          </button>

          {/* Estado de Conectores */}
          <div style={{ marginTop: "1.25rem", paddingTop: "1rem", borderTop: "1px solid var(--apple-border)", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.75rem", fontSize: "0.76rem" }}>
            <div style={{ padding: "0.8rem", borderRadius: "var(--radius-md)", background: "var(--apple-surface-secondary)", border: "1px solid var(--apple-border)" }}>
              <strong>☀️ GoodWe SEMS+ Cloud</strong>
              <div style={{ marginTop: "0.25rem", color: semsTelemetry?.data ? "#30d158" : "#ff9f0a" }}>
                {semsTelemetry?.data ? "🟢 Conectado y recibiendo datos" : semsTelemetry?.configured ? `🟡 Configurado (${semsTelemetry.error || "sin respuesta aún"})` : "⚪ Pendiente de SEMS_ACCOUNT / SEMS_STATION_ID"}
              </div>
            </div>
            <div style={{ padding: "0.8rem", borderRadius: "var(--radius-md)", background: "var(--apple-surface-secondary)", border: "1px solid var(--apple-border)" }}>
              <strong>🐙 Octopus Energy España</strong>
              <div style={{ marginTop: "0.25rem", color: octopusSnapshot?.data ? "#30d158" : "#ff9f0a" }}>
                {octopusSnapshot?.data ? `🟢 Conectado · Wallet ${octopusSnapshot.data.solarWalletEur.toFixed(2)} €` : octopusSnapshot?.configured ? `🟡 Configurado (${octopusSnapshot.error || "sin respuesta aún"})` : "⚪ Pendiente de OCTOPUS_EMAIL / OCTOPUS_PASSWORD"}
              </div>
            </div>
            <div style={{ padding: "0.8rem", borderRadius: "var(--radius-md)", background: "var(--apple-surface-secondary)", border: "1px solid var(--apple-border)" }}>
              <strong>🏠 Home Assistant (Mini PC Win11 Pro)</strong>
              <div style={{ marginTop: "0.25rem", color: haSnapshot?.connected ? "#30d158" : "var(--apple-text-secondary)" }}>
                {haSnapshot?.connected ? "🟢 Conectado (Control local activo)" : "⚪ Pendiente de montar HA en Mini PC y añadir HA_URL + HA_TOKEN"}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── SUB-TAB 4: TIPS COMPRA, SEGUROS Y GARANTÍAS ── */}
      {subTab === "tips" && (
        <TipsModule
          energyContracts={energyContracts}
          insurances={insurances}
          warranties={warranties}
          priceComparisons={priceComparisons}
        />
      )}
    </div>
  );
}
