"use client";

import { useState, useTransition, useEffect } from "react";
import type {
  Receipt,
  PerishableAlert,
  PriceComparison,
  HabitInsight,
  EnergyContract,
  FamilyInsurance,
  Warranty,
  UtilityBill,
  MonthlyExpenses,
  RecurringExpense,
  MonthlyIncome,
  MonthlyEvolutionItem,
  Member,
  SolarAutomationConfig,
  SavingsSnapshot,
} from "@/lib/repo";
import type { DayWeather } from "@/lib/weather";
import type { SolarForecast } from "@/lib/solarForecast";
import type { SemsResult } from "@/lib/sems";
import type { OctopusResult } from "@/lib/octopus";
import type { HomeAssistantSnapshot, DomoticDeviceId, GoodWeMode } from "@/lib/homeAssistant";
import type { ReceiptReconciliationResult } from "@/lib/receiptShared";
import { getEnergyRecommendations, SOLAR_PLANT_CONFIG } from "@/lib/energyShared";
import {
  processReceiptAction,
  processReceiptImageAction,
  markPerishableConsumedAction,
  seedDemoReceiptsAction,
  updateEnergyContractAction,
  ingestEnergyBillTextAction,
  ingestEnergyBillImageAction,
  addFamilyInsuranceAction,
  deleteFamilyInsuranceAction,
  addWarrantyAction,
  deleteWarrantyAction,
  deleteReceiptAction,
  deleteUtilityBillAction,
  toggleRecurringExpenseActiveAction,
  deleteRecurringExpenseAction,
  updateReceiptItemCategoryAction,
  deleteMonthlyIncomeAction,
  copyIncomesToMonthAction,
  deleteSavingsMovementAction,
  toggleDomoticDeviceAction,
  setGoodWeModeAction,
  updateSolarAutomationConfigAction,
} from "@/app/actions";
import {
  IconEconomy,
  IconEnergy,
  IconShield,
  IconWarranty,
  IconCamera,
  IconPlus,
  IconCheck,
  IconClock,
  IconPieChart,
} from "./Icons";
import { TicketManagerModal } from "./TicketManagerModal";
import { ManualExpenseModal } from "./ManualExpenseModal";
import { ManualUtilityBillModal } from "./ManualUtilityBillModal";
import { IncomeModal } from "./IncomeModal";
import { SavingsModal, type SavingsModalMode } from "./SavingsModal";
import { DocumentViewerModal } from "./DocumentViewerModal";
import {
  CategoryDonutChart,
  MonthCompareChart,
  MonthlyEvolutionChart,
  ExpenseBreakdownEvolutionChart,
  SolarForecastChart,
} from "./ChartsLazy";

const MONTH_NAMES_FULL_ES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];
const MONTH_NAMES_SHORT_ES = [
  "Ene", "Feb", "Mar", "Abr", "May", "Jun",
  "Jul", "Ago", "Sep", "Oct", "Nov", "Dic",
];

function formatMonthLabelEs(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return ym;
  return `${MONTH_NAMES_FULL_ES[m - 1]} ${y}`;
}

function formatMonthShortEs(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return ym;
  return `${MONTH_NAMES_SHORT_ES[m - 1]} ${y}`;
}

function getPrevMonthStr(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export type ReceiptItemMonthly = {
  id: number;
  receipt_id: number;
  name: string;
  quantity: string | null;
  unit_price: number | null;
  total_price: number;
  category: string;
  store_name?: string | null;
  date?: string;
};

export function EconomyModule({
  receipts = [],
  perishables = [],
  monthlyExpenses = {
    current_month_total: 0,
    last_month_total: 0,
    receipts_total: 0,
    utilities_total: 0,
    insurances_total: 0,
    recurring_total: 0,
    current_month_income: 0,
    last_month_income: 0,
    net_savings: 0,
    savings_rate: 0,
    by_store: [],
    by_category: [],
    items: [],
  },
  monthlyExpensesByMonth = {},
  currentMonthStr,
  priceComparisons = [],
  habits = [],
  energyContracts = [],
  todayWeather = null,
  insurances = [],
  warranties = [],
  utilityBills = [],
  recurringExpenses = [],
  monthlyIncomes = [],
  incomeEvolution = [],
  members = [],
  solarForecast = null,
  semsTelemetry = null,
  octopusSnapshot = null,
  haSnapshot = null,
  solarAutomationConfig = null,
  savingsSnapshot = null,
  dbStatus,
}: {
  receipts: Receipt[];
  perishables: PerishableAlert[];
  monthlyExpenses: MonthlyExpenses;
  monthlyExpensesByMonth?: Record<string, MonthlyExpenses>;
  currentMonthStr?: string;
  priceComparisons: PriceComparison[];
  habits: HabitInsight[];
  energyContracts: EnergyContract[];
  todayWeather: DayWeather | null;
  insurances: FamilyInsurance[];
  warranties: Warranty[];
  utilityBills?: UtilityBill[];
  recurringExpenses?: RecurringExpense[];
  monthlyIncomes?: MonthlyIncome[];
  incomeEvolution?: MonthlyEvolutionItem[];
  members?: Member[];
  solarForecast?: SolarForecast | null;
  semsTelemetry?: SemsResult | null;
  octopusSnapshot?: OctopusResult | null;
  haSnapshot?: HomeAssistantSnapshot | null;
  solarAutomationConfig?: SolarAutomationConfig | null;
  savingsSnapshot?: SavingsSnapshot | null;
  dbStatus?: { mode: string; hasDatabaseUrl: boolean; lastError: string | null };
}) {
  const [activeTab, setActiveTab] = useState<"balance" | "savings" | "incomes" | "energy" | "recurring" | "insurances" | "warranties" | "scan" | "perishables">("balance");
  const [manualExpenseType, setManualExpenseType] = useState<"supermarket" | "general" | "recurring">("supermarket");
  const [isPending, startTransition] = useTransition();

  const defaultMonth = currentMonthStr || new Date().toISOString().slice(0, 7);
  const [selectedMonthFilter, setSelectedMonthFilter] = useState(() => defaultMonth);
  const activeExpenses = monthlyExpensesByMonth[selectedMonthFilter] ?? monthlyExpenses;
  const availableMonths = Array.from(
    new Set([
      defaultMonth,
      ...Object.keys(monthlyExpensesByMonth),
      ...incomeEvolution.map((i) => i.month),
    ])
  )
    .filter((m) => /^\d{4}-\d{2}$/.test(m))
    .sort((a, b) => b.localeCompare(a));

  // Estados interactivos para Categorías y Drag & Drop
  const [categories, setCategories] = useState(activeExpenses.by_category);
  const [monthItems, setMonthItems] = useState<ReceiptItemMonthly[]>(activeExpenses.items ?? []);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [draggedItemId, setDraggedItemId] = useState<number | null>(null);
  const [dragOverCategory, setDragOverCategory] = useState<string | null>(null);
  const [isStoresBreakdownOpen, setIsStoresBreakdownOpen] = useState(true);
  const [isCategoriesListOpen, setIsCategoriesListOpen] = useState(true);

  useEffect(() => {
    setCategories(activeExpenses.by_category);
    setMonthItems(activeExpenses.items ?? []);
    setSelectedCategory(null);
  }, [activeExpenses]);

  // Manejo de Drag & Drop y reclasificación inmediata
  const handleDrop = (targetCategory: string, itemIdInput?: number) => {
    const itemId = itemIdInput ?? draggedItemId;
    if (!itemId || itemId < 0) {
      setDragOverCategory(null);
      setDraggedItemId(null);
      return;
    }

    const item = monthItems.find((i) => i.id === itemId);
    if (!item || item.category === targetCategory) {
      setDragOverCategory(null);
      setDraggedItemId(null);
      return;
    }

    const oldCategory = item.category;
    const itemPrice = item.total_price;

    // Actualización inmediata del estado local para que los totales cambien al instante
    setMonthItems((prev) =>
      prev.map((it) => (it.id === itemId ? { ...it, category: targetCategory } : it))
    );

    setCategories((prev) => {
      let targetExists = false;
      const updated = prev.map((cat) => {
        if (cat.category === oldCategory) {
          return { ...cat, total: Math.max(0, cat.total - itemPrice) };
        }
        if (cat.category === targetCategory) {
          targetExists = true;
          return { ...cat, total: cat.total + itemPrice };
        }
        return cat;
      });

      if (!targetExists) {
        updated.push({
          category: targetCategory,
          total: itemPrice,
          percentage: 0,
        });
      }

      const totalSum = updated.reduce((sum, c) => sum + c.total, 0);
      return updated.map((c) => ({
        ...c,
        percentage: totalSum > 0 ? Math.round((c.total / totalSum) * 100) : 0,
      }));
    });

    setDragOverCategory(null);
    setDraggedItemId(null);

    // Invocación a la server action en una transición
    startTransition(async () => {
      try {
        await updateReceiptItemCategoryAction(itemId, targetCategory);
      } catch (err) {
        console.error("Error al actualizar categoría del producto:", err);
      }
    });
  };

  // Categorías estándar y activas para selector y zonas de soltado
  const standardCategories = [
    "Alimentación",
    "Frescos",
    "Lácteos",
    "Carnicería",
    "Pescadería",
    "Frutas y Verduras",
    "Panadería",
    "Bebidas",
    "Droguería y Limpieza",
    "Higiene",
    "Hogar",
    "Otros",
  ];
  const availableCategoryTargets = Array.from(
    new Set([...categories.map((c) => c.category), ...standardCategories])
  ).filter(Boolean);

  // Estados para Escáner de Tickets y Gastos Manuales
  const [isTicketModalOpen, setIsTicketModalOpen] = useState(false);
  const [isManualExpenseOpen, setIsManualExpenseOpen] = useState(false);
  const [isIncomeModalOpen, setIsIncomeModalOpen] = useState(false);
  const [editingIncome, setEditingIncome] = useState<MonthlyIncome | null>(null);
  const [savingsModal, setSavingsModal] = useState<{ open: boolean; mode: SavingsModalMode }>({
    open: false,
    mode: "transfer_to_savings",
  });
  const [showAllSavingsMovements, setShowAllSavingsMovements] = useState(false);
  const [showAllMonthsIncomes, setShowAllMonthsIncomes] = useState(false);
  const [showAllMonthsBills, setShowAllMonthsBills] = useState(false);
  const [showAllRecurring, setShowAllRecurring] = useState(false);
  const [ticketFilter, setTicketFilter] = useState<"all" | "with_ticket" | "manual" | "supermarket">("all");
  const [filterTicketsBySelectedMonth, setFilterTicketsBySelectedMonth] = useState(true);
  const [showScanner, setShowScanner] = useState(false);
  const [rawInput, setRawInput] = useState("");
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);
  const [reconciliation, setReconciliation] = useState<ReceiptReconciliationResult | null>(null);

  // Estados para Energía y Facturación de Suministros
  const [isUtilityModalOpen, setIsUtilityModalOpen] = useState(false);
  const [billTextInput, setBillTextInput] = useState("");
  const [showBillUploader, setShowBillUploader] = useState(false);
  const [energyUploadStatus, setEnergyUploadStatus] = useState<string | null>(null);

  // Estados para formularios y visualizador de Pólizas y Garantías
  const [showAddInsurance, setShowAddInsurance] = useState(false);
  const [showAddWarranty, setShowAddWarranty] = useState(false);
  const [insuranceDocUrl, setInsuranceDocUrl] = useState<string | null>(null);
  const [isUploadingInsuranceDoc, setIsUploadingInsuranceDoc] = useState(false);
  const [warrantyDocUrl, setWarrantyDocUrl] = useState<string | null>(null);
  const [isUploadingWarrantyDoc, setIsUploadingWarrantyDoc] = useState(false);
  const [viewingDoc, setViewingDoc] = useState<{ title: string; url: string } | null>(null);

  const [domoticFeedback, setDomoticFeedback] = useState<string | null>(null);
  const [autoCfg, setAutoCfg] = useState<SolarAutomationConfig>(() => ({
    autoSurplusRadiators: solarAutomationConfig?.autoSurplusRadiators ?? true,
    surplusThresholdW: solarAutomationConfig?.surplusThresholdW ?? 1500,
    autoNightBatteryCharge: solarAutomationConfig?.autoNightBatteryCharge ?? true,
    protectValleyPowerLimit: solarAutomationConfig?.protectValleyPowerLimit ?? true,
    evMaxAmps: solarAutomationConfig?.evMaxAmps ?? 10,
    poolInterlockEnabled: solarAutomationConfig?.poolInterlockEnabled ?? true,
  }));

  useEffect(() => {
    if (solarAutomationConfig) {
      setAutoCfg(solarAutomationConfig);
    }
  }, [solarAutomationConfig]);

  const liveTelemetry = haSnapshot?.goodweLive ?? semsTelemetry?.data ?? null;

  const energyRecs = getEnergyRecommendations(
    energyContracts,
    todayWeather,
    new Date(),
    liveTelemetry
      ? {
          pvPowerW: liveTelemetry.pvPowerW,
          houseLoadW: liveTelemetry.houseLoadW,
          batterySoc: liveTelemetry.batterySoc,
          batteryPowerW: liveTelemetry.batteryPowerW,
          gridPowerW: liveTelemetry.gridPowerW,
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
  const elecContract = energyRecs.electricityContract;
  const gasContract = energyRecs.gasContract;
  const elecPrice = energyRecs.periodInfo.priceKwh;
  const gasPrice = gasContract?.energy_price_kwh ?? 0.0899;

  // Cálculos de variación mensual (respecto al mes seleccionado)
  const diffMonth = activeExpenses.current_month_total - activeExpenses.last_month_total;
  const diffPercent = activeExpenses.last_month_total > 0
    ? ((diffMonth / activeExpenses.last_month_total) * 100).toFixed(1)
    : "0.0";

  // Cálculos de ingresos familiares y ahorro neto (respecto al mes seleccionado)
  const currentIncome = activeExpenses.current_month_income ?? 0;
  const lastIncome = activeExpenses.last_month_income ?? 0;
  const diffIncome = currentIncome - lastIncome;
  const diffIncomePercent = lastIncome > 0 ? ((diffIncome / lastIncome) * 100).toFixed(1) : null;
  const netSavings = activeExpenses.net_savings ?? (currentIncome - activeExpenses.current_month_total);
  const savingsRate = activeExpenses.savings_rate ?? (currentIncome > 0 ? (netSavings / currentIncome) * 100 : 0);

  // Conteo real de fuentes de ingreso y facturas para el mes seleccionado
  const directMonthIncomes = monthlyIncomes.filter((i) => i.month === selectedMonthFilter);
  const activeMonthIncomes =
    directMonthIncomes.length > 0
      ? directMonthIncomes
      : (() => {
          const priorRec = monthlyIncomes.filter((i) => i.is_recurring && i.month <= selectedMonthFilter);
          if (priorRec.length === 0) return [];
          const latestM = priorRec.reduce((max, i) => (i.month > max ? i.month : max), "");
          return priorRec.filter((i) => i.month === latestM);
        })();
  const selectedMonthBillsCount = utilityBills.filter(
    (b) => b.billing_month === selectedMonthFilter || (!b.billing_month && b.issue_date?.startsWith(selectedMonthFilter))
  ).length;
  const prevMonthStr = getPrevMonthStr(selectedMonthFilter);

  // Total anual de seguros
  const totalAnnualInsurance = insurances.reduce((acc, curr) => acc + (curr.active ? curr.annual_cost : 0), 0);

  const handleProcessTicketText = (text: string) => {
    if (!text.trim() || isPending) return;
    startTransition(async () => {
      try {
        const parsed = await processReceiptAction(text);
        if (parsed.reconciliation) {
          setReconciliation(parsed.reconciliation);
        }
        setScanFeedback(
          parsed.reconciliation?.summaryMessage ||
            `Ticket de ${parsed.storeName} (${parsed.totalAmount.toFixed(2)} €) procesado con éxito.`
        );
        setRawInput("");
        setShowScanner(false);
      } catch {
        setScanFeedback("Error al procesar el ticket. Revisa el texto.");
      }
    });
  };

  const handleTicketImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanFeedback("Analizando ticket con Gemini Vision...");
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      startTransition(async () => {
        try {
          const res = await processReceiptImageAction(base64, file.type || "image/jpeg");
          if (res.reconciliation) {
            setReconciliation(res.reconciliation);
          }
          setScanFeedback(
            res.reconciliation?.summaryMessage ||
              `Ticket de ${res.storeName} procesado (${res.totalAmount} €).`
          );
          setShowScanner(false);
        } catch {
          setScanFeedback("Error al analizar la imagen del ticket.");
        }
      });
    };
    reader.readAsDataURL(file);
  };

  const handleEnergyBillTextUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!billTextInput.trim()) return;
    setEnergyUploadStatus("Analizando factura de energía con IA...");
    startTransition(async () => {
      try {
        const res = await ingestEnergyBillTextAction(billTextInput);
        setEnergyUploadStatus(res.summary);
        if (res.success) {
          setBillTextInput("");
          setTimeout(() => setShowBillUploader(false), 2500);
        }
      } catch (err: unknown) {
        setEnergyUploadStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
  };

  const handleEnergyBillImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEnergyUploadStatus("Leyendo factura con Gemini Vision...");
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      startTransition(async () => {
        try {
          const res = await ingestEnergyBillImageAction(base64, file.type || "image/jpeg");
          setEnergyUploadStatus(res.summary);
          if (res.success) {
            setTimeout(() => setShowBillUploader(false), 2500);
          }
        } catch (err: unknown) {
          setEnergyUploadStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    };
    reader.readAsDataURL(file);
  };

  const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.35rem", width: "100%", minWidth: 0 }}>
      {/* ── Cabecera Ejecutiva de Economía ── */}
      <div className="liquid-glass liquid-specular" style={{ padding: "1.5rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", marginBottom: "0.25rem" }}>
              <div
                className="squircle-icon"
                style={{
                  background: "var(--apple-surface-secondary)",
                  color: "var(--apple-text)",
                  border: "1px solid var(--apple-border)",
                }}
              >
                <IconEconomy size={20} />
              </div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <h2 style={{ fontSize: "1.25rem", fontWeight: 700, letterSpacing: "-0.02em", margin: 0 }}>
                    Economía & Patrimonio Familiar
                  </h2>
                  <span
                    style={{
                      fontSize: "0.72rem",
                      padding: "0.15rem 0.55rem",
                      borderRadius: "var(--radius-full)",
                      background: "rgba(0, 113, 227, 0.1)",
                      color: "var(--apple-blue)",
                      fontWeight: 700,
                    }}
                  >
                    Gestión Integral
                  </span>
                </div>
                <p style={{ fontSize: "0.8rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.15rem" }}>
                  Supervisión de gastos, suministros de Naturgy, pólizas activas y archivo de garantías
                </p>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button
              onClick={() => openSavingsModal("transfer_to_savings")}
              className="btn-secondary"
              style={{
                fontSize: "0.82rem",
                padding: "0.45rem 0.95rem",
                gap: "0.4rem",
                border: "1px solid rgba(100, 210, 255, 0.45)",
                color: "#64d2ff",
                background: "rgba(100, 210, 255, 0.08)",
              }}
            >
              <span>🏦 Mover a Ahorro</span>
            </button>
            <button
              onClick={() => setIsIncomeModalOpen(true)}
              className="btn-secondary"
              style={{
                fontSize: "0.82rem",
                padding: "0.45rem 0.95rem",
                gap: "0.4rem",
                border: "1px solid rgba(48, 209, 88, 0.4)",
                color: "#30d158",
                background: "rgba(48, 209, 88, 0.08)",
              }}
            >
              <IconPlus size={14} />
              <span>Registrar Ingreso</span>
            </button>
            <button
              onClick={() => setIsManualExpenseOpen(true)}
              className="btn-secondary"
              style={{ fontSize: "0.82rem", padding: "0.45rem 0.95rem", gap: "0.4rem" }}
            >
              <IconPlus size={14} />
              <span>Nuevo Gasto Manual</span>
            </button>
            <button
              onClick={() => setIsTicketModalOpen(true)}
              className="btn-primary"
              style={{ fontSize: "0.82rem", padding: "0.45rem 0.95rem", gap: "0.4rem" }}
            >
              <IconCamera size={14} />
              <span>Escanear Ticket</span>
            </button>
          </div>
        </div>

        {/* ── Aviso de Diagnóstico de Base de Datos (si no está en Postgres o hubo error) ── */}
        {dbStatus && (dbStatus.mode !== "postgres" || dbStatus.lastError) && (
          <div
            style={{
              marginTop: "1rem",
              padding: "0.75rem 1rem",
              borderRadius: "var(--radius-md)",
              background: "rgba(255, 69, 58, 0.12)",
              border: "1px solid rgba(255, 69, 58, 0.35)",
              fontSize: "0.8rem",
              color: "#ff9f99",
              lineHeight: 1.45,
            }}
          >
            <strong>⚠️ Alerta de conexión a base de datos ({dbStatus.mode}):</strong>{" "}
            {!dbStatus.hasDatabaseUrl
              ? "Falta la variable de entorno DATABASE_URL en este servidor (por ejemplo en Vercel). Se está usando una base temporal vacía en lugar de Supabase."
              : dbStatus.lastError
              ? `Error consultando Supabase: ${dbStatus.lastError}`
              : "No se pudo conectar con Supabase."}
          </div>
        )}

        {/* ── Selector de Mes (Histórico y Mes Actual) ── */}
        {availableMonths.length > 0 && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "0.65rem",
              marginTop: "1.1rem",
              padding: "0.65rem 0.9rem",
              borderRadius: "var(--radius-lg)",
              background: "var(--apple-surface-secondary)",
              border: "1px solid var(--apple-border)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <span style={{ fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--apple-text-secondary)" }}>
                📅 Mes visualizado:
              </span>
              <span style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--apple-text)" }}>
                {formatMonthLabelEs(selectedMonthFilter)}
              </span>
              {selectedMonthFilter === defaultMonth && (
                <span
                  style={{
                    fontSize: "0.68rem",
                    padding: "0.1rem 0.45rem",
                    borderRadius: "var(--radius-full)",
                    background: "rgba(10, 132, 255, 0.16)",
                    color: "var(--apple-blue)",
                    fontWeight: 700,
                  }}
                >
                  Actual
                </span>
              )}
            </div>

            <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
              {availableMonths.map((m) => {
                const isSelected = m === selectedMonthFilter;
                const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSelectedMonthFilter(m)}
                    style={{
                      padding: "0.28rem 0.7rem",
                      borderRadius: "var(--radius-full)",
                      fontSize: "0.76rem",
                      fontWeight: isSelected ? 700 : 500,
                      background: isSelected ? "var(--apple-blue)" : "rgba(255, 255, 255, 0.05)",
                      color: isSelected ? "#fff" : "var(--apple-text-secondary)",
                      border: isSelected ? "1px solid var(--apple-blue)" : "1px solid var(--apple-border)",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    {formatMonthShortEs(m)}{m === defaultMonth ? " · Hoy" : ""}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Métricas Clave de Alto Nivel ── */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "0.85rem",
            marginTop: "1.25rem",
          }}
        >
          {/* Ingreso Mensual Familiar */}
          <div
            onClick={() => setActiveTab("incomes")}
            style={{
              padding: "1rem",
              borderRadius: "var(--radius-lg)",
              background: "var(--apple-surface-secondary)",
              border: "1px solid var(--apple-border)",
              cursor: "pointer",
              transition: "transform 0.15s ease",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--apple-text-secondary)" }}>
                Ingresos del Mes
              </span>
              <span style={{ fontSize: "0.7rem", padding: "0.1rem 0.45rem", borderRadius: "var(--radius-full)", background: "rgba(48, 209, 88, 0.15)", color: "#30d158", fontWeight: 700 }}>
                Nóminas
              </span>
            </div>
            <div style={{ fontSize: "1.6rem", fontWeight: 800, letterSpacing: "-0.03em", marginTop: "0.3rem", color: currentIncome > 0 ? "#30d158" : "var(--apple-text)" }}>
              {currentIncome.toFixed(2)} €
            </div>
            <div style={{ fontSize: "0.76rem", color: diffIncome >= 0 ? "var(--apple-green)" : "var(--apple-orange)", marginTop: "0.2rem", fontWeight: 600 }}>
              {diffIncomePercent ? (
                diffIncome >= 0 ? `▲ +${diffIncome.toFixed(0)} € (+${diffIncomePercent}%) vs ${formatMonthShortEs(prevMonthStr)}` : `▼ ${diffIncome.toFixed(0)} € (${diffIncomePercent}%) vs ${formatMonthShortEs(prevMonthStr)}`
              ) : (
                activeMonthIncomes.length > 0 ? `${activeMonthIncomes.length} fuentes activas` : "Pulsa para registrar nómina"
              )}
            </div>
          </div>

          {/* Gasto Mes Actual / Seleccionado */}
          <div
            onClick={() => setActiveTab("balance")}
            style={{
              padding: "1rem",
              borderRadius: "var(--radius-lg)",
              background: "var(--apple-surface-secondary)",
              border: "1px solid var(--apple-border)",
              cursor: "pointer",
            }}
          >
            <div style={{ fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--apple-text-secondary)" }}>
              Gasto {selectedMonthFilter === defaultMonth ? "Acumulado Mes" : formatMonthShortEs(selectedMonthFilter)}
            </div>
            <div style={{ fontSize: "1.6rem", fontWeight: 800, letterSpacing: "-0.03em", marginTop: "0.3rem", color: "var(--apple-text)" }}>
              {activeExpenses.current_month_total.toFixed(2)} €
            </div>
            <div style={{ fontSize: "0.76rem", color: diffMonth <= 0 ? "var(--apple-green)" : "var(--apple-orange)", marginTop: "0.2rem", fontWeight: 600 }}>
              {activeExpenses.last_month_total > 0
                ? diffMonth <= 0
                  ? `▼ ${diffPercent}% vs ${formatMonthShortEs(prevMonthStr)}`
                  : `▲ +${diffPercent}% vs ${formatMonthShortEs(prevMonthStr)}`
                : `Sin datos en ${formatMonthShortEs(prevMonthStr)}`}
            </div>
            {(activeExpenses.receipts_total !== undefined || activeExpenses.utilities_total !== undefined) && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginTop: "0.45rem", fontSize: "0.71rem", color: "var(--apple-text-secondary)" }}>
                <span>🛒 {(activeExpenses.receipts_total ?? 0).toFixed(0)} €</span>
                <span>·</span>
                <span>💡 {(activeExpenses.utilities_total ?? 0).toFixed(0)} €</span>
                {Boolean(activeExpenses.recurring_total && activeExpenses.recurring_total > 0) && (
                  <>
                    <span>·</span>
                    <span>🔄 {(activeExpenses.recurring_total ?? 0).toFixed(0)} €</span>
                  </>
                )}
                {Boolean(activeExpenses.insurances_total && activeExpenses.insurances_total > 0) && (
                  <>
                    <span>·</span>
                    <span>🛡️ {(activeExpenses.insurances_total ?? 0).toFixed(0)} €</span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Balance Neto / Ahorro */}
          <div
            onClick={() => setActiveTab("balance")}
            style={{
              padding: "1rem",
              borderRadius: "var(--radius-lg)",
              background: "var(--apple-surface-secondary)",
              border: "1px solid var(--apple-border)",
              cursor: "pointer",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--apple-text-secondary)" }}>
                Ahorro Neto / Balance
              </span>
              <span
                style={{
                  fontSize: "0.7rem",
                  padding: "0.1rem 0.45rem",
                  borderRadius: "var(--radius-full)",
                  background: netSavings >= 0 ? "rgba(48, 209, 88, 0.15)" : "rgba(255, 69, 58, 0.15)",
                  color: netSavings >= 0 ? "#30d158" : "var(--apple-red)",
                  fontWeight: 700,
                }}
              >
                {netSavings >= 0 ? "Superávit" : "Déficit"}
              </span>
            </div>
            <div
              style={{
                fontSize: "1.6rem",
                fontWeight: 800,
                letterSpacing: "-0.03em",
                marginTop: "0.3rem",
                color: netSavings >= 0 ? "#30d158" : "var(--apple-red)",
              }}
            >
              {netSavings >= 0 ? "+" : ""}{netSavings.toFixed(2)} €
            </div>
            <div style={{ fontSize: "0.76rem", color: netSavings >= 0 ? "var(--apple-green)" : "var(--apple-red)", marginTop: "0.2rem", fontWeight: 600 }}>
              {currentIncome > 0 ? `Tasa de ahorro: ${savingsRate.toFixed(1)}%` : "Requiere ingresos del mes"}
            </div>
          </div>

          {/* Cuentas: Conjunta y Ahorros */}
          <div
            onClick={() => setActiveTab("savings")}
            style={{
              padding: "1rem",
              borderRadius: "var(--radius-lg)",
              background: "var(--apple-surface-secondary)",
              border: "1px solid rgba(100, 210, 255, 0.28)",
              cursor: "pointer",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--apple-text-secondary)" }}>
                Cuenta de Ahorros
              </span>
              <span
                style={{
                  fontSize: "0.7rem",
                  padding: "0.1rem 0.45rem",
                  borderRadius: "var(--radius-full)",
                  background: "rgba(100, 210, 255, 0.14)",
                  color: "#64d2ff",
                  fontWeight: 700,
                }}
              >
                Conjunta: {jointBalance.toFixed(0)} €
              </span>
            </div>
            <div
              style={{
                fontSize: "1.6rem",
                fontWeight: 800,
                letterSpacing: "-0.03em",
                marginTop: "0.3rem",
                color: "#64d2ff",
              }}
            >
              {savingsBalance.toFixed(2)} €
            </div>
            <div style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", marginTop: "0.2rem", fontWeight: 600 }}>
              {monthSavedAmount !== 0
                ? `${monthSavedAmount > 0 ? "+" : ""}${monthSavedAmount.toFixed(2)} € apartado este mes`
                : `Fondo total: ${(jointBalance + savingsBalance).toFixed(0)} €`}
            </div>
          </div>

          {/* Suministros & Energía (Octopus Solar + GoodWe) */}
          <div
            onClick={() => setActiveTab("energy")}
            style={{
              padding: "1rem",
              borderRadius: "var(--radius-lg)",
              background: "var(--apple-surface-secondary)",
              border: "1px solid var(--apple-border)",
              cursor: "pointer",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.35rem" }}>
              <span style={{ fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--apple-text-secondary)" }}>
                Energía & Solar
              </span>
              <span
                style={{
                  fontSize: "0.68rem",
                  padding: "0.08rem 0.42rem",
                  borderRadius: "var(--radius-full)",
                  background: energyRecs.periodInfo.period === "P3" ? "rgba(48, 209, 88, 0.16)" : energyRecs.periodInfo.period === "P1" ? "rgba(255, 69, 58, 0.16)" : "rgba(255, 159, 10, 0.16)",
                  color: energyRecs.periodInfo.period === "P3" ? "#30d158" : energyRecs.periodInfo.period === "P1" ? "var(--apple-red)" : "#ff9f0a",
                  fontWeight: 700,
                }}
              >
                {energyRecs.periodInfo.period} · {energyRecs.periodInfo.name}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: "0.4rem", marginTop: "0.3rem" }}>
              <span style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--apple-text)" }}>
                {(activeExpenses.utilities_total ?? 0) > 0
                  ? `${(activeExpenses.utilities_total ?? 0).toFixed(2)} €`
                  : `${elecPrice.toFixed(3)} €`}
              </span>
              <span style={{ fontSize: "0.75rem", color: "var(--apple-text-secondary)" }}>
                {(activeExpenses.utilities_total ?? 0) > 0 ? "facturado" : "/kWh ahora"}
              </span>
            </div>
            <div style={{ fontSize: "0.76rem", color: "var(--apple-green)", marginTop: "0.2rem", fontWeight: 600 }}>
              {liveTelemetry
                ? `🔋 ${liveTelemetry.batterySoc}% · ☀️ ${(liveTelemetry.pvPowerW / 1000).toFixed(1)} kW`
                : solarForecast
                ? `☀️ Hoy ~${solarForecast.todayTotalKwh.toFixed(1)} kWh · Exced. ${energyRecs.tariffPrices.surplus.toFixed(2)}€`
                : `${elecContract?.provider || "Octopus Energy"} · ${elecContract?.tariff_name || "Octopus Solar"}`}
            </div>
          </div>

          {/* Cobertura de Seguros */}
          <div
            onClick={() => setActiveTab("insurances")}
            style={{
              padding: "1rem",
              borderRadius: "var(--radius-lg)",
              background: "var(--apple-surface-secondary)",
              border: "1px solid var(--apple-border)",
              cursor: "pointer",
            }}
          >
            <div style={{ fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--apple-text-secondary)" }}>
              Pólizas & Seguros
            </div>
            <div style={{ fontSize: "1.3rem", fontWeight: 800, letterSpacing: "-0.02em", marginTop: "0.3rem", color: "var(--apple-text)" }}>
              {(totalAnnualInsurance / 12).toFixed(0)} € <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--apple-text-secondary)" }}>/mes</span>
            </div>
            <div style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", marginTop: "0.2rem" }}>
              {insurances.filter((i) => i.active).length} pólizas vigentes ({totalAnnualInsurance.toFixed(0)} €/año)
            </div>
          </div>

          {/* Garantías Legales */}
          <div
            onClick={() => setActiveTab("warranties")}
            style={{
              padding: "1rem",
              borderRadius: "var(--radius-lg)",
              background: "var(--apple-surface-secondary)",
              border: "1px solid var(--apple-border)",
              cursor: "pointer",
            }}
          >
            <div style={{ fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--apple-text-secondary)" }}>
              Garantías Legales
            </div>
            <div style={{ fontSize: "1.3rem", fontWeight: 800, letterSpacing: "-0.02em", marginTop: "0.3rem", color: "var(--apple-text)" }}>
              {warranties.filter((w) => w.status === "vigente").length} vigentes
            </div>
            <div style={{ fontSize: "0.76rem", color: "var(--apple-green)", marginTop: "0.2rem", fontWeight: 600 }}>
              {warranties.length} productos protegidos
            </div>
          </div>
        </div>

        {/* ── Segmentos de Navegación Estilo Apple ── */}
        <div
          style={{
            display: "flex",
            gap: "0.35rem",
            marginTop: "1.4rem",
            paddingTop: "0.85rem",
            borderTop: "1px solid var(--apple-border)",
            overflowX: "auto",
            scrollbarWidth: "none",
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab("balance")}
            className={`tab-btn ${activeTab === "balance" ? "active" : ""}`}
            style={{ fontSize: "0.82rem", padding: "0.4rem 0.95rem" }}
          >
            Balance & Gastos
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("savings")}
            className={`tab-btn ${activeTab === "savings" ? "active" : ""}`}
            style={{ fontSize: "0.82rem", padding: "0.4rem 0.95rem" }}
          >
            🏦 Ahorro & Cuentas
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("incomes")}
            className={`tab-btn ${activeTab === "incomes" ? "active" : ""}`}
            style={{ fontSize: "0.82rem", padding: "0.4rem 0.95rem" }}
          >
            Ingresos & Nóminas ({monthlyIncomes.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("energy")}
            className={`tab-btn ${activeTab === "energy" ? "active" : ""}`}
            style={{ fontSize: "0.82rem", padding: "0.4rem 0.95rem" }}
          >
            Suministros & Energía
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("recurring")}
            className={`tab-btn ${activeTab === "recurring" ? "active" : ""}`}
            style={{ fontSize: "0.82rem", padding: "0.4rem 0.95rem" }}
          >
            Gastos Fijos & Hipoteca ({recurringExpenses.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("insurances")}
            className={`tab-btn ${activeTab === "insurances" ? "active" : ""}`}
            style={{ fontSize: "0.82rem", padding: "0.4rem 0.95rem" }}
          >
            Pólizas & Seguros ({insurances.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("warranties")}
            className={`tab-btn ${activeTab === "warranties" ? "active" : ""}`}
            style={{ fontSize: "0.82rem", padding: "0.4rem 0.95rem" }}
          >
            Garantías ({warranties.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("scan")}
            className={`tab-btn ${activeTab === "scan" ? "active" : ""}`}
            style={{ fontSize: "0.82rem", padding: "0.4rem 0.95rem" }}
          >
            Tickets Digitalizados ({receipts.length})
          </button>
          {/* Pestaña de Caducidades oculta a petición del usuario
          <button
            type="button"
            onClick={() => setActiveTab("perishables")}
            className={`tab-btn ${activeTab === "perishables" ? "active" : ""}`}
            style={{ fontSize: "0.82rem", padding: "0.4rem 0.95rem" }}
          >
            Caducidades ({perishables.length})
          </button> */}
        </div>
      </div>

      {/* ── VISTA 1B: AHORRO & CUENTAS FAMILIARES ── */}
      {activeTab === "savings" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1rem" }}>
            {/* Cuenta Conjunta */}
            <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
                <div>
                  <span style={{ fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--apple-text-secondary)" }}>
                    🏦 Cuenta Conjunta (Ingresos y Gastos)
                  </span>
                  <div style={{ fontSize: "2rem", fontWeight: 800, letterSpacing: "-0.03em", marginTop: "0.3rem", color: "var(--apple-text)" }}>
                    {jointBalance.toFixed(2)} €
                  </div>
                  <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: "0.25rem 0 0" }}>
                    Fondo operativo disponible para ingresos, nóminas y gastos del mes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openSavingsModal("adjust_joint")}
                  className="btn-secondary"
                  style={{ fontSize: "0.74rem", padding: "0.3rem 0.7rem" }}
                >
                  ✏️ Editar saldo
                </button>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "1rem" }}>
                <button
                  type="button"
                  onClick={() => openSavingsModal("transfer_to_savings")}
                  className="btn-primary"
                  style={{ fontSize: "0.78rem", padding: "0.4rem 0.85rem" }}
                >
                  ➡️ Aportar a Ahorro
                </button>
                <button
                  type="button"
                  onClick={() => setIsIncomeModalOpen(true)}
                  className="btn-secondary"
                  style={{ fontSize: "0.78rem", padding: "0.4rem 0.85rem", color: "#30d158", borderColor: "rgba(48,209,88,0.4)" }}
                >
                  + Registrar Ingreso
                </button>
              </div>
            </div>

            {/* Cuenta de Ahorros */}
            <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem", border: "1px solid rgba(100, 210, 255, 0.35)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
                <div>
                  <span style={{ fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "#64d2ff" }}>
                    💎 Cuenta de Ahorros
                  </span>
                  <div style={{ fontSize: "2rem", fontWeight: 800, letterSpacing: "-0.03em", marginTop: "0.3rem", color: "#64d2ff" }}>
                    {savingsBalance.toFixed(2)} €
                  </div>
                  <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: "0.25rem 0 0" }}>
                    {savingsGoal
                      ? `Objetivo: ${savingsGoal.toFixed(0)} € (${Math.min(100, Math.round((savingsBalance / savingsGoal) * 100))}%)`
                      : "Reserva separada de la operativa diaria."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openSavingsModal("adjust_savings")}
                  className="btn-secondary"
                  style={{ fontSize: "0.74rem", padding: "0.3rem 0.7rem" }}
                >
                  ✏️ Editar saldo
                </button>
              </div>

              {savingsGoal && savingsGoal > 0 && (
                <div style={{ marginTop: "0.65rem", height: "7px", borderRadius: "999px", background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${Math.min(100, (savingsBalance / savingsGoal) * 100)}%`,
                      height: "100%",
                      background: "linear-gradient(90deg, #64d2ff, #30d158)",
                    }}
                  />
                </div>
              )}

              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "1rem" }}>
                <button
                  type="button"
                  onClick={() => openSavingsModal("direct_deposit")}
                  className="btn-secondary"
                  style={{ fontSize: "0.78rem", padding: "0.4rem 0.85rem", color: "#64d2ff", borderColor: "rgba(100,210,255,0.4)" }}
                >
                  + Ingreso directo
                </button>
                <button
                  type="button"
                  onClick={() => openSavingsModal("withdraw_to_joint")}
                  className="btn-secondary"
                  style={{ fontSize: "0.78rem", padding: "0.4rem 0.85rem" }}
                >
                  ↩️ Retirar a Conjunta
                </button>
              </div>
            </div>
          </div>

          {/* Desglose por Categoría de Ahorro */}
          {(savingsSnapshot?.byCategory?.length ?? 0) > 0 && (
            <div className="liquid-glass liquid-specular" style={{ padding: "1.25rem" }}>
              <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: "0 0 0.75rem" }}>
                🏷️ Ahorro acumulado por categoría
              </h3>
              <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                {savingsSnapshot!.byCategory.map((c) => (
                  <div
                    key={c.category}
                    style={{
                      padding: "0.55rem 0.9rem",
                      borderRadius: "var(--radius-md)",
                      background: "var(--apple-surface-secondary)",
                      border: "1px solid var(--apple-border)",
                      fontSize: "0.8rem",
                    }}
                  >
                    <span style={{ color: "var(--apple-text-secondary)" }}>{c.category}: </span>
                    <strong style={{ color: "#64d2ff" }}>{c.total.toFixed(2)} €</strong>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Historial de Movimientos de Ahorro */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.85rem" }}>
              <div>
                <h3 style={{ fontSize: "0.98rem", fontWeight: 700, margin: 0 }}>
                  📋 Movimientos de Ahorro ({showAllSavingsMovements ? "Todos" : formatMonthLabelEs(selectedMonthFilter)})
                </h3>
                <p style={{ fontSize: "0.75rem", color: "var(--apple-text-secondary)", margin: "0.15rem 0 0" }}>
                  Cada traspaso actualiza automáticamente la Cuenta Conjunta y la Cuenta de Ahorros.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAllSavingsMovements((v) => !v)}
                className="btn-secondary"
                style={{ fontSize: "0.76rem", padding: "0.3rem 0.7rem" }}
              >
                {showAllSavingsMovements ? `Ver solo ${formatMonthShortEs(selectedMonthFilter)}` : `Ver todos (${savingsMovements.length})`}
              </button>
            </div>

            {(() => {
              const filtered = showAllSavingsMovements
                ? savingsMovements
                : savingsMovements.filter((m) => m.month === selectedMonthFilter);
              if (filtered.length === 0) {
                return (
                  <p style={{ fontSize: "0.82rem", color: "var(--apple-text-secondary)", margin: "0.5rem 0 0" }}>
                    No hay movimientos registrados en este periodo. Usa <strong>“Mover a Ahorro”</strong> o marca <em>“Destinar parte a Ahorro”</em> al registrar un ingreso extra.
                  </p>
                );
              }
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                  {filtered.map((mv) => {
                    const isPositive = mv.kind === "transfer_to_savings" || mv.kind === "direct_deposit";
                    const isWithdraw = mv.kind === "withdraw_to_joint";
                    const badge =
                      mv.kind === "transfer_to_savings"
                        ? "Conjunta → Ahorros"
                        : mv.kind === "withdraw_to_joint"
                        ? "Ahorros → Conjunta"
                        : mv.kind === "direct_deposit"
                        ? "Ingreso directo"
                        : "Ajuste saldo";
                    return (
                      <div
                        key={mv.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "0.75rem",
                          padding: "0.65rem 0.85rem",
                          borderRadius: "var(--radius-md)",
                          background: "var(--apple-surface-secondary)",
                          border: "1px solid var(--apple-border)",
                          flexWrap: "wrap",
                        }}
                      >
                        <div>
                          <div style={{ fontSize: "0.85rem", fontWeight: 700 }}>{mv.concept}</div>
                          <div style={{ fontSize: "0.72rem", color: "var(--apple-text-secondary)", marginTop: "0.15rem" }}>
                            {mv.date} · {badge} · <strong>{mv.category}</strong>
                            {mv.member_name ? ` · ${mv.member_name}` : ""}
                            {mv.notes ? ` · ${mv.notes}` : ""}
                          </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                          <span
                            style={{
                              fontSize: "0.95rem",
                              fontWeight: 800,
                              color: isPositive ? "#30d158" : isWithdraw ? "var(--apple-red)" : "#64d2ff",
                            }}
                          >
                            {isPositive ? "+" : isWithdraw ? "-" : "±"}{mv.amount.toFixed(2)} €
                          </span>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => {
                              startTransition(async () => {
                                await deleteSavingsMovementAction(mv.id);
                              });
                            }}
                            title="Eliminar movimiento y revertir saldo"
                            style={{
                              background: "transparent",
                              border: "1px solid var(--apple-border)",
                              borderRadius: "8px",
                              padding: "0.2rem 0.45rem",
                              fontSize: "0.72rem",
                              color: "var(--apple-text-secondary)",
                              cursor: "pointer",
                            }}
                          >
                            🗑️
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── VISTA 1: BALANCE & GASTOS ── */}
      {activeTab === "balance" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          {/* ── Evolución y Balance Financiero Mensual ── */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1rem" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <h3 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0, letterSpacing: "-0.01em" }}>
                    📊 Evolución Financiera & Tasa de Ahorro
                  </h3>
                  <span
                    style={{
                      fontSize: "0.72rem",
                      padding: "0.15rem 0.55rem",
                      borderRadius: "var(--radius-full)",
                      background: "rgba(48, 209, 88, 0.12)",
                      color: "#30d158",
                      fontWeight: 700,
                    }}
                  >
                    Balance Familiar
                  </span>
                </div>
                <p style={{ fontSize: "0.78rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.2rem" }}>
                  Comparativa de ingresos netos vs gastos totales y evolución histórica mes a mes
                </p>
              </div>

              <div style={{ display: "flex", gap: "0.5rem" }}>
                <button
                  type="button"
                  onClick={() => setIsIncomeModalOpen(true)}
                  className="btn-secondary"
                  style={{
                    fontSize: "0.78rem",
                    padding: "0.35rem 0.75rem",
                    gap: "0.35rem",
                    border: "1px solid rgba(48, 209, 88, 0.4)",
                    color: "#30d158",
                  }}
                >
                  <IconPlus size={13} />
                  <span>Añadir Ingreso</span>
                </button>
              </div>
            </div>

            {/* Barra de progreso / balance del mes actual */}
            <div
              style={{
                padding: "1rem",
                borderRadius: "var(--radius-lg)",
                background: "var(--apple-surface-secondary)",
                border: "1px solid var(--apple-border)",
                marginBottom: "1.25rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.5rem" }}>
                <div>
                  <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--apple-text-secondary)" }}>
                    {formatMonthLabelEs(selectedMonthFilter)} · Balance Neto
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", marginTop: "0.15rem" }}>
                    <span style={{ fontSize: "1.35rem", fontWeight: 800, color: netSavings >= 0 ? "#30d158" : "var(--apple-red)" }}>
                      {netSavings >= 0 ? "+" : ""}{netSavings.toFixed(2)} €
                    </span>
                    <span
                      style={{
                        fontSize: "0.74rem",
                        padding: "0.15rem 0.5rem",
                        borderRadius: "var(--radius-full)",
                        background: netSavings >= 0 ? "rgba(48, 209, 88, 0.15)" : "rgba(255, 69, 58, 0.15)",
                        color: netSavings >= 0 ? "#30d158" : "var(--apple-red)",
                        fontWeight: 700,
                      }}
                    >
                      {currentIncome > 0 ? `${savingsRate.toFixed(1)}% tasa ahorro` : "Sin ingresos registrados"}
                    </span>
                  </div>
                </div>

                <div style={{ display: "flex", gap: "1rem", fontSize: "0.78rem" }}>
                  <div>
                    <span style={{ color: "var(--apple-text-secondary)" }}>Ingresos: </span>
                    <strong style={{ color: "#30d158" }}>{currentIncome.toFixed(2)} €</strong>
                  </div>
                  <div>
                    <span style={{ color: "var(--apple-text-secondary)" }}>Gastos: </span>
                    <strong style={{ color: "var(--apple-text)" }}>{activeExpenses.current_month_total.toFixed(2)} €</strong>
                  </div>
                </div>
              </div>

              {/* Barra de progreso de gastos vs ahorro */}
              {currentIncome > 0 ? (
                <div style={{ width: "100%", height: "10px", background: "rgba(255,255,255,0.06)", borderRadius: "var(--radius-full)", overflow: "hidden", display: "flex" }}>
                  <div
                    style={{
                      width: `${Math.min(100, Math.round((activeExpenses.current_month_total / currentIncome) * 100))}%`,
                      height: "100%",
                      background: activeExpenses.current_month_total > currentIncome ? "var(--apple-red)" : "var(--apple-blue)",
                      transition: "width 0.4s ease",
                    }}
                    title={`Gastos: ${activeExpenses.current_month_total.toFixed(2)} €`}
                  />
                  {netSavings > 0 && (
                    <div
                      style={{
                        width: `${Math.round((netSavings / currentIncome) * 100)}%`,
                        height: "100%",
                        background: "#30d158",
                        transition: "width 0.4s ease",
                      }}
                      title={`Ahorro: ${netSavings.toFixed(2)} €`}
                    />
                  )}
                </div>
              ) : (
                <div style={{ fontSize: "0.74rem", color: "var(--apple-orange)", marginTop: "0.3rem" }}>
                  ⚠️ Registra los ingresos familiares del mes para calcular y visualizar la tasa de ahorro familiar.
                </div>
              )}
            </div>

            {/* Evolución Histórica y Gráficos Comparativos */}
            {incomeEvolution.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
                  <div style={{ fontSize: "0.78rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--apple-text-secondary)" }}>
                    Histórico Mensual Comparado (Últimos 6 Meses)
                  </div>
                  <span style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)" }}>
                    Pulsa un mes en el gráfico o tabla para ver su detalle
                  </span>
                </div>

                {/* Gráficos Comparativos: Ingresos vs Gastos + Composición del Gasto */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1rem" }}>
                  <div
                    style={{
                      padding: "0.85rem",
                      borderRadius: "var(--radius-lg)",
                      background: "var(--apple-surface-secondary)",
                      border: "1px solid var(--apple-border)",
                    }}
                  >
                    <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--apple-text)", marginBottom: "0.35rem" }}>
                      Ingresos vs Gastos Totales
                    </div>
                    <MonthlyEvolutionChart
                      data={incomeEvolution}
                      onSelectMonth={(m: string) => setSelectedMonthFilter(m)}
                    />
                  </div>

                  <div
                    style={{
                      padding: "0.85rem",
                      borderRadius: "var(--radius-lg)",
                      background: "var(--apple-surface-secondary)",
                      border: "1px solid var(--apple-border)",
                    }}
                  >
                    <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--apple-text)", marginBottom: "0.35rem" }}>
                      Composición del Gasto por Mes
                    </div>
                    <ExpenseBreakdownEvolutionChart
                      data={incomeEvolution}
                      onSelectMonth={(m: string) => setSelectedMonthFilter(m)}
                    />
                  </div>
                </div>

                {/* Tabla Comparativa de un Vistazo */}
                <div style={{ overflowX: "auto", borderRadius: "var(--radius-md)", border: "1px solid var(--apple-border)", background: "var(--apple-surface-secondary)" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.78rem", textAlign: "right" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--apple-border)", color: "var(--apple-text-secondary)", fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                        <th style={{ textAlign: "left", padding: "0.6rem 0.75rem" }}>Mes</th>
                        <th style={{ padding: "0.6rem 0.65rem" }}>Ingresos</th>
                        <th style={{ padding: "0.6rem 0.65rem" }}>🛒 Tickets</th>
                        <th style={{ padding: "0.6rem 0.65rem" }}>💡 Sumin.</th>
                        <th style={{ padding: "0.6rem 0.65rem" }}>🔄 Fijos + 🛡️</th>
                        <th style={{ padding: "0.6rem 0.65rem" }}>Total Gasto</th>
                        <th style={{ padding: "0.6rem 0.75rem" }}>Ahorro Neto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...incomeEvolution].reverse().map((item) => {
                        const isSel = item.month === selectedMonthFilter;
                        const fixedAndIns = (item.recurring_total ?? 0) + (item.insurances_total ?? 0);
                        const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                          <tr
                            key={item.month}
                            onClick={() => setSelectedMonthFilter(item.month)}
                            style={{
                              cursor: "pointer",
                              borderBottom: "1px solid rgba(255,255,255,0.04)",
                              background: isSel ? "rgba(10, 132, 255, 0.12)" : "transparent",
                              transition: "background 0.15s ease",
                            }}
                          >
                            <td style={{ textAlign: "left", padding: "0.6rem 0.75rem", fontWeight: 700, color: isSel ? "var(--apple-blue)" : "var(--apple-text)" }}>
                              {item.label}
                              {item.month === defaultMonth && (
                                <span style={{ marginLeft: "0.4rem", fontSize: "0.65rem", padding: "0.08rem 0.35rem", borderRadius: "var(--radius-full)", background: "rgba(10, 132, 255, 0.2)", color: "var(--apple-blue)" }}>
                                  Actual
                                </span>
                              )}
                            </td>
                            <td style={{ padding: "0.6rem 0.65rem", fontWeight: 700, color: "#30d158" }}>
                              {item.income.toFixed(0)} €
                            </td>
                            <td style={{ padding: "0.6rem 0.65rem", color: "var(--apple-text-secondary)" }}>
                              {(item.receipts_total ?? 0).toFixed(0)} €
                            </td>
                            <td style={{ padding: "0.6rem 0.65rem", color: "var(--apple-text-secondary)" }}>
                              {(item.utilities_total ?? 0).toFixed(0)} €
                            </td>
                            <td style={{ padding: "0.6rem 0.65rem", color: "var(--apple-text-secondary)" }}>
                              {fixedAndIns.toFixed(0)} €
                            </td>
                            <td style={{ padding: "0.6rem 0.65rem", fontWeight: 700, color: "var(--apple-text)" }}>
                              {item.expenses.toFixed(0)} €
                            </td>
                            <td style={{ padding: "0.6rem 0.75rem", fontWeight: 700, color: item.savings >= 0 ? "#30d158" : "var(--apple-red)" }}>
                              {item.savings >= 0 ? "+" : ""}{item.savings.toFixed(0)} €
                              {item.income > 0 && (
                                <span style={{ fontSize: "0.68rem", fontWeight: 500, color: "var(--apple-text-secondary)", marginLeft: "0.25rem" }}>
                                  ({item.savings_rate.toFixed(0)}%)
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Desglose por Comercios (Plegable) */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.15rem 1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
              <div>
                <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0, letterSpacing: "-0.01em" }}>
                  🏪 Desglose por Establecimiento Comercial
                </h3>
                <p style={{ fontSize: "0.78rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.15rem" }}>
                  {activeExpenses.by_store.length} comercios registrados en {formatMonthLabelEs(selectedMonthFilter)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsStoresBreakdownOpen(!isStoresBreakdownOpen)}
                className="btn-ghost"
                style={{
                  fontSize: "0.76rem",
                  padding: "0.25rem 0.65rem",
                  borderRadius: "var(--radius-full)",
                  border: "1px solid var(--apple-border)",
                  background: "rgba(255, 255, 255, 0.05)",
                  cursor: "pointer",
                }}
              >
                {isStoresBreakdownOpen ? "Plegar ▲" : "Desplegar ▼"}
              </button>
            </div>

            {isStoresBreakdownOpen && (
              <div style={{ marginTop: "1rem" }}>
                {activeExpenses.by_store.length === 0 ? (
                  <div style={{ padding: "1.5rem", textAlign: "center", color: "var(--apple-text-secondary)" }}>
                    <p style={{ margin: 0, fontSize: "0.85rem" }}>Aún no hay compras registradas en {formatMonthLabelEs(selectedMonthFilter)}.</p>
                    <button
                      onClick={() => startTransition(() => seedDemoReceiptsAction())}
                      disabled={isPending}
                      className="btn-secondary"
                      style={{ fontSize: "0.78rem", marginTop: "0.6rem" }}
                    >
                      Cargar demostración de tickets
                    </button>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                    {activeExpenses.by_store.map((st) => {
                      const pct = activeExpenses.current_month_total > 0
                        ? Math.round((st.total / activeExpenses.current_month_total) * 100)
                        : 0;

                      const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                        <div key={st.store_name}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.3rem", fontSize: "0.82rem" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontWeight: 600 }}>
                              <span style={{ width: "9px", height: "9px", borderRadius: "50%", background: st.color || "var(--apple-blue)" }} />
                              <span style={{ color: "var(--apple-text)" }}>{st.store_name}</span>
                              <span style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)" }}>({st.count} compras)</span>
                            </div>
                            <div style={{ fontWeight: 700, color: "var(--apple-text)" }}>
                              {st.total.toFixed(2)} € <span style={{ fontSize: "0.72rem", color: "var(--apple-text-secondary)", fontWeight: 500 }}>({pct}%)</span>
                            </div>
                          </div>
                          <div style={{ width: "100%", height: "7px", background: "var(--apple-surface-secondary)", borderRadius: "var(--radius-full)", overflow: "hidden" }}>
                            <div
                              style={{
                                width: `${pct}%`,
                                height: "100%",
                                background: st.color || "var(--apple-blue)",
                                borderRadius: "var(--radius-full)",
                                transition: "width 0.4s ease",
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Desglose por Categoría con Explorador y Drag & Drop */}
          {categories.length > 0 && (
            <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.85rem", flexWrap: "wrap", gap: "0.5rem" }}>
                <div>
                  <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0, letterSpacing: "-0.01em" }}>
                    Distribución por Categoría de Consumo
                  </h3>
                  <p style={{ fontSize: "0.78rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.15rem" }}>
                    Haz clic en una categoría para inspeccionar sus productos o arrastra para reclasificarlos.
                  </p>
                </div>
                {selectedCategory && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory(null)}
                    className="btn-ghost"
                    style={{ fontSize: "0.75rem", padding: "0.25rem 0.65rem", borderRadius: "var(--radius-full)" }}
                  >
                    Ocultar productos ✕
                  </button>
                )}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "1rem", marginBottom: "1rem" }}>
                <CategoryDonutChart
                  data={categories}
                  onSelectCategory={(catName: string) => {
                    setSelectedCategory((prev) => (prev === catName ? null : catName));
                    setIsCategoriesListOpen(true);
                  }}
                />
                <MonthCompareChart
                  last={activeExpenses.last_month_total}
                  current={activeExpenses.current_month_total}
                  lastLabel={formatMonthShortEs(prevMonthStr)}
                  currentLabel={formatMonthShortEs(selectedMonthFilter)}
                />
              </div>

              {/* Botón para desplegar la cuadrícula de categorías */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: isCategoriesListOpen ? "0.85rem" : "0" }}>
                <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--apple-text-secondary)" }}>
                  Reparto detallado por categorías ({categories.length})
                </span>
                <button
                  type="button"
                  onClick={() => setIsCategoriesListOpen(!isCategoriesListOpen)}
                  className="btn-ghost"
                  style={{
                    fontSize: "0.76rem",
                    padding: "0.25rem 0.65rem",
                    borderRadius: "var(--radius-full)",
                    border: "1px solid var(--apple-border)",
                    background: "rgba(255, 255, 255, 0.05)",
                    cursor: "pointer",
                  }}
                >
                  {isCategoriesListOpen ? "Plegar categorías ▲" : "Ver detalle de categorías ▼"}
                </button>
              </div>

              {/* Cuadrícula de tarjetas de categorías (Plegada por defecto) */}
              {isCategoriesListOpen && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.75rem" }}>
                  {categories.map((cat) => {
                    const isSelected = selectedCategory === cat.category;
                    const isDragOver = dragOverCategory === cat.category;

                    const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                      <div
                        key={cat.category}
                        onClick={() => setSelectedCategory(isSelected ? null : cat.category)}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          if (dragOverCategory !== cat.category) {
                            setDragOverCategory(cat.category);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverCategory === cat.category) {
                            setDragOverCategory(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const idStr = e.dataTransfer.getData("text/plain");
                          const itemId = idStr ? Number(idStr) : draggedItemId;
                          if (itemId) {
                            handleDrop(cat.category, itemId);
                          }
                        }}
                        style={{
                          padding: "0.85rem",
                          borderRadius: "var(--radius-md)",
                          background: isDragOver
                            ? "rgba(10, 132, 255, 0.22)"
                            : isSelected
                            ? "rgba(10, 132, 255, 0.15)"
                            : "var(--liquid-glass-bg-subtle, rgba(255, 255, 255, 0.04))",
                          backdropFilter: "blur(14px)",
                          WebkitBackdropFilter: "blur(14px)",
                          border: isDragOver
                            ? "2px dashed var(--apple-blue)"
                            : isSelected
                            ? "1.5px solid var(--apple-blue)"
                            : "1px solid var(--liquid-glass-border, rgba(255, 255, 255, 0.09))",
                          boxShadow: isSelected
                            ? "0 4px 18px rgba(0, 113, 227, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.2)"
                            : "inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 2px 8px rgba(0, 0, 0, 0.2)",
                          cursor: "pointer",
                          transition: "all 0.18s ease",
                          position: "relative",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <div style={{ fontSize: "0.74rem", fontWeight: 700, color: isSelected ? "var(--apple-blue)" : "var(--apple-text-secondary)" }}>
                            {cat.category}
                          </div>
                          <span style={{ fontSize: "0.72rem", color: isSelected ? "var(--apple-blue)" : "var(--apple-text-tertiary)" }}>
                            {isSelected ? "▲ Abierto" : "▼ Ver"}
                          </span>
                        </div>
                        <div style={{ fontSize: "1.1rem", fontWeight: 800, marginTop: "0.2rem", color: "var(--apple-text)" }}>
                          {cat.total.toFixed(2)} €
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "0.1rem" }}>
                          <span style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)" }}>
                            {cat.percentage}% del total mensual
                          </span>
                          {isDragOver && (
                            <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--apple-blue)" }}>
                              Soltar aquí
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Panel / Cajón inferior desplegable con los productos de la categoría seleccionada */}
              {selectedCategory && (
                <div
                  className="liquid-glass liquid-specular"
                  style={{
                    marginTop: "1.25rem",
                    padding: "1.15rem",
                    borderRadius: "var(--radius-lg)",
                    animation: "fadeSlideIn 0.25s var(--ease-spring)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: "0.75rem",
                      flexWrap: "wrap",
                      gap: "0.5rem",
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <span style={{ fontSize: "1.1rem" }}>🏷️</span>
                        <h4 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0, color: "var(--apple-text)" }}>
                          Productos en &ldquo;{selectedCategory}&rdquo;
                        </h4>
                        <span className="badge badge-blue" style={{ fontSize: "0.7rem" }}>
                          Mes actual
                        </span>
                      </div>
                      <p style={{ fontSize: "0.78rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.2rem" }}>
                        Arrastra un producto hacia cualquier categoría de arriba o chips de abajo para reclasificarlo.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedCategory(null)}
                      className="btn-ghost"
                      style={{ fontSize: "0.8rem", padding: "0.3rem 0.65rem", borderRadius: "var(--radius-full)" }}
                    >
                      ✕ Cerrar
                    </button>
                  </div>

                  {/* Chips de destino rápido */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "0.4rem",
                      overflowX: "auto",
                      paddingBottom: "0.6rem",
                      marginBottom: "0.85rem",
                    }}
                  >
                    <span style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)", whiteSpace: "nowrap" }}>
                      Mover a:
                    </span>
                    {availableCategoryTargets.map((targetCat) => (
                      <button
                        key={targetCat}
                        type="button"
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const idStr = e.dataTransfer.getData("text/plain");
                          const itemId = idStr ? Number(idStr) : draggedItemId;
                          if (itemId) handleDrop(targetCat, itemId);
                        }}
                        style={{
                          fontSize: "0.72rem",
                          fontWeight: 600,
                          padding: "0.25rem 0.65rem",
                          borderRadius: "var(--radius-full)",
                          background: targetCat === selectedCategory ? "var(--apple-blue-subtle)" : "var(--apple-surface)",
                          border: targetCat === selectedCategory ? "1px solid var(--apple-blue)" : "1px dashed var(--apple-border)",
                          color: targetCat === selectedCategory ? "var(--apple-blue)" : "var(--apple-text)",
                          cursor: "pointer",
                          whiteSpace: "nowrap",
                        }}
                        title={`Arrastra o suelta aquí para reclasificar en ${targetCat}`}
                      >
                        {targetCat}
                      </button>
                    ))}
                  </div>

                  {/* Lista de productos de la categoría seleccionada */}
                  {monthItems.filter((i) => i.category === selectedCategory).length === 0 ? (
                    <div style={{ textAlign: "center", padding: "1.5rem 1rem", color: "var(--apple-text-secondary)", fontSize: "0.85rem" }}>
                      No hay productos registrados en esta categoría este mes. Puedes arrastrar productos aquí desde otra categoría.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", maxHeight: "360px", overflowY: "auto", paddingRight: "0.25rem" }}>
                      {monthItems
                        .filter((i) => i.category === selectedCategory)
                        .map((item) => (
                          <div
                            key={item.id}
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData("text/plain", String(item.id));
                              setDraggedItemId(item.id);
                            }}
                            onDragEnd={() => {
                              setDraggedItemId(null);
                              setDragOverCategory(null);
                            }}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              padding: "0.65rem 0.85rem",
                              borderRadius: "var(--radius-sm)",
                              background: "var(--apple-surface)",
                              border: "1px solid var(--apple-border)",
                              cursor: "grab",
                              transition: "transform 0.15s ease, box-shadow 0.15s ease",
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flex: 1, minWidth: 0 }}>
                              <span
                                style={{
                                  color: "var(--apple-text-tertiary)",
                                  cursor: "grab",
                                  fontSize: "0.9rem",
                                  userSelect: "none",
                                }}
                                title="Arrastrar para mover de categoría"
                              >
                                ⋮⋮
                              </span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--apple-text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                  {item.name}
                                </div>
                                <div style={{ fontSize: "0.72rem", color: "var(--apple-text-secondary)", display: "flex", gap: "0.4rem" }}>
                                  {item.store_name && <span>{item.store_name}</span>}
                                  {item.date && <span>· {item.date}</span>}
                                  {item.quantity && <span>· cant: {item.quantity}</span>}
                                </div>
                              </div>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", marginLeft: "0.75rem" }}>
                              <span style={{ fontSize: "0.9rem", fontWeight: 700, color: "var(--apple-text)" }}>
                                {item.total_price.toFixed(2)} €
                              </span>
                              <select
                                aria-label={`Mover categoría para ${item.name}`}
                                value={item.category}
                                onChange={(e) => handleDrop(e.target.value, item.id)}
                                style={{
                                  fontSize: "0.72rem",
                                  padding: "0.25rem 0.45rem",
                                  borderRadius: "var(--radius-sm)",
                                  background: "var(--apple-surface-elevated)",
                                  color: "var(--apple-text)",
                                  border: "1px solid var(--apple-border)",
                                  cursor: "pointer",
                                }}
                              >
                                <option value={item.category} disabled>
                                  Mover a...
                                </option>
                                {availableCategoryTargets.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── VISTA: INGRESOS & NÓMINAS FAMILIARES ── */}
      {activeTab === "incomes" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          {/* Cabecera de la sección */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <h3 style={{ fontSize: "1.1rem", fontWeight: 700, margin: 0 }}>
                    💼 Nóminas & Fuentes de Ingreso Familiar
                  </h3>
                  <span
                    style={{
                      fontSize: "0.72rem",
                      padding: "0.15rem 0.55rem",
                      borderRadius: "var(--radius-full)",
                      background: "rgba(48, 209, 88, 0.15)",
                      color: "#30d158",
                      fontWeight: 700,
                    }}
                  >
                    {monthlyIncomes.length} fuentes
                  </span>
                </div>
                <p style={{ fontSize: "0.78rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.2rem" }}>
                  Configuración de nóminas periódicas de Kike y Lara, pagas extraordinarias y rendimientos de ahorro.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsIncomeModalOpen(true)}
                style={{
                  background: "#30d158",
                  color: "#000",
                  fontWeight: 700,
                  fontSize: "0.82rem",
                  padding: "0.45rem 1rem",
                  borderRadius: "var(--radius-md)",
                  border: "none",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.4rem",
                }}
              >
                <IconPlus size={14} />
                <span>Registrar Nuevo Ingreso</span>
              </button>
            </div>

            {/* Tarjetas resumen de ingresos */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                gap: "0.85rem",
                marginTop: "1.25rem",
              }}
            >
              <div style={{ padding: "0.9rem", borderRadius: "var(--radius-md)", background: "var(--apple-surface-secondary)", border: "1px solid var(--apple-border)" }}>
                <span style={{ fontSize: "0.72rem", color: "var(--apple-text-secondary)", fontWeight: 700, textTransform: "uppercase" }}>
                  Ingreso Total ({formatMonthShortEs(selectedMonthFilter)})
                </span>
                <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#30d158", marginTop: "0.2rem" }}>
                  {currentIncome.toFixed(2)} €
                </div>
                <span style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)" }}>
                  {directMonthIncomes.length > 0
                    ? `${activeMonthIncomes.length} fuentes registradas`
                    : activeMonthIncomes.length > 0
                    ? `${activeMonthIncomes.length} fuentes recurrentes activas`
                    : "Base para cálculo de ahorro"}
                </span>
              </div>

              <div style={{ padding: "0.9rem", borderRadius: "var(--radius-md)", background: "var(--apple-surface-secondary)", border: "1px solid var(--apple-border)" }}>
                <span style={{ fontSize: "0.72rem", color: "var(--apple-text-secondary)", fontWeight: 700, textTransform: "uppercase" }}>
                  Ingresos {formatMonthShortEs(prevMonthStr)}
                </span>
                <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "var(--apple-text)", marginTop: "0.2rem" }}>
                  {lastIncome.toFixed(2)} €
                </div>
                <span style={{ fontSize: "0.72rem", color: diffIncome >= 0 ? "var(--apple-green)" : "var(--apple-orange)" }}>
                  {diffIncomePercent ? `${diffIncome >= 0 ? "+" : ""}${diffIncomePercent}% vs mes anterior` : "Mes previo"}
                </span>
              </div>

              <div style={{ padding: "0.9rem", borderRadius: "var(--radius-md)", background: "var(--apple-surface-secondary)", border: "1px solid var(--apple-border)" }}>
                <span style={{ fontSize: "0.72rem", color: "var(--apple-text-secondary)", fontWeight: 700, textTransform: "uppercase" }}>
                  Ahorro Neto ({formatMonthShortEs(selectedMonthFilter)})
                </span>
                <div style={{ fontSize: "1.5rem", fontWeight: 800, color: netSavings >= 0 ? "#30d158" : "var(--apple-red)", marginTop: "0.2rem" }}>
                  {netSavings >= 0 ? "+" : ""}{netSavings.toFixed(2)} €
                </div>
                <span style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)" }}>
                  Tras cubrir {activeExpenses.current_month_total.toFixed(0)} € de gastos
                </span>
              </div>
            </div>
          </div>

          {/* Listado de Ingresos */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            {(() => {
              const prevMonthHasIncomes = monthlyIncomes.some((i) => i.month === prevMonthStr);
              const displayedIncomes = showAllMonthsIncomes ? monthlyIncomes : activeMonthIncomes;
              const isShowingInherited = !showAllMonthsIncomes && directMonthIncomes.length === 0 && activeMonthIncomes.length > 0;

              const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.65rem", marginBottom: "0.85rem" }}>
                    <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--apple-text)" }}>
                      {showAllMonthsIncomes
                        ? `Todos los Registros de Ingresos (${monthlyIncomes.length})`
                        : `Ingresos de ${formatMonthLabelEs(selectedMonthFilter)} (${displayedIncomes.length})`}
                    </div>

                    <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                      {prevMonthHasIncomes && directMonthIncomes.length === 0 && (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => {
                            startTransition(async () => {
                              await copyIncomesToMonthAction(prevMonthStr, selectedMonthFilter);
                            });
                          }}
                          className="btn-secondary"
                          style={{
                            fontSize: "0.75rem",
                            padding: "0.3rem 0.7rem",
                            borderColor: "rgba(48, 209, 88, 0.4)",
                            color: "#30d158",
                          }}
                        >
                          📋 Copiar ingresos de {formatMonthShortEs(prevMonthStr)} a {formatMonthShortEs(selectedMonthFilter)}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setShowAllMonthsIncomes((v) => !v)}
                        style={{
                          padding: "0.3rem 0.75rem",
                          borderRadius: "var(--radius-full)",
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          background: showAllMonthsIncomes ? "var(--apple-blue)" : "rgba(255, 255, 255, 0.05)",
                          color: showAllMonthsIncomes ? "#fff" : "var(--apple-text-secondary)",
                          border: "1px solid var(--apple-border)",
                          cursor: "pointer",
                        }}
                      >
                        {showAllMonthsIncomes ? `📅 Ver solo ${formatMonthShortEs(selectedMonthFilter)}` : `📚 Ver todos (${monthlyIncomes.length})`}
                      </button>
                    </div>
                  </div>

                  {isShowingInherited && (
                    <div
                      style={{
                        padding: "0.75rem 1rem",
                        borderRadius: "var(--radius-md)",
                        background: "rgba(10, 132, 255, 0.08)",
                        border: "1px solid rgba(10, 132, 255, 0.25)",
                        fontSize: "0.76rem",
                        color: "var(--apple-text-secondary)",
                        marginBottom: "0.85rem",
                        lineHeight: 1.45,
                      }}
                    >
                      ℹ️ <strong>{formatMonthLabelEs(selectedMonthFilter)}</strong> aún no tiene registros propios; se están aplicando automáticamente los ingresos <strong>recurrentes</strong> de {formatMonthShortEs(activeMonthIncomes[0]?.month || prevMonthStr)}. Si quieres incluir también ingresos extra o editarlos solo para {formatMonthShortEs(selectedMonthFilter)}, pulsa <strong>"Copiar ingresos de {formatMonthShortEs(prevMonthStr)}"</strong> o <strong>"+ Registrar Nuevo Ingreso"</strong>.
                    </div>
                  )}

                  {displayedIncomes.length === 0 ? (
                    <div style={{ padding: "2.5rem 1.5rem", textAlign: "center" }}>
                      <span style={{ fontSize: "2.5rem" }}>💼</span>
                      <h4 style={{ fontSize: "1.05rem", fontWeight: 700, marginTop: "0.75rem", marginBottom: "0.35rem" }}>
                        No hay ingresos registrados en {formatMonthLabelEs(selectedMonthFilter)}
                      </h4>
                      <p style={{ fontSize: "0.8rem", color: "var(--apple-text-secondary)", maxWidth: "420px", margin: "0 auto 1.25rem" }}>
                        Registra la nómina de Kike, la de Lara o copia los ingresos del mes anterior para calcular el ahorro real de {formatMonthShortEs(selectedMonthFilter)}.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingIncome(null);
                          setIsIncomeModalOpen(true);
                        }}
                        style={{
                          background: "#30d158",
                          color: "#000",
                          fontWeight: 700,
                          fontSize: "0.85rem",
                          padding: "0.55rem 1.25rem",
                          borderRadius: "var(--radius-md)",
                          border: "none",
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.4rem",
                        }}
                      >
                        <IconPlus size={15} />
                        <span>Registrar Ingreso en {formatMonthShortEs(selectedMonthFilter)}</span>
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                      {displayedIncomes.map((inc) => (
                        <div
                          key={inc.id}
                          style={{
                            padding: "1rem",
                            borderRadius: "var(--radius-md)",
                            background: "var(--apple-surface-secondary)",
                            border: "1px solid var(--apple-border)",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: "0.75rem",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                            <div
                              style={{
                                width: "2.5rem",
                                height: "2.5rem",
                                borderRadius: "0.6rem",
                                background: "rgba(48, 209, 88, 0.15)",
                                color: "#30d158",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: "1.2rem",
                              }}
                            >
                              💼
                            </div>
                            <div>
                              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                                <strong style={{ fontSize: "0.95rem", color: "var(--apple-text)" }}>
                                  {inc.source}
                                </strong>
                                {inc.member_name && (
                                  <span
                                    style={{
                                      fontSize: "0.7rem",
                                      padding: "0.1rem 0.5rem",
                                      borderRadius: "var(--radius-full)",
                                      background: "rgba(0, 113, 227, 0.12)",
                                      color: "var(--apple-blue)",
                                      fontWeight: 600,
                                    }}
                                  >
                                    👤 {inc.member_name}
                                  </span>
                                )}
                                {inc.is_recurring ? (
                                  <span
                                    style={{
                                      fontSize: "0.7rem",
                                      padding: "0.1rem 0.5rem",
                                      borderRadius: "var(--radius-full)",
                                      background: "rgba(48, 209, 88, 0.12)",
                                      color: "#30d158",
                                      fontWeight: 600,
                                    }}
                                  >
                                    🔄 Mensual
                                  </span>
                                ) : (
                                  <span
                                    style={{
                                      fontSize: "0.7rem",
                                      padding: "0.1rem 0.5rem",
                                      borderRadius: "var(--radius-full)",
                                      background: "rgba(255, 159, 10, 0.14)",
                                      color: "var(--apple-orange)",
                                      fontWeight: 600,
                                    }}
                                  >
                                    ✨ Puntual
                                  </span>
                                )}
                                {isShowingInherited && (
                                  <span
                                    style={{
                                      fontSize: "0.68rem",
                                      padding: "0.1rem 0.45rem",
                                      borderRadius: "var(--radius-full)",
                                      background: "rgba(10, 132, 255, 0.12)",
                                      color: "var(--apple-blue)",
                                      fontWeight: 600,
                                    }}
                                  >
                                    Heredado de {inc.month}
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", marginTop: "0.2rem", display: "flex", gap: "0.5rem" }}>
                                <span>Mes: <strong>{inc.month}</strong></span>
                                {inc.notes && <span>· {inc.notes}</span>}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                            <div style={{ textAlign: "right", marginRight: "0.35rem" }}>
                              <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "#30d158" }}>
                                +{inc.amount.toFixed(2)} €
                              </div>
                              <span style={{ fontSize: "0.7rem", color: "var(--apple-text-tertiary)" }}>
                                Neto percibido
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setEditingIncome(inc);
                                setIsIncomeModalOpen(true);
                              }}
                              className="btn-ghost"
                              style={{
                                padding: "0.25rem 0.55rem",
                                borderRadius: "var(--radius-md)",
                                fontSize: "0.75rem",
                                border: "1px solid var(--apple-border)",
                                color: "var(--apple-text-secondary)",
                              }}
                              title="Editar ingreso"
                            >
                              ✏️ Editar
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                if (confirm(`¿Eliminar el registro de ingreso "${inc.source}" (${inc.month})?`)) {
                                  startTransition(async () => {
                                    await deleteMonthlyIncomeAction(inc.id);
                                  });
                                }
                              }}
                              className="btn-ghost"
                              style={{
                                width: "28px",
                                height: "28px",
                                borderRadius: "50%",
                                padding: 0,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                color: "var(--apple-text-tertiary)",
                              }}
                              title="Eliminar ingreso"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── VISTA 2: ENERGÍA, SOLAR & SUMINISTROS ── */}
      {activeTab === "energy" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          {/* ── Instalación Fotovoltaica GoodWe & Octopus Solar Wallet ── */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1rem" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                  <h3 style={{ fontSize: "1rem", fontWeight: 700, margin: 0, letterSpacing: "-0.01em" }}>
                    ☀️ Instalación Fotovoltaica & Batería ({SOLAR_PLANT_CONFIG.peakKw} kWp)
                  </h3>
                  <span
                    style={{
                      fontSize: "0.7rem",
                      padding: "0.12rem 0.5rem",
                      borderRadius: "var(--radius-full)",
                      background: liveTelemetry ? "rgba(48, 209, 88, 0.15)" : "rgba(255, 159, 10, 0.15)",
                      color: liveTelemetry ? "#30d158" : "#ff9f0a",
                      fontWeight: 700,
                    }}
                  >
                    {haSnapshot?.goodweLive
                      ? "GoodWe Local · HA"
                      : semsTelemetry?.data
                      ? `SEMS+ En vivo · ${semsTelemetry.data.inverterStatus}`
                      : semsTelemetry?.configured
                      ? "SEMS+ sin respuesta"
                      : "Fase 1 · Modo Previsión"}
                  </span>
                </div>
                <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.2rem" }}>
                  {SOLAR_PLANT_CONFIG.panelsCount} × {SOLAR_PLANT_CONFIG.panelWatts} W (Sureste) · {SOLAR_PLANT_CONFIG.inverterModel} · Batería {SOLAR_PLANT_CONFIG.batteryCapacityKwh} kWh ({SOLAR_PLANT_CONFIG.batteryModel})
                </p>
              </div>

              {octopusSnapshot?.data && (
                <div
                  style={{
                    padding: "0.4rem 0.8rem",
                    borderRadius: "var(--radius-md)",
                    background: "rgba(48, 209, 88, 0.1)",
                    border: "1px solid rgba(48, 209, 88, 0.3)",
                    fontSize: "0.76rem",
                  }}
                >
                  <span style={{ color: "var(--apple-text-secondary)" }}>🐙 Solar Wallet: </span>
                  <strong style={{ color: "#30d158" }}>{octopusSnapshot.data.solarWalletEur.toFixed(2)} €</strong>
                </div>
              )}
            </div>

            {liveTelemetry ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.75rem" }}>
                <div style={{ padding: "0.85rem", borderRadius: "var(--radius-md)", background: "var(--apple-surface-secondary)", border: "1px solid var(--apple-border)" }}>
                  <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--apple-text-secondary)", textTransform: "uppercase" }}>☀️ Producción PV</span>
                  <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "#ff9f0a", marginTop: "0.2rem" }}>
                    {(liveTelemetry.pvPowerW / 1000).toFixed(2)} kW
                  </div>
                  <span style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)" }}>
                    Hoy: {liveTelemetry.todayGenerationKwh.toFixed(1)} kWh
                  </span>
                </div>

                <div style={{ padding: "0.85rem", borderRadius: "var(--radius-md)", background: "var(--apple-surface-secondary)", border: "1px solid var(--apple-border)" }}>
                  <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--apple-text-secondary)", textTransform: "uppercase" }}>🏠 Consumo Casa</span>
                  <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "var(--apple-text)", marginTop: "0.2rem" }}>
                    {(liveTelemetry.houseLoadW / 1000).toFixed(2)} kW
                  </div>
                  <span style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)" }}>
                    {liveTelemetry.houseLoadW} W actuales
                  </span>
                </div>

                <div style={{ padding: "0.85rem", borderRadius: "var(--radius-md)", background: "var(--apple-surface-secondary)", border: "1px solid var(--apple-border)" }}>
                  <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--apple-text-secondary)", textTransform: "uppercase" }}>🔋 Batería {SOLAR_PLANT_CONFIG.batteryCapacityKwh} kWh</span>
                  <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "#30d158", marginTop: "0.2rem" }}>
                    {liveTelemetry.batterySoc}%
                  </div>
                  <span style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)" }}>
                    {liveTelemetry.batteryPowerW > 50
                      ? `Cargando ${(liveTelemetry.batteryPowerW / 1000).toFixed(2)} kW`
                      : liveTelemetry.batteryPowerW < -50
                      ? `Descargando ${(Math.abs(liveTelemetry.batteryPowerW) / 1000).toFixed(2)} kW`
                      : "En reposo"}
                  </span>
                </div>

                <div style={{ padding: "0.85rem", borderRadius: "var(--radius-md)", background: "var(--apple-surface-secondary)", border: "1px solid var(--apple-border)" }}>
                  <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--apple-text-secondary)", textTransform: "uppercase" }}>🔌 Red Octopus</span>
                  <div
                    style={{
                      fontSize: "1.35rem",
                      fontWeight: 800,
                      color: liveTelemetry.gridPowerW < 0 ? "#30d158" : liveTelemetry.gridPowerW > 50 ? "var(--apple-orange)" : "var(--apple-text)",
                      marginTop: "0.2rem",
                    }}
                  >
                    {liveTelemetry.gridPowerW < 0
                      ? `+${(Math.abs(liveTelemetry.gridPowerW) / 1000).toFixed(2)} kW`
                      : `${(liveTelemetry.gridPowerW / 1000).toFixed(2)} kW`}
                  </div>
                  <span style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)" }}>
                    {liveTelemetry.gridPowerW < -30 ? "Vertiendo (0,07 €/kWh)" : liveTelemetry.gridPowerW > 30 ? "Comprando de red" : "Autoconsumo cero"}
                  </span>
                </div>
              </div>
            ) : (
              <div
                style={{
                  padding: "0.85rem 1rem",
                  borderRadius: "var(--radius-md)",
                  background: "var(--apple-surface-secondary)",
                  border: "1px solid var(--apple-border)",
                  fontSize: "0.78rem",
                  color: "var(--apple-text-secondary)",
                  lineHeight: 1.5,
                }}
              >
                {semsTelemetry?.error ? (
                  <span>⚠️ Error SEMS+: {semsTelemetry.error}. </span>
                ) : (
                  <span>
                    📡 Conector <strong>SEMS+</strong> y <strong>Octopus Kraken</strong> listos. Añade <code>SEMS_ACCOUNT</code>, <code>SEMS_PASSWORD</code>, <code>SEMS_STATION_ID</code> (y opcionalmente <code>OCTOPUS_EMAIL</code> / <code>OCTOPUS_PASSWORD</code>) en <code>.env.local</code> / Vercel para ver el flujo en vivo y tu saldo de Solar Wallet.
                  </span>
                )}
              </div>
            )}

            {/* Estrategia nocturna de batería */}
            <div
              style={{
                marginTop: "0.85rem",
                padding: "0.85rem 1rem",
                borderRadius: "var(--radius-md)",
                background: energyRecs.batteryStrategy.shouldChargeTonight ? "rgba(255, 159, 10, 0.1)" : "rgba(48, 209, 88, 0.08)",
                border: energyRecs.batteryStrategy.shouldChargeTonight ? "1px solid rgba(255, 159, 10, 0.35)" : "1px solid rgba(48, 209, 88, 0.25)",
              }}
            >
              <div style={{ fontSize: "0.82rem", fontWeight: 700, color: energyRecs.batteryStrategy.shouldChargeTonight ? "#ff9f0a" : "#30d158" }}>
                🔋 Estrategia Batería ({SOLAR_PLANT_CONFIG.batteryCapacityKwh} kWh): {energyRecs.batteryStrategy.title}
              </div>
              <div style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", marginTop: "0.2rem", lineHeight: 1.45 }}>
                {energyRecs.batteryStrategy.reason}
              </div>
            </div>
          </div>

          {/* ── Control Domótico & Piloto Automático Solar (Fase 2 · Home Assistant) ── */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1rem" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                  <h3 style={{ fontSize: "0.98rem", fontWeight: 700, margin: 0 }}>
                    🎛️ Control Domótico & Piloto Automático Solar
                  </h3>
                  <span
                    style={{
                      fontSize: "0.7rem",
                      padding: "0.12rem 0.5rem",
                      borderRadius: "var(--radius-full)",
                      background: haSnapshot?.connected ? "rgba(48, 209, 88, 0.15)" : "rgba(10, 132, 255, 0.14)",
                      color: haSnapshot?.connected ? "#30d158" : "var(--apple-blue)",
                      fontWeight: 700,
                    }}
                  >
                    {haSnapshot?.connected
                      ? "🟢 Home Assistant Conectado"
                      : haSnapshot?.configured
                      ? "🟠 HA sin conexión"
                      : "⚙️ Listo para Mini PC (HA_URL + HA_TOKEN)"}
                  </span>
                </div>
                <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.2rem" }}>
                  Control local de inversor GoodWe, enchufes Wi-Fi (coche 10 A y radiadores), Cecotec Ready Warm y piscina climatizada
                </p>
              </div>

              {/* Selector de modo GoodWe */}
              <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                {(
                  [
                    { id: "general", label: "☀️ Autoconsumo" },
                    { id: "eco_charge", label: "🌙 Carga Valle" },
                    { id: "backup", label: "🛡️ Backup" },
                  ] as { id: GoodWeMode; label: string }[]
                ).map((m) => {
                  const isActiveMode = (haSnapshot?.goodweMode || "").toLowerCase().includes(m.id.replace("_", " "));
                  const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={!haSnapshot?.connected || isPending}
                      onClick={() => {
                        setDomoticFeedback(null);
                        startTransition(async () => {
                          try {
                            const res = await setGoodWeModeAction(m.id);
                            setDomoticFeedback(`✅ ${res.message}`);
                          } catch (err) {
                            setDomoticFeedback(`⚠️ ${err instanceof Error ? err.message : "Error cambiando modo GoodWe"}`);
                          }
                        });
                      }}
                      style={{
                        padding: "0.3rem 0.65rem",
                        borderRadius: "var(--radius-full)",
                        fontSize: "0.73rem",
                        fontWeight: 600,
                        background: isActiveMode ? "var(--apple-blue)" : "rgba(255,255,255,0.05)",
                        color: isActiveMode ? "#fff" : "var(--apple-text-secondary)",
                        border: "1px solid var(--apple-border)",
                        cursor: haSnapshot?.connected ? "pointer" : "not-allowed",
                        opacity: haSnapshot?.connected ? 1 : 0.6,
                      }}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {domoticFeedback && (
              <div
                style={{
                  marginBottom: "0.85rem",
                  padding: "0.6rem 0.85rem",
                  borderRadius: "var(--radius-md)",
                  background: "rgba(10, 132, 255, 0.1)",
                  border: "1px solid rgba(10, 132, 255, 0.3)",
                  fontSize: "0.76rem",
                  color: "var(--apple-text)",
                }}
              >
                {domoticFeedback}
              </div>
            )}

            {/* Grid de 6 dispositivos domóticos */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "0.75rem", marginBottom: "1rem" }}>
              {(haSnapshot?.devices ?? []).map((dev) => (
                <div
                  key={dev.id}
                  style={{
                    padding: "0.85rem",
                    borderRadius: "var(--radius-md)",
                    background: "var(--apple-surface-secondary)",
                    border: dev.isOn ? "1px solid rgba(48, 209, 88, 0.45)" : "1px solid var(--apple-border)",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: "0.55rem",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
                    <div>
                      <div style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--apple-text)" }}>
                        {dev.icon} {dev.name}
                      </div>
                      <div style={{ fontSize: "0.7rem", color: "var(--apple-text-tertiary)", marginTop: "0.15rem" }}>
                        {dev.subtitle}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!haSnapshot?.connected || !dev.available || isPending}
                      onClick={() => {
                        setDomoticFeedback(null);
                        startTransition(async () => {
                          try {
                            const res = await toggleDomoticDeviceAction(dev.id as DomoticDeviceId, !dev.isOn);
                            setDomoticFeedback(`✅ ${res.message}`);
                          } catch (err) {
                            setDomoticFeedback(`⚠️ ${err instanceof Error ? err.message : "Error controlando dispositivo"}`);
                          }
                        });
                      }}
                      style={{
                        padding: "0.25rem 0.65rem",
                        borderRadius: "var(--radius-full)",
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        border: "none",
                        background: dev.isOn ? "#30d158" : "rgba(255,255,255,0.08)",
                        color: dev.isOn ? "#000" : "var(--apple-text-secondary)",
                        cursor: haSnapshot?.connected && dev.available ? "pointer" : "not-allowed",
                        opacity: haSnapshot?.connected && dev.available ? 1 : 0.55,
                      }}
                    >
                      {dev.isOn ? "ON" : "OFF"}
                    </button>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.72rem", color: "var(--apple-text-secondary)" }}>
                    <span>
                      {dev.powerW !== null
                        ? `⚡ ${dev.powerW} W`
                        : dev.temperatureC != null
                        ? `🌡️ ${dev.temperatureC}°C${dev.targetTempC != null ? ` → ${dev.targetTempC}°C` : ""}`
                        : dev.available
                        ? "Listo"
                        : "Sin vincular"}
                    </span>
                    <code style={{ fontSize: "0.65rem", color: "var(--apple-text-tertiary)" }}>{dev.entityId}</code>
                  </div>
                </div>
              ))}
            </div>

            {/* Reglas guardables de Piloto Automático Solar */}
            <div
              style={{
                padding: "0.9rem 1rem",
                borderRadius: "var(--radius-md)",
                background: "rgba(255,255,255,0.02)",
                border: "1px solid var(--apple-border)",
              }}
            >
              <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--apple-text)", marginBottom: "0.6rem" }}>
                🤖 Reglas de Optimización Automática (guardadas en BD)
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "0.55rem", fontSize: "0.76rem" }}>
                {(
                  [
                    {
                      key: "autoSurplusRadiators",
                      label: `Encender radiadores Wi-Fi solo con excedente > ${autoCfg.surplusThresholdW} W`,
                    },
                    {
                      key: "autoNightBatteryCharge",
                      label: "Programar carga batería en Valle P3 si mañana < 10 kWh",
                    },
                    {
                      key: "protectValleyPowerLimit",
                      label: `Proteger potencia nocturna P2 (5,1 kW · coche máx. ${autoCfg.evMaxAmps} A)`,
                    },
                  ] as const
                ).map((rule) => {
                  const checked = Boolean(autoCfg[rule.key]);
                  const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                    <label
                      key={rule.key}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.5rem",
                        cursor: "pointer",
                        color: checked ? "var(--apple-text)" : "var(--apple-text-secondary)",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isPending}
                        onChange={(e) => {
                          const nextVal = e.target.checked;
                          setAutoCfg((prev) => ({ ...prev, [rule.key]: nextVal }));
                          startTransition(async () => {
                            await updateSolarAutomationConfigAction({ [rule.key]: nextVal });
                          });
                        }}
                      />
                      <span>{rule.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ── Previsión Solar Salamanca (Open-Meteo GTI) ── */}
          {solarForecast && (
            <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginBottom: "0.85rem" }}>
                <div>
                  <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>
                    🌤️ Previsión Solar {solarForecast.place} (Sureste · {solarForecast.tiltDeg}°)
                  </h3>
                  <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.15rem" }}>
                    Estimación horaria para tus {SOLAR_PLANT_CONFIG.peakKw} kWp (pico limitado a {SOLAR_PLANT_CONFIG.inverterMaxKw} kW)
                  </p>
                </div>

                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  {solarForecast.days.map((d) => (
                    <div
                      key={d.date}
                      style={{
                        padding: "0.35rem 0.7rem",
                        borderRadius: "var(--radius-md)",
                        background: "var(--apple-surface-secondary)",
                        border: "1px solid var(--apple-border)",
                        fontSize: "0.75rem",
                      }}
                    >
                      <span style={{ color: "var(--apple-text-secondary)" }}>{d.label}: </span>
                      <strong style={{ color: "#ff9f0a" }}>{d.totalKwh.toFixed(1)} kWh</strong>
                      <span style={{ color: "var(--apple-text-tertiary)", marginLeft: "0.3rem" }}>({d.avgCloudCover}%☁️)</span>
                    </div>
                  ))}
                </div>
              </div>

              <SolarForecastChart data={solarForecast.todayHourly} />
            </div>
          )}

          {/* ── Semáforo Inteligente de Consumos ── */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.85rem" }}>
              <div>
                <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>
                  🚦 Semáforo de Consumo Inteligente ({energyRecs.periodInfo.period} · {energyRecs.periodInfo.name})
                </h3>
                <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.15rem" }}>
                  {energyRecs.generalSummary}
                </p>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "0.8rem" }}>
              {[energyRecs.ev, energyRecs.heating, energyRecs.washer, energyRecs.dishwasher].map((rec) => (
                <div
                  key={rec.device}
                  style={{
                    padding: "0.95rem",
                    borderRadius: "var(--radius-md)",
                    background: "var(--apple-surface-secondary)",
                    border: "1px solid var(--apple-border)",
                    borderLeft: `4px solid ${rec.statusColor}`,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem" }}>
                    <span style={{ fontSize: "0.86rem", fontWeight: 700, color: "var(--apple-text)" }}>
                      {rec.icon} {rec.title}
                    </span>
                    <span
                      style={{
                        fontSize: "0.68rem",
                        padding: "0.1rem 0.45rem",
                        borderRadius: "var(--radius-full)",
                        background: `${rec.statusColor}22`,
                        color: rec.statusColor,
                        fontWeight: 700,
                      }}
                    >
                      {rec.statusLabel}
                    </span>
                  </div>
                  <p style={{ fontSize: "0.74rem", color: "var(--apple-text-secondary)", margin: "0.45rem 0", lineHeight: 1.4 }}>
                    {rec.tip}
                  </p>
                  <div style={{ fontSize: "0.7rem", color: "var(--apple-text-tertiary)" }}>
                    ⏰ {rec.bestHours}
                  </div>
                  <div style={{ fontSize: "0.7rem", color: "var(--apple-text-secondary)", fontWeight: 600, marginTop: "0.2rem" }}>
                    💶 {rec.estimatedCost}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Tarjeta de Contratos Activos */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "0.5rem" }}>
              <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0, letterSpacing: "-0.01em" }}>
                Contratos de Suministro Energético ({elecContract?.provider || "Octopus Energy"} · {gasContract?.provider || "Naturgy"})
              </h3>
              <button
                onClick={() => setShowBillUploader(!showBillUploader)}
                className="btn-secondary"
                style={{ fontSize: "0.78rem", padding: "0.35rem 0.75rem" }}
              >
                {showBillUploader ? "Cerrar Escáner" : "Analizar Factura con IA"}
              </button>
            </div>

            {/* Subida de Facturas de Luz / Gas */}
            {showBillUploader && (
              <div
                style={{
                  padding: "1rem",
                  background: "var(--apple-surface-secondary)",
                  borderRadius: "var(--radius-lg)",
                  border: "1px solid var(--apple-border)",
                  marginBottom: "1rem",
                }}
              >
                <div style={{ fontSize: "0.82rem", fontWeight: 600, marginBottom: "0.4rem", color: "var(--apple-text)" }}>
                  Importar factura de Naturgy u otra comercializadora
                </div>
                <p style={{ fontSize: "0.75rem", color: "var(--apple-text-secondary)", marginBottom: "0.75rem" }}>
                  Sube una foto/PDF o pega el texto para actualizar las tarifas y potencias contratadas automáticamente.
                </p>

                <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
                  <label
                    className="btn-secondary"
                    style={{ fontSize: "0.78rem", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
                  >
                    <IconCamera size={14} />
                    <span>Subir Foto / PDF de Factura</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={handleEnergyBillImageUpload}
                      style={{ display: "none" }}
                    />
                  </label>
                </div>

                <form onSubmit={handleEnergyBillTextUpload} style={{ marginTop: "0.75rem" }}>
                  <textarea
                    rows={2}
                    placeholder="O pega aquí el desglose de tu factura..."
                    value={billTextInput}
                    onChange={(e) => setBillTextInput(e.target.value)}
                    className="input-field"
                    style={{ fontSize: "0.78rem" }}
                  />
                  <button
                    type="submit"
                    disabled={isPending || !billTextInput.trim()}
                    className="btn-primary"
                    style={{ fontSize: "0.76rem", padding: "0.35rem 0.85rem", marginTop: "0.4rem" }}
                  >
                    Analizar Texto
                  </button>
                </form>

                {energyUploadStatus && (
                  <div style={{ marginTop: "0.5rem", fontSize: "0.78rem", color: "var(--apple-blue)", fontWeight: 500 }}>
                    {energyUploadStatus}
                  </div>
                )}
              </div>
            )}

            {/* Tabla de Tarifas Actuales */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "0.85rem" }}>
              {/* Electricidad */}
              <div
                style={{
                  padding: "1rem",
                  borderRadius: "var(--radius-lg)",
                  background: "var(--apple-surface-secondary)",
                  border: "1px solid var(--apple-border)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase", color: "var(--apple-text-secondary)" }}>
                    Electricidad {elecContract?.access_toll || "2.0TD"} · {elecContract?.provider || "Octopus Energy"}
                  </span>
                  <span style={{ fontSize: "0.7rem", padding: "0.1rem 0.45rem", borderRadius: "var(--radius-full)", background: "rgba(52, 199, 89, 0.12)", color: "var(--apple-green)", fontWeight: 700 }}>
                    {elecContract?.tariff_name || "Octopus Solar"}
                  </span>
                </div>
                <div style={{ fontSize: "1.3rem", fontWeight: 800, marginTop: "0.4rem", color: "var(--apple-text)" }}>
                  {elecPrice.toFixed(3)} € <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--apple-text-secondary)" }}>/kWh ({energyRecs.periodInfo.period} ahora)</span>
                </div>
                <div style={{ fontSize: "0.75rem", color: "var(--apple-text-secondary)", marginTop: "0.25rem", lineHeight: 1.45 }}>
                  P1 Punta: <strong>{energyRecs.tariffPrices.p1.toFixed(3)} €</strong> · P2 Llano: <strong>{energyRecs.tariffPrices.p2.toFixed(3)} €</strong> · P3 Valle: <strong>{energyRecs.tariffPrices.p3.toFixed(3)} €</strong>
                  <br />
                  Excedentes: <strong style={{ color: "#30d158" }}>{energyRecs.tariffPrices.surplus.toFixed(3)} €/kWh</strong> (Solar Wallet máx. {energyRecs.tariffPrices.solarWalletMaxKwh} kWh/mes)
                  <br />
                  Potencia contratada: P1 <strong>{energyRecs.tariffPrices.powerP1Kw} kW</strong> / P2 <strong>{energyRecs.tariffPrices.powerP2Kw} kW</strong> ({energyRecs.tariffPrices.powerPriceP1.toFixed(2)} €/kW/día)
                </div>
              </div>

              {/* Gas */}
              <div
                style={{
                  padding: "1rem",
                  borderRadius: "var(--radius-lg)",
                  background: "var(--apple-surface-secondary)",
                  border: "1px solid var(--apple-border)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase", color: "var(--apple-text-secondary)" }}>
                    Gas Natural RL.2
                  </span>
                  <span style={{ fontSize: "0.7rem", padding: "0.1rem 0.45rem", borderRadius: "var(--radius-full)", background: "rgba(52, 199, 89, 0.12)", color: "var(--apple-green)", fontWeight: 700 }}>
                    Vigente
                  </span>
                </div>
                <div style={{ fontSize: "1.3rem", fontWeight: 800, marginTop: "0.4rem", color: "var(--apple-text)" }}>
                  {gasPrice} € <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--apple-text-secondary)" }}>/kWh</span>
                </div>
                <div style={{ fontSize: "0.75rem", color: "var(--apple-text-secondary)", marginTop: "0.25rem", lineHeight: 1.4 }}>
                  Naturgy (Tarifa Por Uso Gas). Calefacción y ACS. Término fijo: 9.55 €/mes.
                </div>
              </div>
            </div>
          </div>

          {/* ── Facturación Mensual de Suministros (Luz, Agua, Gas, Internet, Teléfono...) ── */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "0.5rem" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0, letterSpacing: "-0.01em" }}>
                    Facturación Mensual de Suministros
                  </h3>
                  <span
                    style={{
                      fontSize: "0.7rem",
                      fontWeight: 700,
                      padding: "0.1rem 0.45rem",
                      borderRadius: "var(--radius-full)",
                      background: "rgba(0, 113, 227, 0.12)",
                      color: "var(--apple-blue)",
                    }}
                  >
                    Control Manual Sin Factura
                  </span>
                </div>
                <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.15rem" }}>
                  Introduce directamente el importe del mes de tus recibos (luz, agua, gas, fibra, móvil...)
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsUtilityModalOpen(true)}
                className="btn-primary"
                style={{ fontSize: "0.78rem", padding: "0.4rem 0.85rem", gap: "0.35rem" }}
              >
                <IconPlus size={13} />
                <span>Registrar Factura del Mes</span>
              </button>
            </div>

            {/* KPI Resumen del Mes Actual */}
            {(() => {
              const activeMonthStr = selectedMonthFilter;
              const thisMonthBills = utilityBills.filter(
                (b) => b.billing_month === activeMonthStr || (!b.billing_month && b.issue_date?.startsWith(activeMonthStr))
              );
              const thisMonthTotal = thisMonthBills.reduce((sum, b) => sum + b.amount, 0);
              const displayedBills = showAllMonthsBills ? utilityBills : thisMonthBills;

              const serviceBadges: Record<string, { icon: string; name: string; color: string }> = {
                luz: { icon: "💡", name: "Luz", color: "#f59e0b" },
                gas: { icon: "🔥", name: "Gas", color: "#ef4444" },
                agua: { icon: "💧", name: "Agua", color: "#06b6d4" },
                internet: { icon: "🌐", name: "Fibra / Internet", color: "#3b82f6" },
                telefono: { icon: "📱", name: "Teléfono Móvil", color: "#8b5cf6" },
                otro: { icon: "📦", name: "Otros", color: "#64748b" },
              };

              const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                <div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: "0.75rem",
                      padding: "0.85rem 1rem",
                      borderRadius: "var(--radius-md)",
                      background: "var(--apple-surface-secondary)",
                      border: "1px solid var(--apple-border)",
                      marginBottom: "1rem",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: "0.72rem", color: "var(--apple-text-secondary)", textTransform: "uppercase", fontWeight: 700, letterSpacing: "0.05em" }}>
                        Total Suministros ({formatMonthLabelEs(selectedMonthFilter)})
                      </div>
                      <div style={{ fontSize: "1.45rem", fontWeight: 800, color: "var(--apple-text)", marginTop: "0.2rem" }}>
                        {thisMonthTotal > 0 ? `${thisMonthTotal.toFixed(2)} €` : "0.00 €"}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                      {Object.entries(serviceBadges).map(([svcKey, svcMeta]) => {
                        const billsForSvc = thisMonthBills.filter((b) => b.service === svcKey);
                        const sumForSvc = billsForSvc.reduce((acc, b) => acc + b.amount, 0);
                        if (sumForSvc <= 0) return null;
                        const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                          <div
                            key={svcKey}
                            style={{
                              padding: "0.3rem 0.6rem",
                              borderRadius: "var(--radius-full)",
                              background: "rgba(255, 255, 255, 0.05)",
                              border: "1px solid var(--apple-border)",
                              fontSize: "0.75rem",
                              display: "flex",
                              alignItems: "center",
                              gap: "0.3rem",
                            }}
                          >
                            <span>{svcMeta.icon}</span>
                            <span style={{ fontWeight: 600, color: "var(--apple-text)" }}>{svcMeta.name}:</span>
                            <span style={{ fontWeight: 700, color: svcMeta.color }}>{sumForSvc.toFixed(2)} €</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Listado de Facturas Registradas */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.65rem", flexWrap: "wrap", gap: "0.5rem" }}>
                    <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--apple-text-secondary)" }}>
                      {showAllMonthsBills
                        ? `Todas las facturas (${utilityBills.length})`
                        : `Facturas de ${formatMonthLabelEs(selectedMonthFilter)} (${thisMonthBills.length})`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllMonthsBills((v) => !v)}
                      style={{
                        padding: "0.25rem 0.65rem",
                        borderRadius: "var(--radius-full)",
                        fontSize: "0.73rem",
                        fontWeight: 600,
                        background: showAllMonthsBills ? "var(--apple-blue)" : "rgba(255, 255, 255, 0.05)",
                        color: showAllMonthsBills ? "#fff" : "var(--apple-text-secondary)",
                        border: "1px solid var(--apple-border)",
                        cursor: "pointer",
                      }}
                    >
                      {showAllMonthsBills ? `📅 Ver solo ${formatMonthShortEs(selectedMonthFilter)}` : `📚 Ver todas (${utilityBills.length})`}
                    </button>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                    {displayedBills.length === 0 ? (
                      <div style={{ padding: "1.5rem", textAlign: "center", color: "var(--apple-text-secondary)", background: "rgba(255, 255, 255, 0.02)", borderRadius: "var(--radius-md)" }}>
                        <p style={{ margin: 0, fontSize: "0.85rem", fontWeight: 500 }}>
                          No hay facturas registradas en {formatMonthLabelEs(selectedMonthFilter)}.
                        </p>
                        <p style={{ margin: 0, marginTop: "0.2rem", fontSize: "0.76rem" }}>
                          Pulsa en <b>"Registrar Factura del Mes"</b> para añadir un recibo o cambia a <b>"Ver todas"</b> para consultar otros meses.
                        </p>
                      </div>
                    ) : (
                      displayedBills.map((ub) => {
                        const meta = serviceBadges[ub.service] || serviceBadges.otro;
                        // Formatear mes de facturación ej. 2026-11 -> Noviembre 2026
                        let formattedMonth = ub.billing_month;
                        try {
                          const [y, m] = ub.billing_month.split("-");
                          const d = new Date(parseInt(y, 10), parseInt(m, 10) - 1, 1);
                          formattedMonth = d.toLocaleDateString("es-ES", { month: "long", year: "numeric" });
                        } catch {}

                        const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                          <div
                            key={ub.id}
                            style={{
                              padding: "0.75rem 1rem",
                              borderRadius: "var(--radius-md)",
                              background: "var(--apple-surface-secondary)",
                              border: "1px solid var(--apple-border)",
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              flexWrap: "wrap",
                              gap: "0.6rem",
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                              <span style={{ fontSize: "1.2rem" }}>{meta.icon}</span>
                              <div>
                                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                                  <span style={{ fontWeight: 700, fontSize: "0.88rem", color: "var(--apple-text)" }}>
                                    {meta.name}
                                  </span>
                                  {ub.provider && (
                                    <span
                                      style={{
                                        fontSize: "0.72rem",
                                        padding: "0.1rem 0.45rem",
                                        borderRadius: "var(--radius-full)",
                                        background: "rgba(255, 255, 255, 0.08)",
                                        color: "var(--apple-text-secondary)",
                                      }}
                                    >
                                      {ub.provider}
                                    </span>
                                  )}
                                  <span style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)" }}>
                                    · Mes: <b style={{ textTransform: "capitalize", color: "var(--apple-text-secondary)" }}>{formattedMonth}</b>
                                  </span>
                                </div>
                                <div style={{ fontSize: "0.74rem", color: "var(--apple-text-secondary)", marginTop: "0.15rem" }}>
                                  Fecha cargo: {ub.issue_date} {ub.notes ? `· ${ub.notes}` : ""}
                                </div>
                              </div>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
                              <span style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--apple-text)" }}>
                                {ub.amount.toFixed(2)} €
                              </span>
                              <button
                                type="button"
                                onClick={() => startTransition(() => deleteUtilityBillAction(ub.id))}
                                className="btn-ghost"
                                style={{ width: "26px", height: "26px", borderRadius: "50%", padding: 0, justifyContent: "center", color: "var(--apple-text-tertiary)" }}
                                title="Eliminar factura"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Optimización de Horarios y Equipamiento */}
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0, marginBottom: "0.85rem", letterSpacing: "-0.01em" }}>
              Recomendaciones de Optimización de Hábitos
            </h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.85rem" }}>
              <div style={{ padding: "0.9rem", borderRadius: "var(--radius-md)", background: "var(--liquid-glass-bg-subtle)", border: "1px solid var(--liquid-glass-border)" }}>
                <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--apple-blue)" }}>
                  Coche Eléctrico (VE)
                </div>
                <p style={{ fontSize: "0.82rem", margin: 0, marginTop: "0.3rem", color: "var(--apple-text)", lineHeight: 1.4 }}>
                  Ventana óptima: <b>00:00 - 07:30</b> (Periodo P2 Valle). Se evitan picos de potencia con cocina y calefacción.
                </p>
              </div>

              <div style={{ padding: "0.9rem", borderRadius: "var(--radius-md)", background: "var(--liquid-glass-bg-subtle)", border: "1px solid var(--liquid-glass-border)" }}>
                <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--apple-blue)" }}>
                  Electrodomésticos de Alto Consumo
                </div>
                <p style={{ fontSize: "0.82rem", margin: 0, marginTop: "0.3rem", color: "var(--apple-text)", lineHeight: 1.4 }}>
                  Lavavajillas y secadora programados a partir de las <b>23:00</b> o fines de semana para maximizar el margen de potencia.
                </p>
              </div>

              <div style={{ padding: "0.9rem", borderRadius: "var(--radius-md)", background: "var(--liquid-glass-bg-subtle)", border: "1px solid var(--liquid-glass-border)" }}>
                <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--apple-blue)" }}>
                  Climatización Térmica
                </div>
                <p style={{ fontSize: "0.82rem", margin: 0, marginTop: "0.3rem", color: "var(--apple-text)", lineHeight: 1.4 }}>
                  Termostato a <b>20.0 °C día</b> y <b>17.5 °C noche</b>. Ventilación natural recomendada entre 13:00 y 15:00.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── VISTA 3: GASTOS FIJOS, HIPOTECA & INVERSIONES ── */}
      {activeTab === "recurring" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.15rem", flexWrap: "wrap", gap: "0.75rem" }}>
              <div>
                <h3 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0, letterSpacing: "-0.01em" }}>
                  Gastos Fijos, Hipoteca & Inversiones Periódicas
                </h3>
                <p style={{ fontSize: "0.78rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.15rem" }}>
                  Compromisos recurrentes (hipoteca, inversiones, cuota de comunidad...) que se contabilizan automáticamente cada mes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setManualExpenseType("recurring");
                  setIsManualExpenseOpen(true);
                }}
                className="btn-primary"
                style={{ fontSize: "0.8rem", padding: "0.45rem 1rem", gap: "0.35rem" }}
              >
                <IconPlus size={14} />
                <span>Añadir Gasto Fijo</span>
              </button>
            </div>

            {/* Tarjeta de Resumen de Compromiso Fijo */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: "0.85rem",
                marginBottom: "1.25rem",
              }}
            >
              <div
                style={{
                  padding: "1rem",
                  borderRadius: "var(--radius-lg)",
                  background: "var(--apple-surface-secondary)",
                  border: "1px solid var(--apple-border)",
                }}
              >
                <div style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--apple-text-secondary)" }}>
                  Compromiso Fijo ({formatMonthShortEs(selectedMonthFilter)})
                </div>
                <div style={{ fontSize: "1.45rem", fontWeight: 800, color: "var(--apple-text)", marginTop: "0.25rem" }}>
                  {(activeExpenses.recurring_total ?? 0).toFixed(2)}{" "}
                  € <span style={{ fontSize: "0.8rem", fontWeight: 500, color: "var(--apple-text-secondary)" }}>/ mes</span>
                </div>
                <div style={{ fontSize: "0.74rem", color: "var(--apple-green)", marginTop: "0.2rem", fontWeight: 600 }}>
                  ✓ Se suma de forma automática a los totales y gráficos mensuales
                </div>
              </div>

              <div
                style={{
                  padding: "1rem",
                  borderRadius: "var(--radius-lg)",
                  background: "var(--apple-surface-secondary)",
                  border: "1px solid var(--apple-border)",
                }}
              >
                <div style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--apple-text-secondary)" }}>
                  Gastos Fijos Activos
                </div>
                <div style={{ fontSize: "1.45rem", fontWeight: 800, color: "var(--apple-text)", marginTop: "0.25rem" }}>
                  {(recurringExpenses ?? []).filter((r) => r.active).length}{" "}
                  <span style={{ fontSize: "0.8rem", fontWeight: 500, color: "var(--apple-text-secondary)" }}>de {(recurringExpenses ?? []).length} registrados</span>
                </div>
                <div style={{ fontSize: "0.74rem", color: "var(--apple-text-secondary)", marginTop: "0.2rem" }}>
                  Puedes pausar o reactivar cualquier cuota en cualquier momento
                </div>
              </div>
            </div>

            {/* Listado de Gastos Fijos */}
            {(!recurringExpenses || recurringExpenses.length === 0) ? (
              <div
                style={{
                  padding: "2.5rem 1.5rem",
                  textAlign: "center",
                  borderRadius: "var(--radius-lg)",
                  background: "rgba(255, 255, 255, 0.02)",
                  border: "1px dashed var(--apple-border)",
                }}
              >
                <div style={{ fontSize: "2rem", marginBottom: "0.5rem" }}>🏠 📈 🏢</div>
                <h4 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0, color: "var(--apple-text)" }}>
                  No tienes gastos fijos periódicos registrados todavía
                </h4>
                <p style={{ fontSize: "0.82rem", color: "var(--apple-text-secondary)", margin: "0.4rem 0 1rem 0" }}>
                  Añade aquí la hipoteca, aportaciones a fondos de inversión, cuota de la comunidad, seguro de moto o coche fraccionado, etc., y se contabilizarán automáticamente a partir del mes que indiques.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setManualExpenseType("recurring");
                    setIsManualExpenseOpen(true);
                  }}
                  className="btn-primary"
                  style={{ fontSize: "0.82rem", padding: "0.5rem 1.15rem", gap: "0.35rem" }}
                >
                  <IconPlus size={14} />
                  <span>Añadir Primer Gasto Fijo</span>
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                {recurringExpenses.map((rec) => {
                  let freqDesc = "Cobro mensual";
                  let monthlyEquivalent = rec.amount;
                  if (rec.frequency === "2_plazos") {
                    freqDesc = `Fraccionado en 2 mensualidades (${rec.amount.toFixed(2)} €/cuota)`;
                    monthlyEquivalent = (rec.amount * 2) / 12;
                  } else if (rec.frequency === "3_plazos") {
                    freqDesc = `Fraccionado en 3 mensualidades (${rec.amount.toFixed(2)} €/cuota)`;
                    monthlyEquivalent = (rec.amount * 3) / 12;
                  } else if (rec.frequency === "trimestral") {
                    freqDesc = `Trimestral (${rec.amount.toFixed(2)} €/cuota)`;
                    monthlyEquivalent = (rec.amount * 4) / 12;
                  } else if (rec.frequency === "anual") {
                    freqDesc = `Pago único anual (${rec.amount.toFixed(2)} €/año)`;
                    monthlyEquivalent = rec.amount / 12;
                  }

                  const categoryEmoji =
                    rec.category.includes("Hipoteca") || rec.category.includes("Vivienda")
                      ? "🏠"
                      : rec.category.includes("Inversión") || rec.category.includes("Ahorro")
                      ? "📈"
                      : rec.category.includes("Comunidad")
                      ? "🏢"
                      : rec.category.includes("Colegio") || rec.category.includes("Educación")
                      ? "🎓"
                      : rec.category.includes("Seguro")
                      ? "🏍️"
                      : rec.category.includes("Suscripción")
                      ? "💳"
                      : "🔄";

                  const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                    <div
                      key={rec.id}
                      style={{
                        padding: "1rem 1.2rem",
                        borderRadius: "var(--radius-lg)",
                        background: rec.active ? "var(--apple-surface-secondary)" : "rgba(255, 255, 255, 0.02)",
                        border: "1px solid var(--apple-border)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: "0.85rem",
                        opacity: rec.active ? 1 : 0.6,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
                        <div
                          style={{
                            width: "2.4rem",
                            height: "2.4rem",
                            borderRadius: "0.65rem",
                            background: "rgba(94, 92, 230, 0.15)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "1.25rem",
                          }}
                        >
                          {categoryEmoji}
                        </div>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                            <span style={{ fontWeight: 700, fontSize: "0.95rem", color: "var(--apple-text)" }}>
                              {rec.title}
                            </span>
                            <span
                              style={{
                                fontSize: "0.68rem",
                                fontWeight: 600,
                                padding: "0.15rem 0.5rem",
                                borderRadius: "var(--radius-full)",
                                background: "rgba(94, 92, 230, 0.15)",
                                color: "#af52de",
                              }}
                            >
                              {rec.category}
                            </span>
                            {!rec.active && (
                              <span
                                style={{
                                  fontSize: "0.68rem",
                                  fontWeight: 600,
                                  padding: "0.15rem 0.5rem",
                                  borderRadius: "var(--radius-full)",
                                  background: "rgba(255, 255, 255, 0.1)",
                                  color: "var(--apple-text-tertiary)",
                                }}
                              >
                                Pausado
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", marginTop: "0.25rem" }}>
                            {rec.provider && <strong>{rec.provider} · </strong>}
                            {freqDesc} · Desde: {rec.start_month}
                            {rec.day_of_month ? ` (día ${rec.day_of_month})` : ""}
                          </div>
                          {rec.notes && (
                            <div style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)", marginTop: "0.2rem" }}>
                              {rec.notes}
                            </div>
                          )}
                        </div>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--apple-text)" }}>
                            {rec.amount.toFixed(2)} €
                          </div>
                          <div style={{ fontSize: "0.72rem", color: "var(--apple-text-secondary)" }}>
                            {rec.frequency === "mensual" ? "/ mes" : `~${monthlyEquivalent.toFixed(2)} €/mes`}
                          </div>
                        </div>

                        <div style={{ display: "flex", gap: "0.35rem" }}>
                          <button
                            type="button"
                            onClick={() => startTransition(() => toggleRecurringExpenseActiveAction(rec.id))}
                            className="btn-secondary"
                            style={{ fontSize: "0.74rem", padding: "0.3rem 0.65rem" }}
                            title={rec.active ? "Pausar gasto" : "Reactivar gasto"}
                          >
                            {rec.active ? "Pausar" : "Activar"}
                          </button>
                          <button
                            type="button"
                            onClick={() => startTransition(() => deleteRecurringExpenseAction(rec.id))}
                            className="btn-ghost"
                            style={{ width: "28px", height: "28px", borderRadius: "50%", padding: 0, justifyContent: "center", color: "var(--apple-text-tertiary)" }}
                            title="Eliminar gasto periódico"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── VISTA 4: PÓLIZAS & SEGUROS ── */}
      {activeTab === "insurances" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "0.5rem" }}>
              <div>
                <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0, letterSpacing: "-0.01em" }}>
                  Pólizas de Seguros Familiares
                </h3>
                <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.1rem" }}>
                  Aviso automático 30 días antes de la renovación anual, desglose de cuotas y archivo de pólizas
                </p>
              </div>
              <button
                onClick={() => setShowAddInsurance(!showAddInsurance)}
                className="btn-primary"
                style={{ fontSize: "0.78rem", padding: "0.35rem 0.85rem", gap: "0.35rem" }}
              >
                <IconPlus size={13} />
                <span>{showAddInsurance ? "Cerrar" : "Añadir Póliza"}</span>
              </button>
            </div>

            {/* Formulario Añadir Póliza */}
            {showAddInsurance && (
              <form
                action={async (fd) => {
                  await addFamilyInsuranceAction(fd);
                  setInsuranceDocUrl(null);
                  setShowAddInsurance(false);
                }}
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                  gap: "0.6rem",
                  padding: "1rem",
                  background: "var(--apple-surface-secondary)",
                  borderRadius: "var(--radius-lg)",
                  border: "1px solid var(--apple-border)",
                  marginBottom: "1.25rem",
                }}
              >
                <input type="text" name="title" placeholder="Título (ej. Seguro Hogar / Moto)" required className="input-field" />
                <select name="category" className="input-field">
                  <option value="hogar">Hogar</option>
                  <option value="coche">Coche / Moto</option>
                  <option value="salud">Salud Privada</option>
                  <option value="vida">Vida</option>
                  <option value="decesos">Decesos</option>
                  <option value="otro">Otro</option>
                </select>
                <input type="text" name="provider" placeholder="Compañía (ej. Mapfre / Mutua)" required className="input-field" />
                <input type="text" name="policyNumber" placeholder="Nº de Póliza" className="input-field" />
                <input type="number" step="0.01" name="annualCost" placeholder="Coste total año (€)" required className="input-field" />
                <select name="paymentFrequency" className="input-field">
                  <option value="anual">1 pago único anual</option>
                  <option value="2_plazos">Fraccionado en 2 mensualidades / semestral (ej. moto/coche)</option>
                  <option value="3_plazos">Fraccionado en 3 mensualidades (ej. coche/moto)</option>
                  <option value="trimestral">4 cuotas trimestrales</option>
                  <option value="mensual">12 mensualidades / mensual</option>
                </select>
                <input type="date" name="renewalDate" required className="input-field" />
                <input type="text" name="notes" placeholder="Notas (franquicia, cobertura...)" className="input-field" style={{ gridColumn: "1 / -1" }} />

                {/* Subir archivo de póliza */}
                <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", padding: "0.3rem 0" }}>
                  <label
                    className="btn-secondary"
                    style={{ fontSize: "0.78rem", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "0.35rem" }}
                  >
                    <span>📄</span>
                    <span>{isUploadingInsuranceDoc ? "Subiendo póliza..." : insuranceDocUrl ? "✓ Póliza adjuntada" : "Adjuntar Póliza (PDF o Foto)"}</span>
                    <input
                      type="file"
                      accept="application/pdf,image/*"
                      disabled={isUploadingInsuranceDoc}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setIsUploadingInsuranceDoc(true);
                        const fd = new FormData();
                        fd.append("file", file);
                        try {
                          const res = await fetch("/api/documents", { method: "POST", body: fd });
                          const data = await res.json();
                          if (data.url) setInsuranceDocUrl(data.url);
                        } catch (err) {
                          console.error("Error al subir póliza:", err);
                        } finally {
                          setIsUploadingInsuranceDoc(false);
                        }
                      }}
                      style={{ display: "none" }}
                    />
                  </label>
                  {insuranceDocUrl && (
                    <span style={{ fontSize: "0.75rem", color: "var(--apple-green)", fontWeight: 600 }}>
                      ✓ Póliza lista para guardar
                    </span>
                  )}
                  <input type="hidden" name="documentUrl" value={insuranceDocUrl || ""} />
                </div>

                <button type="submit" className="btn-primary" style={{ gridColumn: "1 / -1", padding: "0.45rem", fontSize: "0.8rem" }}>
                  Guardar Póliza
                </button>
              </form>
            )}

            {/* Lista de Pólizas */}
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              {insurances.length === 0 ? (
                <div style={{ padding: "2rem", textAlign: "center", color: "var(--apple-text-secondary)", background: "rgba(255, 255, 255, 0.02)", borderRadius: "var(--radius-lg)" }}>
                  <div style={{ fontSize: "1.6rem", marginBottom: "0.4rem" }}>🛡️</div>
                  <p style={{ fontWeight: 600, fontSize: "0.92rem", margin: 0, color: "var(--apple-text)" }}>
                    Sin pólizas registradas
                  </p>
                  <p style={{ fontSize: "0.78rem", margin: 0, marginTop: "0.25rem" }}>
                    Los datos de prueba han sido eliminados. Pulsa en <b>"Añadir Póliza"</b> para incorporar tus seguros reales (Hogar, Coche, Salud, Vida...) y adjuntar el documento o foto de la póliza.
                  </p>
                </div>
              ) : (
                insurances.map((pol) => {
                  const renewal = new Date(pol.renewal_date);
                  const daysUntilRenewal = Math.round((renewal.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
                  const isRenewingSoon = daysUntilRenewal <= 45 && daysUntilRenewal >= 0;

                  const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                    <div
                      key={pol.id}
                      style={{
                        padding: "0.95rem 1.1rem",
                        borderRadius: "var(--radius-md)",
                        background: "var(--apple-surface-secondary)",
                        border: "1px solid var(--apple-border)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: "0.75rem",
                      }}
                    >
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                          <span style={{ fontSize: "0.92rem", fontWeight: 700, color: "var(--apple-text)" }}>
                            {pol.title}
                          </span>
                          <span style={{ fontSize: "0.72rem", padding: "0.1rem 0.45rem", borderRadius: "var(--radius-full)", background: "rgba(255, 255, 255, 0.08)", color: "var(--apple-text-secondary)", textTransform: "capitalize" }}>
                            {pol.provider}
                          </span>
                          {isRenewingSoon && (
                            <span style={{ fontSize: "0.7rem", padding: "0.1rem 0.45rem", borderRadius: "var(--radius-full)", background: "rgba(255, 159, 10, 0.15)", color: "var(--apple-orange)", fontWeight: 700 }}>
                              Renovación en {daysUntilRenewal} días
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", marginTop: "0.25rem" }}>
                          Póliza: <code>{pol.policy_number || "S/N"}</code> · Vencimiento: {pol.renewal_date} ·{" "}
                          <span style={{ color: "var(--apple-text)", fontWeight: 600 }}>
                            {pol.payment_frequency === "2_plazos" || pol.payment_frequency === "semestral"
                              ? `Fraccionado en 2 mensualidades (2 x ${(pol.annual_cost / 2).toFixed(2)} €)`
                              : pol.payment_frequency === "3_plazos"
                              ? `Fraccionado en 3 mensualidades (3 x ${(pol.annual_cost / 3).toFixed(2)} €)`
                              : pol.payment_frequency === "trimestral"
                              ? `Trimestral (4 x ${(pol.annual_cost / 4).toFixed(2)} €)`
                              : pol.payment_frequency === "mensual"
                              ? `Mensual (12 x ${(pol.annual_cost / 12).toFixed(2)} €)`
                              : "Pago único anual"}
                          </span>
                        </div>
                        {pol.notes && (
                          <div style={{ fontSize: "0.74rem", color: "var(--apple-text-tertiary)", marginTop: "0.2rem" }}>
                            {pol.notes}
                          </div>
                        )}
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                        {pol.document_url && (
                          <button
                            type="button"
                            onClick={() => setViewingDoc({ title: `Póliza: ${pol.title} (${pol.provider})`, url: pol.document_url! })}
                            className="btn-secondary"
                            style={{ fontSize: "0.74rem", padding: "0.28rem 0.65rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
                          >
                            <span>📄</span>
                            <span>Ver Póliza</span>
                          </button>
                        )}
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "var(--apple-text)" }}>
                            {pol.annual_cost.toFixed(2)} €
                          </div>
                          <div style={{ fontSize: "0.7rem", color: "var(--apple-text-secondary)" }}>
                            {pol.payment_frequency === "3_plazos"
                              ? `${(pol.annual_cost / 3).toFixed(2)} €/plazo (3 meses)`
                              : pol.payment_frequency === "2_plazos" || pol.payment_frequency === "semestral"
                              ? `${(pol.annual_cost / 2).toFixed(2)} €/plazo (2 meses)`
                              : pol.payment_frequency === "trimestral"
                              ? `${(pol.annual_cost / 4).toFixed(2)} €/trimestre`
                              : pol.payment_frequency === "mensual"
                              ? `${(pol.annual_cost / 12).toFixed(2)} €/mes`
                              : "Pago único anual"}
                          </div>
                        </div>
                        <button
                          onClick={() => startTransition(() => deleteFamilyInsuranceAction(pol.id))}
                          className="btn-ghost"
                          style={{ width: "26px", height: "26px", borderRadius: "50%", padding: 0, justifyContent: "center", color: "var(--apple-text-tertiary)" }}
                          title="Eliminar póliza"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── VISTA 4: GARANTÍAS DE COMPRAS DE VALOR ── */}
      {activeTab === "warranties" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "0.5rem" }}>
              <div>
                <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0, letterSpacing: "-0.01em" }}>
                  Garantías & Bienes de Consumo (3 Años)
                </h3>
                <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.1rem" }}>
                  Control de vigencia legal y tickets o facturas asociadas de electrodomésticos y tecnología
                </p>
              </div>
              <button
                onClick={() => setShowAddWarranty(!showAddWarranty)}
                className="btn-primary"
                style={{ fontSize: "0.78rem", padding: "0.35rem 0.85rem", gap: "0.35rem" }}
              >
                <IconPlus size={13} />
                <span>{showAddWarranty ? "Cerrar" : "Registrar Garantía"}</span>
              </button>
            </div>

            {/* Formulario Añadir Garantía */}
            {showAddWarranty && (
              <form
                action={async (fd) => {
                  await addWarrantyAction(fd);
                  setWarrantyDocUrl(null);
                  setShowAddWarranty(false);
                }}
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                  gap: "0.6rem",
                  padding: "1rem",
                  background: "var(--apple-surface-secondary)",
                  borderRadius: "var(--radius-lg)",
                  border: "1px solid var(--apple-border)",
                  marginBottom: "1.25rem",
                }}
              >
                <input type="text" name="itemName" placeholder="Artículo (ej. Portátil Apple)" required className="input-field" />
                <input type="text" name="storeName" placeholder="Tienda (ej. El Corte Inglés)" className="input-field" />
                <input type="date" name="purchaseDate" required className="input-field" />
                <input type="number" name="warrantyYears" defaultValue={3} placeholder="Años garantía" className="input-field" />
                <input type="number" step="0.01" name="price" placeholder="Importe de compra (€)" className="input-field" />
                <input type="text" name="notes" placeholder="Notas adicionales..." className="input-field" style={{ gridColumn: "1 / -1" }} />

                {/* Subir foto de ticket o factura */}
                <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", padding: "0.3rem 0" }}>
                  <label
                    className="btn-secondary"
                    style={{ fontSize: "0.78rem", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "0.35rem" }}
                  >
                    <span>🧾</span>
                    <span>{isUploadingWarrantyDoc ? "Subiendo ticket..." : warrantyDocUrl ? "✓ Ticket adjuntado" : "Adjuntar Foto del Ticket o Factura"}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      disabled={isUploadingWarrantyDoc}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setIsUploadingWarrantyDoc(true);
                        const fd = new FormData();
                        fd.append("file", file);
                        try {
                          const res = await fetch("/api/documents", { method: "POST", body: fd });
                          const data = await res.json();
                          if (data.url) setWarrantyDocUrl(data.url);
                        } catch (err) {
                          console.error("Error al subir ticket de garantía:", err);
                        } finally {
                          setIsUploadingWarrantyDoc(false);
                        }
                      }}
                      style={{ display: "none" }}
                    />
                  </label>
                  {warrantyDocUrl && (
                    <span style={{ fontSize: "0.75rem", color: "var(--apple-green)", fontWeight: 600 }}>
                      ✓ Ticket listo para guardar
                    </span>
                  )}
                  <input type="hidden" name="documentUrl" value={warrantyDocUrl || ""} />
                </div>

                <button type="submit" className="btn-primary" style={{ gridColumn: "1 / -1", padding: "0.45rem", fontSize: "0.8rem" }}>
                  Guardar Garantía
                </button>
              </form>
            )}

            {/* Listado de Garantías */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: "0.85rem" }}>
              {warranties.length === 0 ? (
                <div style={{ gridColumn: "1 / -1", padding: "2rem", textAlign: "center", color: "var(--apple-text-secondary)", background: "rgba(255, 255, 255, 0.02)", borderRadius: "var(--radius-lg)" }}>
                  <div style={{ fontSize: "1.6rem", marginBottom: "0.4rem" }}>🧾</div>
                  <p style={{ fontWeight: 600, fontSize: "0.92rem", margin: 0, color: "var(--apple-text)" }}>
                    Sin garantías registradas
                  </p>
                  <p style={{ fontSize: "0.78rem", margin: 0, marginTop: "0.25rem" }}>
                    Los datos de prueba han sido eliminados. Pulsa en <b>"Registrar Garantía"</b> para añadir tus electrodomésticos, dispositivos o compras de valor con su foto de ticket.
                  </p>
                </div>
              ) : (
                warranties.map((w) => {
                  const pDate = new Date(w.purchase_date);
                  const expiry = new Date(pDate);
                  expiry.setFullYear(expiry.getFullYear() + w.warranty_years);
                  const daysRemaining = Math.round((expiry.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
                  const isValid = daysRemaining > 0;

                  const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                    <div
                      key={w.id}
                      style={{
                        padding: "1rem",
                        borderRadius: "var(--radius-lg)",
                        background: "var(--apple-surface-secondary)",
                        border: "1px solid var(--apple-border)",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        gap: "0.65rem",
                      }}
                    >
                      <div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.35rem" }}>
                          <span
                            style={{
                              fontSize: "0.7rem",
                              fontWeight: 700,
                              padding: "0.15rem 0.5rem",
                              borderRadius: "var(--radius-full)",
                              background: isValid ? "rgba(52, 199, 89, 0.12)" : "rgba(255, 69, 58, 0.12)",
                              color: isValid ? "var(--apple-green)" : "var(--apple-red)",
                            }}
                          >
                            {isValid ? `${Math.round(daysRemaining / 30)} meses restantes` : "Garantía expirada"}
                          </span>
                          {w.store_name && (
                            <span style={{ fontSize: "0.72rem", color: "var(--apple-text-secondary)" }}>
                              {w.store_name}
                            </span>
                          )}
                        </div>
                        <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "var(--apple-text)", letterSpacing: "-0.01em" }}>
                          {w.item_name}
                        </div>
                        <div style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", marginTop: "0.2rem" }}>
                          Comprado: {w.purchase_date} {w.price ? `· ${w.price.toFixed(2)} €` : ""}
                        </div>
                        {w.notes && (
                          <div style={{ fontSize: "0.74rem", color: "var(--apple-text-tertiary)", marginTop: "0.25rem" }}>
                            {w.notes}
                          </div>
                        )}
                      </div>

                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "0.25rem" }}>
                        {w.document_url ? (
                          <button
                            type="button"
                            onClick={() => setViewingDoc({ title: `Ticket/Garantía: ${w.item_name}`, url: w.document_url! })}
                            className="btn-secondary"
                            style={{ fontSize: "0.72rem", padding: "0.25rem 0.6rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
                          >
                            <span>🧾</span>
                            <span>Ver Ticket</span>
                          </button>
                        ) : <div />}

                        <button
                          onClick={() => startTransition(() => deleteWarrantyAction(w.id))}
                          className="btn-ghost"
                          style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)", padding: "0.2rem 0.4rem" }}
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── VISTA 5: ESCANEAR & ARCHIVO DE TICKETS / GASTOS MANUALES ── */}
      {activeTab === "scan" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "0.5rem" }}>
              <div>
                <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0, letterSpacing: "-0.01em" }}>
                  Tickets Digitalizados & Gastos Manuales
                </h3>
                <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.1rem" }}>
                  Historial de tickets escaneados con cámara y compras de supermercado registradas sin ticket
                </p>
              </div>

              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => setIsManualExpenseOpen(true)}
                  className="btn-secondary"
                  style={{ fontSize: "0.8rem", padding: "0.4rem 0.85rem", gap: "0.35rem" }}
                >
                  <IconPlus size={14} />
                  <span>+ Gasto Manual / Súper</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsTicketModalOpen(true)}
                  className="btn-primary"
                  style={{ fontSize: "0.8rem", padding: "0.4rem 0.85rem", gap: "0.35rem" }}
                >
                  <IconCamera size={14} />
                  <span>📷 Escanear con Cámara</span>
                </button>
              </div>
            </div>

            {/* Filtros rápidos: Todos, Con Ticket, Gastos Manuales, Supermercados */}
            {(() => {
              const supermarketKeywords = ["mercadona", "carrefour", "lidl", "aldi", "día", "dia", "alcampo", "hipercor", "e.leclerc", "eroski", "ahorramas"];
              const isSupermarket = (name?: string | null) =>
                supermarketKeywords.some((sm) => (name || "").toLowerCase().includes(sm));

              const isManualReceipt = (r: Receipt) => Boolean(r.raw_text?.startsWith("Gasto manual"));
              const isScannedReceipt = (r: Receipt) => !isManualReceipt(r);

              const baseReceipts = filterTicketsBySelectedMonth
                ? receipts.filter((r) => (r.date || "").startsWith(selectedMonthFilter))
                : receipts;

              const withTicketCount = baseReceipts.filter(isScannedReceipt).length;
              const manualCount = baseReceipts.filter(isManualReceipt).length;
              const supermarketCount = baseReceipts.filter((r) => isSupermarket(r.store_name || r.company_name)).length;

              const filteredReceipts = baseReceipts.filter((r) => {
                if (ticketFilter === "with_ticket") return isScannedReceipt(r);
                if (ticketFilter === "manual") return isManualReceipt(r);
                if (ticketFilter === "supermarket") return isSupermarket(r.store_name || r.company_name);
                return true;
              });

              const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                <div>
                  <div
                    style={{
                      display: "flex",
                      gap: "0.4rem",
                      marginBottom: "1rem",
                      overflowX: "auto",
                      scrollbarWidth: "none",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setTicketFilter("all")}
                      style={{
                        padding: "0.3rem 0.75rem",
                        borderRadius: "var(--radius-full)",
                        fontSize: "0.76rem",
                        fontWeight: ticketFilter === "all" ? 700 : 500,
                        background: ticketFilter === "all" ? "var(--apple-blue)" : "rgba(255, 255, 255, 0.05)",
                        color: ticketFilter === "all" ? "#fff" : "var(--apple-text-secondary)",
                        border: "1px solid var(--apple-border)",
                        cursor: "pointer",
                      }}
                    >
                      Todos ({baseReceipts.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterTicketsBySelectedMonth((v) => !v)}
                      style={{
                        padding: "0.3rem 0.75rem",
                        borderRadius: "var(--radius-full)",
                        fontSize: "0.76rem",
                        fontWeight: filterTicketsBySelectedMonth ? 700 : 500,
                        background: filterTicketsBySelectedMonth ? "rgba(48, 209, 88, 0.2)" : "rgba(255, 255, 255, 0.05)",
                        color: filterTicketsBySelectedMonth ? "#30d158" : "var(--apple-text-secondary)",
                        border: filterTicketsBySelectedMonth ? "1px solid rgba(48, 209, 88, 0.4)" : "1px solid var(--apple-border)",
                        cursor: "pointer",
                      }}
                    >
                      📅 Solo {formatMonthShortEs(selectedMonthFilter)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTicketFilter("with_ticket")}
                      style={{
                        padding: "0.3rem 0.75rem",
                        borderRadius: "var(--radius-full)",
                        fontSize: "0.76rem",
                        fontWeight: ticketFilter === "with_ticket" ? 700 : 500,
                        background: ticketFilter === "with_ticket" ? "var(--apple-blue)" : "rgba(255, 255, 255, 0.05)",
                        color: ticketFilter === "with_ticket" ? "#fff" : "var(--apple-text-secondary)",
                        border: "1px solid var(--apple-border)",
                        cursor: "pointer",
                      }}
                    >
                      📸 Con Ticket ({withTicketCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTicketFilter("manual")}
                      style={{
                        padding: "0.3rem 0.75rem",
                        borderRadius: "var(--radius-full)",
                        fontSize: "0.76rem",
                        fontWeight: ticketFilter === "manual" ? 700 : 500,
                        background: ticketFilter === "manual" ? "var(--apple-blue)" : "rgba(255, 255, 255, 0.05)",
                        color: ticketFilter === "manual" ? "#fff" : "var(--apple-text-secondary)",
                        border: "1px solid var(--apple-border)",
                        cursor: "pointer",
                      }}
                    >
                      ✍️ Gastos Manuales ({manualCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTicketFilter("supermarket")}
                      style={{
                        padding: "0.3rem 0.75rem",
                        borderRadius: "var(--radius-full)",
                        fontSize: "0.76rem",
                        fontWeight: ticketFilter === "supermarket" ? 700 : 500,
                        background: ticketFilter === "supermarket" ? "var(--apple-blue)" : "rgba(255, 255, 255, 0.05)",
                        color: ticketFilter === "supermarket" ? "#fff" : "var(--apple-text-secondary)",
                        border: "1px solid var(--apple-border)",
                        cursor: "pointer",
                      }}
                    >
                      🛒 Supermercados ({supermarketCount})
                    </button>
                  </div>

                  {/* Banner de Reconciliación */}
                  {reconciliation && (
                    <div
                      style={{
                        padding: "1rem",
                        background: "rgba(52, 199, 89, 0.12)",
                        border: "1px solid rgba(52, 199, 89, 0.35)",
                        borderRadius: "var(--radius-lg)",
                        marginBottom: "1rem",
                      }}
                    >
                      <div style={{ fontSize: "0.9rem", fontWeight: 700, color: "var(--apple-green)", marginBottom: "0.3rem" }}>
                        Conciliación de Compra Completada
                      </div>
                      <div style={{ fontSize: "0.82rem", color: "var(--apple-text)", lineHeight: 1.4 }}>
                        {reconciliation.summaryMessage}
                      </div>
                    </div>
                  )}

                  {scanFeedback && !reconciliation && (
                    <div style={{ padding: "0.75rem 1rem", borderRadius: "var(--radius-md)", background: "rgba(0, 113, 227, 0.1)", color: "var(--apple-text)", fontSize: "0.82rem", marginBottom: "1rem" }}>
                      {scanFeedback}
                    </div>
                  )}

                  {/* Listado de Tickets y Gastos Manuales */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                    {filteredReceipts.length === 0 ? (
                      <div style={{ padding: "2rem", textAlign: "center", color: "var(--apple-text-secondary)", background: "rgba(255, 255, 255, 0.02)", borderRadius: "var(--radius-md)" }}>
                        <p style={{ margin: 0, fontSize: "0.88rem", fontWeight: 600, color: "var(--apple-text)" }}>
                          No hay gastos en esta categoría
                        </p>
                        <p style={{ margin: 0, marginTop: "0.2rem", fontSize: "0.78rem" }}>
                          Puedes escanear un ticket con la cámara o añadir un gasto manual seleccionando el supermercado.
                        </p>
                      </div>
                    ) : (
                      filteredReceipts.map((r) => {
                        const isManual = isManualReceipt(r);
                        const displayName = r.store_name || r.company_name || "Comercio";

                        const jointBalance = savingsSnapshot?.jointAccount.balance ?? 3000;
  const savingsBalance = savingsSnapshot?.savingsAccount.balance ?? 500;
  const savingsGoal = savingsSnapshot?.savingsAccount.goal_amount ?? 10000;
  const savingsMovements = savingsSnapshot?.movements ?? [];
  const monthSavedAmount = Number(
    savingsMovements
      .filter((m) => m.month === selectedMonthFilter)
      .reduce((acc, m) => {
        if (m.kind === "transfer_to_savings" || m.kind === "direct_deposit") return acc + m.amount;
        if (m.kind === "withdraw_to_joint") return acc - m.amount;
        return acc;
      }, 0)
      .toFixed(2),
  );

  const openSavingsModal = (mode: SavingsModalMode) => setSavingsModal({ open: true, mode });

  return (
                          <div
                            key={r.id}
                            style={{
                              padding: "0.9rem 1.1rem",
                              borderRadius: "var(--radius-md)",
                              background: "var(--apple-surface-secondary)",
                              border: "1px solid var(--apple-border)",
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              flexWrap: "wrap",
                              gap: "0.75rem",
                            }}
                          >
                            <div>
                              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                                <span style={{ width: "9px", height: "9px", borderRadius: "50%", background: r.store_color || "var(--apple-blue)" }} />
                                <span style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--apple-text)" }}>
                                  {displayName}
                                </span>
                                {isManual ? (
                                  <span
                                    style={{
                                      fontSize: "0.68rem",
                                      fontWeight: 600,
                                      padding: "0.1rem 0.45rem",
                                      borderRadius: "var(--radius-full)",
                                      background: "rgba(255, 159, 10, 0.12)",
                                      color: "var(--apple-orange)",
                                    }}
                                  >
                                    ✍️ Gasto Manual (sin ticket)
                                  </span>
                                ) : (
                                  <span
                                    style={{
                                      fontSize: "0.68rem",
                                      fontWeight: 600,
                                      padding: "0.1rem 0.45rem",
                                      borderRadius: "var(--radius-full)",
                                      background: "rgba(52, 199, 89, 0.12)",
                                      color: "var(--apple-green)",
                                    }}
                                  >
                                    📸 Ticket digitalizado
                                  </span>
                                )}
                              </div>

                              <div style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", marginTop: "0.2rem" }}>
                                Fecha: {r.date} · {r.items_count || 1} artículos registrados {r.items_summary ? `(${r.items_summary})` : ""}
                              </div>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
                              {r.photo_url && (
                                <button
                                  type="button"
                                  onClick={() => setViewingDoc({ title: `Ticket: ${displayName} (${r.date})`, url: r.photo_url! })}
                                  className="btn-secondary"
                                  style={{ fontSize: "0.74rem", padding: "0.25rem 0.6rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
                                >
                                  <span>📷</span>
                                  <span>Ver Ticket</span>
                                </button>
                              )}
                              <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--apple-text)" }}>
                                {r.total_amount.toFixed(2)} €
                              </div>
                              <button
                                type="button"
                                onClick={() => startTransition(() => deleteReceiptAction(r.id))}
                                className="btn-ghost"
                                style={{ width: "26px", height: "26px", borderRadius: "50%", padding: 0, justifyContent: "center", color: "var(--apple-text-tertiary)" }}
                                title="Eliminar este gasto"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── Modal Unificado de Gestión de Ticket (Cámara & Acciones) ── */}
      <TicketManagerModal
        isOpen={isTicketModalOpen}
        onClose={() => setIsTicketModalOpen(false)}
      />

      {/* ── Modal de Gasto Manual y Recurrente ── */}
      <ManualExpenseModal
        isOpen={isManualExpenseOpen}
        onClose={() => setIsManualExpenseOpen(false)}
        defaultType={manualExpenseType}
      />

      {/* ── Modal de Factura Mensual de Suministros ── */}
      <ManualUtilityBillModal
        isOpen={isUtilityModalOpen}
        onClose={() => setIsUtilityModalOpen(false)}
      />

      {/* ── Modal de Ingreso Mensual y Nóminas Familiares ── */}
      <IncomeModal
        isOpen={isIncomeModalOpen}
        onClose={() => {
          setIsIncomeModalOpen(false);
          setEditingIncome(null);
        }}
        members={members}
        defaultMonth={selectedMonthFilter}
        editingIncome={editingIncome}
      />

      {/* ── Modal de Ahorro y Cuentas ── */}
      <SavingsModal
        isOpen={savingsModal.open}
        mode={savingsModal.mode}
        onClose={() => setSavingsModal((s) => ({ ...s, open: false }))}
        members={members}
        defaultMonth={selectedMonthFilter}
        jointBalance={jointBalance}
        savingsBalance={savingsBalance}
        savingsGoal={savingsGoal}
      />

      {/* ── Visor de Documentos (Pólizas, Tickets y Garantías) ── */}
      <DocumentViewerModal
        isOpen={Boolean(viewingDoc)}
        onClose={() => setViewingDoc(null)}
        title={viewingDoc?.title || "Documento"}
        url={viewingDoc?.url || null}
      />
    </div>
  );
}
