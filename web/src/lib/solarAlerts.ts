import type { TariffPrices } from "./energyShared";

export type OpportunityKind = "ev_charge" | "appliances";

export type OpportunityAlert = {
  kind: OpportunityKind;
  title: string;
  body: string;
  tag: string;
  cooldownMs: number;
};

export type OpportunityInput = {
  pvPowerW: number;
  houseLoadW: number;
  batterySoc: number;
  gridPowerW: number; // negativo = exportando
  evCharging: boolean;
  hour: number; // hora local (Europe/Madrid)
  prices: Pick<TariffPrices, "p1" | "p2" | "surplus">;
};

const EV_WATTS = 2300; // enchufe a 10 A

const es = (n: number, d = 1) => n.toFixed(d).replace(".", ",");

/**
 * Detecta ventanas en las que consumir en casa es más rentable que verter a red.
 * Función pura: el enfriamiento (cooldown) lo aplica quien la llama.
 */
export function evaluateOpportunityAlert(input: OpportunityInput): OpportunityAlert | null {
  const { pvPowerW, houseLoadW, batterySoc, gridPowerW, evCharging, hour, prices } = input;
  if (hour < 9 || hour >= 19) return null;

  const exportW = Math.max(0, -gridPowerW);
  const potentialW = Math.max(exportW, batterySoc >= 95 ? Math.max(0, pvPowerW - houseLoadW) : 0);
  const gainPerKwh = Math.max(0, prices.p2 - prices.surplus);

  if (!evCharging && batterySoc >= 95 && potentialW >= EV_WATTS) {
    return {
      kind: "ev_charge",
      title: "🚗 Buen momento para cargar el coche",
      body: `Sobran ${es(potentialW / 1000)} kW de sol y la batería está al ${batterySoc}%. Enchúfalo (10 A ≈ 2,3 kW): cada kWh te cuesta ${es(prices.surplus, 2)} € en vez de ${es(prices.p2, 2)} €.`,
      tag: "solar-ev",
      cooldownMs: 4 * 3600_000,
    };
  }

  if (batterySoc >= 90 && potentialW >= 1200) {
    return {
      kind: "appliances",
      title: "☀️ Excedente solar: pon la lavadora",
      body: `Estás vertiendo ${es(potentialW / 1000)} kW a ${es(prices.surplus, 2)} €/kWh con la batería al ${batterySoc}%. Lavadora, lavavajillas o secadora ahora: ahorras ~${es(gainPerKwh, 2)} €/kWh.`,
      tag: "solar-appliances",
      cooldownMs: 3 * 3600_000,
    };
  }

  return null;
}
