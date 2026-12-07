"use client";

import dynamic from "next/dynamic";

const Placeholder = () => <div style={{ height: 220 }} aria-hidden="true" />;

// Recharts se carga bajo demanda (solo cliente) para no engordar el bundle inicial.
export const CategoryDonutChart = dynamic(
  () => import("./Charts").then((m) => m.CategoryDonutChart),
  { ssr: false, loading: Placeholder },
);
export const MonthCompareChart = dynamic(
  () => import("./Charts").then((m) => m.MonthCompareChart),
  { ssr: false, loading: Placeholder },
);
export const EnergyCostChart = dynamic(
  () => import("./Charts").then((m) => m.EnergyCostChart),
  { ssr: false, loading: Placeholder },
);
export const MonthlyEvolutionChart = dynamic(
  () => import("./Charts").then((m) => m.MonthlyEvolutionChart),
  { ssr: false, loading: Placeholder },
);
export const ExpenseBreakdownEvolutionChart = dynamic(
  () => import("./Charts").then((m) => m.ExpenseBreakdownEvolutionChart),
  { ssr: false, loading: Placeholder },
);
export const SolarForecastChart = dynamic(
  () => import("./Charts").then((m) => m.SolarForecastChart),
  { ssr: false, loading: Placeholder },
);
export const SemsGenerationStorageChart = dynamic(
  () => import("./Charts").then((m) => m.SemsGenerationStorageChart),
  { ssr: false, loading: Placeholder },
);
export const SolarMultiDayChart = dynamic(
  () => import("./Charts").then((m) => m.SolarMultiDayChart),
  { ssr: false, loading: Placeholder },
);
