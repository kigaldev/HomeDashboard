"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MonthlyEvolutionItem } from "@/lib/repo";
import type { SolarHourPoint, DailyEnergyCurvePoint, MultiDaySolarBar } from "@/lib/solarForecast";

// Mismos acentos que las variables --apple-* de globals.css
// (los atributos SVG de Recharts no resuelven var() de forma fiable).
const PALETTE = ["#0071e3", "#34c759", "#ff9500", "#af52de", "#30b0c7", "#ff3b30", "#5856d6"];

const tickStyle = { fill: "#a1a1a6", fontSize: 12, fontWeight: 500 };
const tooltipStyle = {
  background: "rgba(22, 24, 30, 0.94)",
  backgroundColor: "rgba(22, 24, 30, 0.94)",
  backdropFilter: "blur(20px)",
  WebkitBackdropFilter: "blur(20px)",
  border: "1px solid rgba(255, 255, 255, 0.16)",
  borderRadius: 14,
  color: "#ffffff",
  fontSize: 12,
  fontWeight: 600,
  boxShadow: "0 8px 32px rgba(0,0,0,0.45)",
};

export function CategoryDonutChart({
  data,
  onSelectCategory,
}: {
  data: { category: string; total: number }[];
  onSelectCategory?: (category: string) => void;
}) {
  return (
    <div
      style={{ width: "100%", height: 220, cursor: onSelectCategory ? "pointer" : "default" }}
      role="img"
      aria-label="Gasto por categoría"
    >
      <ResponsiveContainer>
        <PieChart>
          <Pie
            data={data}
            dataKey="total"
            nameKey="category"
            innerRadius={55}
            outerRadius={90}
            paddingAngle={2}
            stroke="none"
            onClick={(entry) => {
              const cat = (entry as unknown as { category?: string })?.category;
              if (onSelectCategory && cat) {
                onSelectCategory(cat);
              }
            }}
          >
            {data.map((_, i) => (
              <Cell
                key={i}
                fill={PALETTE[i % PALETTE.length]}
                cursor={onSelectCategory ? "pointer" : "default"}
              />
            ))}
          </Pie>
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(v) => `${Number(v).toFixed(2)} €`}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MonthCompareChart({
  last,
  current,
  lastLabel = "Mes anterior",
  currentLabel = "Mes actual",
}: {
  last: number;
  current: number;
  lastLabel?: string;
  currentLabel?: string;
}) {
  const data = [
    { name: lastLabel, total: last },
    { name: currentLabel, total: current },
  ];
  return (
    <div style={{ width: "100%", height: 220 }} role="img" aria-label="Gasto mensual comparado">
      <ResponsiveContainer>
        <BarChart
          data={data}
          margin={{ top: 34, right: 16, left: -10, bottom: 0 }}
        >
          <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.07)" />
          <XAxis dataKey="name" tick={tickStyle} axisLine={false} tickLine={false} />
          <YAxis
            tick={tickStyle}
            axisLine={false}
            tickLine={false}
            domain={[0, (dataMax: number) => Math.max(10, Math.ceil(dataMax * 1.35))]}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: "rgba(255,255,255,0.06)" }}
            formatter={(v) => `${Number(v).toFixed(2)} €`}
          />
          <Bar dataKey="total" radius={[8, 8, 0, 0]}>
            <LabelList
              dataKey="total"
              position="top"
              fill="#ffffff"
              fontSize={13}
              fontWeight={700}
              offset={10}
              formatter={(v) => `${Number(v).toFixed(2)} €`}
            />
            <Cell fill="#636366" />
            <Cell fill="#0a84ff" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function EnergyCostChart({
  data,
}: {
  data: { name: string; cost: number }[];
}) {
  return (
    <div style={{ width: "100%", height: 220 }} role="img" aria-label="Coste energético estimado por uso">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="rgba(128,128,128,0.2)" />
          <XAxis dataKey="name" tick={tickStyle} axisLine={false} tickLine={false} />
          <YAxis tick={tickStyle} axisLine={false} tickLine={false} />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: "rgba(128,128,128,0.1)" }}
            formatter={(v) => `${Number(v).toFixed(2)} €`}
          />
          <Bar dataKey="cost" radius={[8, 8, 0, 0]}>
            {data.map((_, i) => (
              <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MonthlyEvolutionChart({
  data,
  onSelectMonth,
}: {
  data: MonthlyEvolutionItem[];
  onSelectMonth?: (month: string) => void;
}) {
  return (
    <div style={{ width: "100%", height: 240 }} role="img" aria-label="Comparativa mensual de ingresos y gastos">
      <ResponsiveContainer>
        <BarChart
          data={data}
          margin={{ top: 16, right: 12, left: -10, bottom: 0 }}
          onClick={(state) => {
            const payload = (state as unknown as { activePayload?: { payload?: MonthlyEvolutionItem }[] })?.activePayload?.[0]?.payload;
            if (onSelectMonth && payload?.month) {
              onSelectMonth(payload.month);
            }
          }}
        >
          <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.07)" />
          <XAxis dataKey="label" tick={tickStyle} axisLine={false} tickLine={false} />
          <YAxis
            tick={tickStyle}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => `${Math.round(Number(v))}€`}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: "rgba(255,255,255,0.05)" }}
            formatter={(value, name) => {
              const label = name === "income" ? "Ingresos" : "Gastos";
              return [`${Number(value).toFixed(2)} €`, label];
            }}
            labelFormatter={(label, payload) => {
              const item = payload?.[0]?.payload as MonthlyEvolutionItem | undefined;
              if (!item) return String(label);
              const sign = item.savings >= 0 ? "+" : "";
              return `${item.label} · Ahorro: ${sign}${item.savings.toFixed(2)} € (${item.savings_rate.toFixed(1)}%)`;
            }}
          />
          <Legend
            wrapperStyle={{ fontSize: 12, paddingTop: 4 }}
            formatter={(val: string) => (val === "income" ? "Ingresos" : "Gastos")}
          />
          <Bar
            dataKey="income"
            name="income"
            fill="#30d158"
            radius={[6, 6, 0, 0]}
            cursor={onSelectMonth ? "pointer" : "default"}
          />
          <Bar
            dataKey="expenses"
            name="expenses"
            fill="#0a84ff"
            radius={[6, 6, 0, 0]}
            cursor={onSelectMonth ? "pointer" : "default"}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ExpenseBreakdownEvolutionChart({
  data,
  onSelectMonth,
}: {
  data: MonthlyEvolutionItem[];
  onSelectMonth?: (month: string) => void;
}) {
  return (
    <div style={{ width: "100%", height: 240 }} role="img" aria-label="Composición del gasto por mes">
      <ResponsiveContainer>
        <BarChart
          data={data}
          margin={{ top: 16, right: 12, left: -10, bottom: 0 }}
          onClick={(state) => {
            const payload = (state as unknown as { activePayload?: { payload?: MonthlyEvolutionItem }[] })?.activePayload?.[0]?.payload;
            if (onSelectMonth && payload?.month) {
              onSelectMonth(payload.month);
            }
          }}
        >
          <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.07)" />
          <XAxis dataKey="label" tick={tickStyle} axisLine={false} tickLine={false} />
          <YAxis
            tick={tickStyle}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => `${Math.round(Number(v))}€`}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: "rgba(255,255,255,0.05)" }}
            formatter={(value, name) => {
              const labels: Record<string, string> = {
                recurring_total: "Fijos & Hipoteca",
                insurances_total: "Seguros",
                utilities_total: "Suministros",
                receipts_total: "Tickets & Compras",
              };
              return [`${Number(value).toFixed(2)} €`, labels[String(name)] ?? String(name)];
            }}
            labelFormatter={(label, payload) => {
              const item = payload?.[0]?.payload as MonthlyEvolutionItem | undefined;
              return item ? `${item.label} · Total: ${item.expenses.toFixed(2)} €` : String(label);
            }}
          />
          <Legend
            wrapperStyle={{ fontSize: 12, paddingTop: 4 }}
            formatter={(val: string) => {
              const labels: Record<string, string> = {
                recurring_total: "Fijos",
                insurances_total: "Seguros",
                utilities_total: "Suministros",
                receipts_total: "Tickets",
              };
              return labels[String(val)] ?? String(val);
            }}
          />
          <Bar dataKey="recurring_total" stackId="exp" fill="#5856d6" cursor={onSelectMonth ? "pointer" : "default"} />
          <Bar dataKey="insurances_total" stackId="exp" fill="#34c759" cursor={onSelectMonth ? "pointer" : "default"} />
          <Bar dataKey="utilities_total" stackId="exp" fill="#ff9500" cursor={onSelectMonth ? "pointer" : "default"} />
          <Bar
            dataKey="receipts_total"
            stackId="exp"
            fill="#0071e3"
            radius={[6, 6, 0, 0]}
            cursor={onSelectMonth ? "pointer" : "default"}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SolarForecastChart({
  data,
}: {
  data: SolarHourPoint[];
}) {
  return (
    <div style={{ width: "100%", height: 220 }} role="img" aria-label="Previsión horaria de producción solar">
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 14, right: 12, left: -12, bottom: 0 }}>
          <defs>
            <linearGradient id="solarAreaFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#ff9f0a" stopOpacity={0.55} />
              <stop offset="95%" stopColor="#ff9f0a" stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.07)" />
          <XAxis dataKey="hour" tick={tickStyle} axisLine={false} tickLine={false} interval={2} />
          <YAxis
            tick={tickStyle}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => `${Number(v).toFixed(1)}kW`}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value: unknown) => [`${Number(value).toFixed(2)} kW`, "Producción estimada"]}
            labelFormatter={(label: unknown, payload: readonly { payload?: SolarHourPoint }[]) => {
              const pt = payload?.[0]?.payload;
              return pt ? `${String(label)} · ${pt.gtiWm2} W/m² · ${pt.cloudCover}% nubes` : String(label);
            }}
          />
          <Area
            type="monotone"
            dataKey="kw"
            stroke="#ff9f0a"
            strokeWidth={2.5}
            fill="url(#solarAreaFill)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SemsGenerationStorageChart({
  data,
}: {
  data: DailyEnergyCurvePoint[];
}) {
  return (
    <div style={{ width: "100%", height: 290 }} role="img" aria-label="Gráfico de generación solar, consumo y almacenamiento de batería estilo SEMS+">
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 14, right: 6, left: -12, bottom: 0 }}>
          <defs>
            <linearGradient id="semsPvFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#ff9f0a" stopOpacity={0.55} />
              <stop offset="95%" stopColor="#ff9f0a" stopOpacity={0.03} />
            </linearGradient>
            <linearGradient id="semsLoadFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#0a84ff" stopOpacity={0.35} />
              <stop offset="95%" stopColor="#0a84ff" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.07)" />
          <XAxis dataKey="hour" tick={tickStyle} axisLine={false} tickLine={false} interval={2} />
          <YAxis
            yAxisId="kw"
            tick={tickStyle}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => `${Number(v).toFixed(1)}kW`}
          />
          <YAxis
            yAxisId="soc"
            orientation="right"
            domain={[0, 100]}
            tick={{ ...tickStyle, fill: "#30d158" }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => `${Math.round(Number(v))}%`}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value: unknown, name: unknown) => {
              const key = String(name);
              const num = Number(value);
              if (key === "batterySoc") return [`${Math.round(num)} %`, "🔋 Batería SoC"];
              if (key === "pvKw") return [`${num.toFixed(2)} kW`, "☀️ Generación PV"];
              if (key === "loadKw") return [`${num.toFixed(2)} kW`, "🏠 Consumo Casa"];
              if (key === "gridKw") {
                return [
                  num < 0 ? `${Math.abs(num).toFixed(2)} kW (Vertiendo)` : `${num.toFixed(2)} kW (Import.)`,
                  "🔌 Red Octopus",
                ];
              }
              return [String(value), key];
            }}
          />
          <Legend
            wrapperStyle={{ fontSize: 12, paddingTop: 6 }}
            formatter={(val: string) => {
              const map: Record<string, string> = {
                pvKw: "☀️ Generación PV (kW)",
                loadKw: "🏠 Consumo Casa (kW)",
                batterySoc: "🔋 Batería (% SoC)",
                gridKw: "🔌 Red (kW)",
              };
              return map[val] ?? val;
            }}
          />
          <Area
            yAxisId="kw"
            type="monotone"
            dataKey="pvKw"
            name="pvKw"
            stroke="#ff9f0a"
            strokeWidth={2.4}
            fill="url(#semsPvFill)"
          />
          <Area
            yAxisId="kw"
            type="monotone"
            dataKey="loadKw"
            name="loadKw"
            stroke="#0a84ff"
            strokeWidth={2}
            fill="url(#semsLoadFill)"
          />
          <Line
            yAxisId="kw"
            type="monotone"
            dataKey="gridKw"
            name="gridKw"
            stroke="#bf5af2"
            strokeWidth={1.6}
            strokeDasharray="4 4"
            dot={false}
          />
          <Line
            yAxisId="soc"
            type="monotone"
            dataKey="batterySoc"
            name="batterySoc"
            stroke="#30d158"
            strokeWidth={2.8}
            dot={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SolarMultiDayChart({
  data,
}: {
  data: MultiDaySolarBar[];
}) {
  return (
    <div style={{ width: "100%", height: 290 }} role="img" aria-label="Histórico diario de generación solar y consumo">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 14, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.07)" />
          <XAxis dataKey="label" tick={tickStyle} axisLine={false} tickLine={false} />
          <YAxis
            tick={tickStyle}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => `${Math.round(Number(v))}kWh`}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: "rgba(255,255,255,0.05)" }}
            formatter={(value: unknown, name: unknown) => {
              const key = String(name);
              const num = Number(value);
              if (key === "generationKwh") return [`${num.toFixed(1)} kWh`, "☀️ Generación PV"];
              if (key === "loadKwh") return [`${num.toFixed(1)} kWh`, "🏠 Consumo Casa"];
              if (key === "exportKwh") return [`${num.toFixed(1)} kWh`, "🔌 Excedentes (0,07 €)"];
              return [`${num.toFixed(1)} kWh`, key];
            }}
            labelFormatter={(label: unknown, payload: readonly { payload?: MultiDaySolarBar }[]) => {
              const b = payload?.[0]?.payload;
              return b
                ? `${b.date}${b.cloudCover != null ? ` · ${b.cloudCover}% nubes` : ""}`
                : String(label);
            }}
          />
          <Legend
            wrapperStyle={{ fontSize: 12, paddingTop: 6 }}
            formatter={(val: string) => {
              const map: Record<string, string> = {
                generationKwh: "☀️ Generación PV (kWh)",
                loadKwh: "🏠 Consumo (kWh)",
                exportKwh: "🔌 Excedentes (kWh)",
              };
              return map[val] ?? val;
            }}
          />
          <Bar dataKey="generationKwh" name="generationKwh" fill="#ff9f0a" radius={[5, 5, 0, 0]} />
          <Bar dataKey="loadKwh" name="loadKwh" fill="#0a84ff" radius={[5, 5, 0, 0]} />
          <Bar dataKey="exportKwh" name="exportKwh" fill="#30d158" radius={[5, 5, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
