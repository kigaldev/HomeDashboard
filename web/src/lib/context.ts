import "server-only";
import { addDays, ageLabel, isoDate, longDate, timeOf } from "./dates";
import {
  getEventsBetween, getHealthUpcoming, getMembers, getOpenTasks, getSchoolMenu,
  getSchoolRun, getShopping, getStores, getEnergyContracts, type Member,
} from "./repo";
import { getWeather, kidsOutfit, weatherLabel } from "./weather";
import { ensureDinnerPlans } from "./dinners";
import { getEnergyRecommendations } from "./energy";
import { getSolarForecast } from "./solarForecast";
import { getSemsTelemetry } from "./sems";
import { getHomeAssistantSnapshot } from "./homeAssistant";

/** Fotografía de un día: la usan el briefing, el chat IA y el bot. */
export async function daySnapshot(date: string) {
  const [
    members, events, run, schoolMenu, tasks, health, weather, dinners, shopping, stores,
    energyContracts, solarForecast, semsTelemetry, haSnapshot,
  ] = await Promise.all([
    getMembers(), getEventsBetween(date, addDays(date, 1)), getSchoolRun(date), getSchoolMenu(date),
    getOpenTasks(), getHealthUpcoming(14), getWeather(), ensureDinnerPlans(date), getShopping(), getStores(),
    getEnergyContracts(),
    getSolarForecast().catch(() => null),
    getSemsTelemetry().catch(() => null),
    getHomeAssistantSnapshot().catch(() => null),
  ]);
  const byId = new Map(members.map((m) => [m.id, m]));
  const name = (id: number | null | undefined) =>
    id !== null && id !== undefined ? byId.get(id)?.name ?? (id === 0 ? "Ambos" : "?") : "Ambos";
  const day = weather?.days.find((d) => d.date === date) ?? null;
  const birthdays = members.filter((m) => m.birthdate && m.birthdate.slice(5) === date.slice(5));
  const tasksDue = tasks.filter((t) => !t.done && (!t.due_date || t.due_date <= date));
  const lunch = schoolMenu?.lunch ?? null;
  const dinnerRec = schoolMenu?.dinner_recommendation ?? null;
  const liveSolar = haSnapshot?.goodweLive ?? semsTelemetry?.data ?? null;
  const energyRecs = getEnergyRecommendations(
    energyContracts,
    day,
    new Date(),
    liveSolar
      ? {
          pvPowerW: liveSolar.pvPowerW,
          houseLoadW: liveSolar.houseLoadW,
          batterySoc: liveSolar.batterySoc,
          batteryPowerW: liveSolar.batteryPowerW,
          gridPowerW: liveSolar.gridPowerW,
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

  return {
    date, members, byId, name, events, run, lunch, dinnerRec, tasksDue, health, day, dinners, shopping, stores, birthdays,
    energyContracts, energyRecs, solarForecast, liveSolar,
  };
}

export type Snapshot = Awaited<ReturnType<typeof daySnapshot>>;

/** Versión texto compacta para el contexto del LLM. */
export function snapshotText(s: Snapshot): string {
  const L: string[] = [];
  L.push(`Fecha: ${longDate(s.date)} (${s.date})`);
  L.push(
    "Familia: " +
      s.members.map((m: Member) => `${m.name} (${m.role === "child" ? "niño/a " + ageLabel(m.birthdate) : "adulto"})`).join(", "),
  );
  if (s.day) {
    const w = weatherLabel(s.day.code);
    L.push(`Tiempo: ${w.text}, ${s.day.tMin}°–${s.day.tMax}°, lluvia ${s.day.rainProb}%. Ropa niños: ${kidsOutfit(s.day).join("; ")}`);
  }
  if (s.energyRecs) {
    const tp = s.energyRecs.tariffPrices;
    const gasKwh = s.energyRecs.gasContract?.energy_price_kwh ?? 0.0899;
    L.push(
      `Energía y Solar (Octopus Solar 2.0TD + GoodWe 5,94 kWp / 8,3 kWh): Tramo actual ${s.energyRecs.periodInfo.name} ${s.energyRecs.periodInfo.period} (${s.energyRecs.periodInfo.priceKwh.toFixed(3)} €/kWh). Precios: P1 ${tp.p1} / P2 ${tp.p2} / P3 ${tp.p3} / Excedentes ${tp.surplus} €/kWh. Gas a ${gasKwh} €/kWh.`
    );
    if (s.solarForecast) {
      L.push(
        `Previsión solar Salamanca: Hoy ${s.solarForecast.todayTotalKwh.toFixed(1)} kWh · Mañana ${s.solarForecast.tomorrowTotalKwh.toFixed(1)} kWh. Estrategia batería: ${s.energyRecs.batteryStrategy.title}.`
      );
    }
    if (s.liveSolar) {
      L.push(
        `Telemetría solar en vivo: PV ${s.liveSolar.pvPowerW} W · Casa ${s.liveSolar.houseLoadW} W · Batería ${s.liveSolar.batterySoc}% · Red ${s.liveSolar.gridPowerW} W.`
      );
    }
    L.push(
      `Recomendaciones hoy: Coche Eléctrico (${s.energyRecs.ev.statusLabel}) | Lavadora (${s.energyRecs.washer.statusLabel}) | Calefacción (${s.energyRecs.heating.statusLabel}).`
    );
  }
  if (s.run) {
    const runParts = [`lleva mañana: ${s.name(s.run.dropoff_id)}`];
    if (s.run.pickup_noon_id !== null && s.run.pickup_noon_id !== undefined) {
      runParts.push(`recoge mediodía: ${s.name(s.run.pickup_noon_id)}`);
    }
    runParts.push(`recoge tarde: ${s.name(s.run.pickup_id)}`);
    L.push(`Cole: ${runParts.join(", ")}${s.run.note ? ` (${s.run.note})` : ""}`);
  }
  L.push(`Menú del cole: ${s.lunch ?? "sin datos"}${s.dinnerRec ? ` (Cena recomendada *: ${s.dinnerRec})` : ""}`);
  L.push(
    "Agenda: " +
      (s.events.length
        ? s.events.map((e) => `${e.all_day ? "todo el día" : timeOf(e.starts_at)} ${e.title}${e.member_id ? ` [${s.name(e.member_id)}]` : ""}`).join("; ")
        : "nada"),
  );
  L.push("Tareas pendientes: " + (s.tasksDue.map((t) => `${t.title} [${s.name(t.assignee_id)}]`).join("; ") || "ninguna"));
  L.push(
    "Salud próximos 14 días: " +
      (s.health.map((h) => `${h.title} (${s.name(h.member_id)}${h.due_date ? ", " + h.due_date : ""})`).join("; ") || "nada"),
  );
  L.push("Cenas propuestas: " + s.dinners.map((d) => `${d.option === "mambo" ? "Mambo" : "Estándar"}: ${d.title}`).join(" | "));
  L.push("Lista de la compra: " + (s.shopping.filter((i) => !i.checked).map((i) => i.name).join(", ") || "vacía"));
  if (s.birthdays.length) L.push("Cumpleaños hoy: " + s.birthdays.map((m) => m.name).join(", "));
  return L.join("\n");
}

export const today = () => isoDate();
