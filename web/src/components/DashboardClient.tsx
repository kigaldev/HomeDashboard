"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Header } from "./Header";
import { BriefingCard } from "./BriefingCard";
import { DinnerCard } from "./DinnerCard";
import { ShoppingModule } from "./ShoppingModule";
import { TasksModule } from "./TasksModule";
import { KidsModule } from "./KidsModule";
import { NewsWidget } from "./NewsWidget";
import { WeatherDetailWidget } from "./WeatherDetailWidget";
import { FamilyPhotoFrame } from "./FamilyPhotoFrame";
import { MiniUpcomingAgenda } from "./MiniUpcomingAgenda";

function SlideLoadingPlaceholder({ label }: { label: string }) {
  return (
    <div
      className="liquid-glass"
      style={{
        padding: "2rem",
        textAlign: "center",
        color: "var(--apple-text-secondary)",
        fontSize: "0.9rem",
      }}
    >
      Cargando {label}…
    </div>
  );
}

const EconomyModule = dynamic(
  () => import("./EconomyModule").then((m) => m.EconomyModule),
  { loading: () => <SlideLoadingPlaceholder label="Economía" /> },
);
const SolarOptimizationModule = dynamic(
  () => import("./SolarOptimizationModule").then((m) => m.SolarOptimizationModule),
  { loading: () => <SlideLoadingPlaceholder label="Optimización Solar" /> },
);
const DomoticsModule = dynamic(
  () => import("./DomoticsModule").then((m) => m.DomoticsModule),
  { loading: () => <SlideLoadingPlaceholder label="Domótica" /> },
);
const MultimediaModule = dynamic(
  () => import("./MultimediaModule").then((m) => m.MultimediaModule),
  { loading: () => <SlideLoadingPlaceholder label="Multimedia" /> },
);
const CalendarModule = dynamic(
  () => import("./CalendarModule").then((m) => m.CalendarModule),
  { loading: () => <SlideLoadingPlaceholder label="Agenda" /> },
);
const AmbientScreensaver = dynamic(
  () => import("./AmbientScreensaver").then((m) => m.AmbientScreensaver),
  { ssr: false },
);
const AiAssistantModal = dynamic(
  () => import("./AiAssistantModal").then((m) => m.AiAssistantModal),
  { ssr: false },
);
const SettingsModal = dynamic(
  () => import("./SettingsModal").then((m) => m.SettingsModal),
  { ssr: false },
);
const ProfileLoginModal = dynamic(
  () => import("./ProfileLoginModal").then((m) => m.ProfileLoginModal),
  { ssr: false },
);
import type { NewsItem } from "@/lib/news";
import type { CommuteTraffic } from "@/lib/traffic";
import type { SolarForecast } from "@/lib/solarForecast";
import type { SemsResult } from "@/lib/sems";
import type { OctopusResult } from "@/lib/octopus";
import type { HomeAssistantSnapshot } from "@/lib/homeAssistant";
import type { SolarAutomationConfig, SavingsSnapshot, DomoticProposal } from "@/lib/repo";
import type { DomoticsAutomationConfig } from "@/lib/domoticsGuardrails";
import type { LocalQwenStatus } from "@/lib/domoticsAgent";
import {
  IconHome,
  IconCart,
  IconEconomy,
  IconFamily,
  IconChevronDown,
  IconChevronRight,
} from "./Icons";
import type {
  Member,
  ShoppingItem,
  Store,
  Staple,
  Task,
  DinnerPlan,
  SchoolRun,
  HealthItem,
  CalEvent,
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
} from "@/lib/repo";
import type { Weather, DayWeather } from "@/lib/weather";

const CARDS = [
  { id: "resumen", label: "Hoy", icon: (s = 16) => <IconHome size={s} /> },
  { id: "cenas", label: "Cenas", icon: (s = 16) => <span style={{ fontSize: `${s}px`, lineHeight: 1 }}>🍽️</span> },
  { id: "compra", label: "Compra", icon: (s = 16) => <IconCart size={s} /> },
  { id: "economia", label: "Economía", icon: (s = 16) => <IconEconomy size={s} /> },
  { id: "optimizacion", label: "Optimización", icon: (s = 16) => <span style={{ fontSize: `${s}px`, lineHeight: 1 }}>☀️</span> },
  { id: "domotica", label: "Domótica", icon: (s = 16) => <span style={{ fontSize: `${s}px`, lineHeight: 1 }}>🏠</span> },
  { id: "familia", label: "Familia", icon: (s = 16) => <IconFamily size={s} /> },
  { id: "multimedia", label: "Multimedia", icon: (s = 16) => <span style={{ fontSize: `${s}px`, lineHeight: 1 }}>🎵</span> },
] as const;

export function DashboardClient({
  members = [],
  currentMemberId = null,
  weather = null,
  today,
  formattedDate,
  greeting,
  latestBriefing = null,
  todayWeather = null,
  dinners = [],
  schoolLunch = null,
  schoolDinnerRec = null,
  shoppingItems = [],
  stores = [],
  staples = [],
  tasks = [],
  schoolRun = null,
  healthUpcoming = [],
  events = [],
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
  insurances = [],
  warranties = [],
  utilityBills = [],
  recurringExpenses = [],
  monthlyIncomes = [],
  incomeEvolution = [],
  news = { espana: [], cyl: [] },
  traffic = null,
  solarForecast = null,
  semsTelemetry = null,
  octopusSnapshot = null,
  haSnapshot = null,
  solarAutomationConfig = null,
  domoticsConfig = null,
  domoticProposals = [],
  qwenStatus = null,
  savingsSnapshot = null,
  dbStatus,
}: {
  members: Member[];
  currentMemberId?: number | null;
  weather: Weather | null;
  today: string;
  formattedDate: string;
  greeting: string;
  latestBriefing: string | null;
  todayWeather: DayWeather | null;
  dinners: DinnerPlan[];
  schoolLunch: string | null;
  schoolDinnerRec?: string | null;
  shoppingItems: ShoppingItem[];
  stores: Store[];
  staples: Staple[];
  tasks: Task[];
  schoolRun: SchoolRun | null;
  healthUpcoming: HealthItem[];
  events: CalEvent[];
  receipts: Receipt[];
  perishables: PerishableAlert[];
  monthlyExpenses: MonthlyExpenses;
  monthlyExpensesByMonth?: Record<string, MonthlyExpenses>;
  currentMonthStr?: string;
  priceComparisons: PriceComparison[];
  habits: HabitInsight[];
  energyContracts: EnergyContract[];
  insurances: FamilyInsurance[];
  warranties: Warranty[];
  utilityBills?: UtilityBill[];
  recurringExpenses?: RecurringExpense[];
  monthlyIncomes?: MonthlyIncome[];
  incomeEvolution?: MonthlyEvolutionItem[];
  news?: { espana: NewsItem[]; cyl: NewsItem[] };
  traffic?: CommuteTraffic | null;
  solarForecast?: SolarForecast | null;
  semsTelemetry?: SemsResult | null;
  octopusSnapshot?: OctopusResult | null;
  haSnapshot?: HomeAssistantSnapshot | null;
  solarAutomationConfig?: SolarAutomationConfig | null;
  domoticsConfig?: DomoticsAutomationConfig | null;
  domoticProposals?: DomoticProposal[];
  qwenStatus?: LocalQwenStatus | null;
  savingsSnapshot?: SavingsSnapshot | null;
  dbStatus?: { mode: string; hasDatabaseUrl: boolean; lastError: string | null };
}) {
  const router = useRouter();
  const activeMember = members.find((m) => m.id === currentMemberId);

  // Auto-refresco en visibilidad o vuelta a la app PWA en la tablet
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        router.refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onVisibilityChange);
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        router.refresh();
      }
    }, 5 * 60 * 1000);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onVisibilityChange);
      clearInterval(interval);
    };
  }, [router]);
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  const [visitedSlides, setVisitedSlides] = useState<Set<number>>(() => new Set([0, 1]));
  const shouldRenderSlide = (idx: number) =>
    idx <= 1 || Math.abs(idx - activeCardIndex) <= 1 || visitedSlides.has(idx);
  const markSlideVisited = (idx: number) => {
    setVisitedSlides((prev) => {
      if (prev.has(idx)) return prev;
      const next = new Set(prev);
      next.add(idx);
      return next;
    });
  };
  const deckRef = useRef<HTMLDivElement>(null);
  const tabBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const isProgrammaticScroll = useRef(false);
  const scrollTimeout = useRef<NodeJS.Timeout | null>(null);

  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [assistantInitialPrompt, setAssistantInitialPrompt] = useState("");
  const [assistantInitialFile, setAssistantInitialFile] = useState<File | null>(null);
  const [assistantStartWithVoice, setAssistantStartWithVoice] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const quickCameraInputRef = useRef<HTMLInputElement>(null);
  const quickGalleryInputRef = useRef<HTMLInputElement>(null);

  const handleOpenAssistant = (prompt?: string, file?: File | null, startWithVoice?: boolean) => {
    setAssistantInitialPrompt(prompt || "");
    setAssistantInitialFile(file || null);
    setAssistantStartWithVoice(Boolean(startWithVoice));
    setIsAssistantOpen(true);
  };

  const handleQuickScanFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleOpenAssistant("", file);
    }
    e.target.value = "";
  };

  // Estados colapsables para los módulos de la pestaña Familia
  const [familyKidsOpen, setFamilyKidsOpen] = useState(true);
  const [familyTasksOpen, setFamilyTasksOpen] = useState(true);
  const [familyAgendaOpen, setFamilyAgendaOpen] = useState(
    () => activeMember?.preferred_tab === "agenda",
  );
  const agendaSectionRef = useRef<HTMLDivElement>(null);

  const pendingTasksCount = (tasks || []).filter((t) => !t.done).length;
  const pendingDomoticsCount = (domoticProposals || []).filter((p) => p.status === "pending").length;
  const menuItems = CARDS.map((c) =>
    c.id === "domotica" && pendingDomoticsCount > 0
      ? { ...c, label: `Domótica (${pendingDomoticsCount})` }
      : c,
  );

  // Abrir la sección de Agenda dentro de Familia
  const openFamilyAgenda = () => {
    setFamilyAgendaOpen(true);
    const targetIdx = CARDS.findIndex((c) => c.id === "familia");
    goToCard(targetIdx >= 0 ? targetIdx : 6);
    setTimeout(() => {
      agendaSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 450);
  };

  // Desplazamiento suave hacia la tarjeta seleccionada
  const goToCard = (index: number) => {
    if (index < 0 || index >= CARDS.length) return;
    setActiveCardIndex(index);
    markSlideVisited(index);
    isProgrammaticScroll.current = true;
    if (scrollTimeout.current) clearTimeout(scrollTimeout.current);

    if (deckRef.current) {
      const cardWidth = deckRef.current.clientWidth;
      deckRef.current.scrollTo({
        left: index * cardWidth,
        behavior: "smooth",
      });
    }

    scrollTimeout.current = setTimeout(() => {
      isProgrammaticScroll.current = false;
    }, 450);
  };

  // Detector de gesto Swipe táctil horizontal
  const handleDeckScroll = () => {
    if (isProgrammaticScroll.current || !deckRef.current) return;
    const { scrollLeft, clientWidth } = deckRef.current;
    if (clientWidth <= 0) return;
    const newIndex = Math.round(scrollLeft / clientWidth);
    if (newIndex >= 0 && newIndex < CARDS.length && newIndex !== activeCardIndex) {
      setActiveCardIndex(newIndex);
      markSlideVisited(newIndex);
    }
  };

  // Auto-centrado de la pestaña activa en la barra superior
  useEffect(() => {
    const btn = tabBtnRefs.current[activeCardIndex];
    if (btn) {
      btn.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  }, [activeCardIndex]);

  // Selección inicial por ?tab=... en URL (notificaciones push) o pestaña favorita de perfil
  useEffect(() => {
    if (typeof window !== "undefined") {
      const tabParam = new URLSearchParams(window.location.search).get("tab");
      if (tabParam) {
        const byUrl = CARDS.findIndex((c) => c.id === tabParam);
        if (byUrl >= 0) {
          setTimeout(() => goToCard(byUrl), 0);
          return;
        }
      }
    }
    const pref = activeMember?.preferred_tab;
    if (pref) {
      const target = CARDS.findIndex(
        (c) =>
          c.id === pref ||
          (pref === "cenas" && c.id === "cenas") ||
          (pref === "tips" && c.id === "optimizacion") ||
          (pref === "energia" && c.id === "optimizacion") ||
          (pref === "domotica" && c.id === "domotica") ||
          (pref === "tickets" && c.id === "economia") ||
          (pref === "peques" && c.id === "familia") ||
          (pref === "tareas" && c.id === "familia") ||
          (pref === "agenda" && c.id === "familia")
      );
      if (target > 0) {
        setTimeout(() => goToCard(target), 0);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Modo FONDO DE PANTALLA: Inactividad tras 30 segundos ──
  const [isScreensaverActive, setIsScreensaverActive] = useState(false);
  const idleTimerRef = useRef<NodeJS.Timeout | null>(null);

  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => {
      setIsScreensaverActive(true);
    }, 30000); // 30 segundos de inactividad
  }, []);

  useEffect(() => {
    const activityEvents = [
      "mousedown",
      "mousemove",
      "touchstart",
      "touchmove",
      "keydown",
      "wheel",
      "scroll",
      "click",
    ];

    const handleUserActivity = () => {
      if (isScreensaverActive) {
        setIsScreensaverActive(false);
      }
      resetIdleTimer();
    };

    resetIdleTimer();
    activityEvents.forEach((ev) => window.addEventListener(ev, handleUserActivity, { passive: true }));

    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      activityEvents.forEach((ev) => window.removeEventListener(ev, handleUserActivity));
    };
  }, [isScreensaverActive, resetIdleTimer]);

  return (
    <div className="container">
      {/* Header compacto con estatus, selector de perfil y Menú Desplegable Hamburguesa */}
      <Header
        members={members}
        currentMemberId={currentMemberId}
        weather={weather}
        greeting={greeting}
        formattedDate={formattedDate}
        onOpenAssistant={() => handleOpenAssistant()}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenProfile={() => setIsProfileOpen(true)}
        menuItems={menuItems}
        activeTabIndex={activeCardIndex}
        onSelectTab={goToCard}
        onTriggerScreensaver={() => setIsScreensaverActive(true)}
        pendingTasksCount={pendingTasksCount}
      />

      {/* Indicador sutil de puntos de paginación entre tarjetas */}
      <div
        className="deck-dots-bar"
        style={{
          margin: "0.2rem auto 0.6rem auto",
          display: "flex",
          justifyContent: "center",
          gap: "6px",
        }}
        aria-hidden="true"
      >
        {CARDS.map((card, idx) => (
          <span
            key={card.id}
            onClick={() => goToCard(idx)}
            className={`deck-dot ${activeCardIndex === idx ? "active" : ""}`}
            title={`Ir a ${card.label}`}
          />
        ))}
      </div>

      {/* ── Viewport Horizontal de Tarjetas Maestras (Desplazamiento por Swipe o Tap) ── */}
      <div
        ref={deckRef}
        onScroll={handleDeckScroll}
        className="deck-viewport"
      >
        {/* 🃏 Tarjeta 1: Hoy (Centro de Mando) */}
        <div className="deck-slide">
          <div className="deck-card wall-kiosk-card">
            <div className="wall-dashboard-grid">
              {/* Columna Izquierda: Fotografía Familiar Principal (+50% tamaño) + Briefing Diario */}
              <div className="wall-grid-col wall-grid-col-left">
                <FamilyPhotoFrame onTriggerScreensaver={() => setIsScreensaverActive(true)} />

                <BriefingCard
                  initialContent={latestBriefing}
                  todayWeather={todayWeather}
                />
              </div>

              {/* Columna Derecha: Clima & Tráfico + Agenda Hoy + Noticias */}
              <div className="wall-grid-col wall-grid-col-right">
                <WeatherDetailWidget
                  weather={weather}
                  todayWeather={todayWeather}
                  traffic={traffic}
                />

                <MiniUpcomingAgenda
                  events={events}
                  members={members}
                  today={today}
                  onOpenFullAgenda={openFamilyAgenda}
                />

                <NewsWidget
                  espanaNews={news?.espana || []}
                  cylNews={news?.cyl || []}
                />
              </div>
            </div>
          </div>
        </div>

        {/* 🃏 Tarjeta 2: Cenas & Menú Escolar Montessori */}
        <div className="deck-slide">
          <div className="deck-card">
            <DinnerCard
              date={today}
              initialPlans={dinners}
              schoolLunch={schoolLunch}
              schoolDinnerRec={schoolDinnerRec}
            />
          </div>
        </div>

        {/* 🃏 Tarjeta 3: Compra */}
        <div className="deck-slide">
          <div className="deck-card">
            {shouldRenderSlide(2) ? (
              <ShoppingModule
                items={shoppingItems}
                stores={stores}
                staples={staples}
                members={members}
                currentMemberId={currentMemberId}
              />
            ) : (
              <SlideLoadingPlaceholder label="Compra" />
            )}
          </div>
        </div>

        {/* 🃏 Tarjeta 4: Economía & Patrimonio Familiar (Unificada) */}
        <div className="deck-slide">
          <div className="deck-card">
            {shouldRenderSlide(3) ? (
              <EconomyModule
                receipts={receipts}
                perishables={perishables}
                monthlyExpenses={monthlyExpenses}
                monthlyExpensesByMonth={monthlyExpensesByMonth}
                currentMonthStr={currentMonthStr}
                priceComparisons={priceComparisons}
                habits={habits}
                energyContracts={energyContracts}
                todayWeather={todayWeather}
                insurances={insurances}
                warranties={warranties}
                utilityBills={utilityBills}
                recurringExpenses={recurringExpenses}
                monthlyIncomes={monthlyIncomes}
                incomeEvolution={incomeEvolution}
                members={members}
                solarForecast={solarForecast}
                semsTelemetry={semsTelemetry}
                octopusSnapshot={octopusSnapshot}
                haSnapshot={haSnapshot}
                solarAutomationConfig={solarAutomationConfig}
                savingsSnapshot={savingsSnapshot}
                dbStatus={dbStatus}
              />
            ) : (
              <SlideLoadingPlaceholder label="Economía" />
            )}
          </div>
        </div>

        {/* 🃏 Tarjeta 5: Optimización Energética, Solar (SEMS+) & Control Domótico */}
        <div className="deck-slide">
          <div className="deck-card">
            {shouldRenderSlide(4) ? (
              <SolarOptimizationModule
                energyContracts={energyContracts}
                insurances={insurances}
                warranties={warranties}
                priceComparisons={priceComparisons}
                todayWeather={todayWeather}
                solarForecast={solarForecast}
                semsTelemetry={semsTelemetry}
                octopusSnapshot={octopusSnapshot}
                haSnapshot={haSnapshot}
                solarAutomationConfig={solarAutomationConfig}
              />
            ) : (
              <SlideLoadingPlaceholder label="Optimización Solar" />
            )}
          </div>
        </div>

        {/* 🃏 Tarjeta 6: Domótica (Ferroli Connect, Alarma Verisure/Arlo & Agente Local Muse Glimmer 1.5) */}
        <div className="deck-slide">
          <div className="deck-card">
            {shouldRenderSlide(5) ? (
              <DomoticsModule
                haSnapshot={haSnapshot}
                domoticsConfig={domoticsConfig}
                proposals={domoticProposals}
                qwenStatus={qwenStatus}
              />
            ) : (
              <SlideLoadingPlaceholder label="Domótica" />
            )}
          </div>
        </div>

        {/* 🃏 Tarjeta 7: Familia & Hogar (Peques, Tareas & Agenda Integradas) */}
        <div className="deck-slide">
          <div className="deck-card">
            {/* Sección 1: Peques (Cole & Salud) */}
            <div style={{ marginBottom: "1rem" }}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => setFamilyKidsOpen(!familyKidsOpen)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setFamilyKidsOpen(!familyKidsOpen);
                  }
                }}
                aria-expanded={familyKidsOpen}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "0.85rem 1.15rem",
                  borderRadius: "var(--radius-lg)",
                  background: "var(--apple-surface-secondary)",
                  border: "1px solid var(--apple-border)",
                  cursor: "pointer",
                  userSelect: "none",
                  boxShadow: "var(--shadow-sm)",
                  marginBottom: familyKidsOpen ? "0.75rem" : "0",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                  <div
                    className="squircle-icon"
                    style={{
                      background: "var(--apple-orange-subtle)",
                      color: "var(--apple-orange)",
                      width: "36px",
                      height: "36px",
                      borderRadius: "10px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "1.1rem",
                    }}
                  >
                    🧒
                  </div>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0, color: "var(--apple-text)" }}>
                        Peques (Cole & Salud)
                      </h2>
                      <span className="badge badge-amber" style={{ fontSize: "0.72rem" }}>
                        Montessori Salamanca
                      </span>
                    </div>
                    <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: "0.1rem 0 0 0" }}>
                      Turnos de recogida, menú del cole y citas médicas
                    </p>
                  </div>
                </div>
                <div
                  style={{
                    width: "32px",
                    height: "32px",
                    borderRadius: "var(--radius-full)",
                    background: "var(--apple-surface)",
                    border: "1px solid var(--apple-border)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "var(--apple-text-secondary)",
                    flexShrink: 0,
                  }}
                >
                  {familyKidsOpen ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
                </div>
              </div>

              {familyKidsOpen && (
                <KidsModule
                  members={members}
                  today={today}
                  schoolRun={schoolRun}
                  schoolLunch={schoolLunch}
                  schoolDinnerRec={schoolDinnerRec}
                  healthUpcoming={healthUpcoming}
                  currentMemberId={currentMemberId}
                />
              )}
            </div>

            {/* Sección 2: Tareas del Hogar */}
            <div style={{ marginBottom: "1rem" }}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => setFamilyTasksOpen(!familyTasksOpen)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setFamilyTasksOpen(!familyTasksOpen);
                  }
                }}
                aria-expanded={familyTasksOpen}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "0.85rem 1.15rem",
                  borderRadius: "var(--radius-lg)",
                  background: "var(--apple-surface-secondary)",
                  border: "1px solid var(--apple-border)",
                  cursor: "pointer",
                  userSelect: "none",
                  boxShadow: "var(--shadow-sm)",
                  marginBottom: familyTasksOpen ? "0.75rem" : "0",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                  <div
                    className="squircle-icon"
                    style={{
                      background: "var(--apple-blue-subtle)",
                      color: "var(--apple-blue)",
                      width: "36px",
                      height: "36px",
                      borderRadius: "10px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "1.1rem",
                    }}
                  >
                    ✅
                  </div>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0, color: "var(--apple-text)" }}>
                        Tareas del Hogar
                      </h2>
                      <span
                        style={{
                          fontSize: "0.72rem",
                          padding: "0.12rem 0.5rem",
                          borderRadius: "var(--radius-full)",
                          background: pendingTasksCount > 0 ? "rgba(59, 130, 246, 0.12)" : "rgba(52, 199, 89, 0.12)",
                          color: pendingTasksCount > 0 ? "var(--apple-blue)" : "var(--apple-green)",
                          fontWeight: 600,
                        }}
                      >
                        {pendingTasksCount > 0 ? `${pendingTasksCount} pendientes` : "¡Todo al día!"}
                      </span>
                    </div>
                    <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: "0.1rem 0 0 0" }}>
                      Responsabilidades y organización del hogar
                    </p>
                  </div>
                </div>
                <div
                  style={{
                    width: "32px",
                    height: "32px",
                    borderRadius: "var(--radius-full)",
                    background: "var(--apple-surface)",
                    border: "1px solid var(--apple-border)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "var(--apple-text-secondary)",
                    flexShrink: 0,
                  }}
                >
                  {familyTasksOpen ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
                </div>
              </div>

              {familyTasksOpen && (
                <TasksModule
                  tasks={tasks}
                  members={members}
                  currentMemberId={currentMemberId}
                />
              )}
            </div>

            {/* Sección 3: Agenda & Cronograma */}
            <div ref={agendaSectionRef} style={{ marginBottom: "1rem" }}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => setFamilyAgendaOpen(!familyAgendaOpen)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setFamilyAgendaOpen(!familyAgendaOpen);
                  }
                }}
                aria-expanded={familyAgendaOpen}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "0.85rem 1.15rem",
                  borderRadius: "var(--radius-lg)",
                  background: "var(--apple-surface-secondary)",
                  border: "1px solid var(--apple-border)",
                  cursor: "pointer",
                  userSelect: "none",
                  boxShadow: "var(--shadow-sm)",
                  marginBottom: familyAgendaOpen ? "0.75rem" : "0",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                  <div
                    className="squircle-icon"
                    style={{
                      background: "rgba(0, 113, 227, 0.12)",
                      color: "var(--apple-blue)",
                      width: "36px",
                      height: "36px",
                      borderRadius: "10px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "1.1rem",
                    }}
                  >
                    📅
                  </div>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0, color: "var(--apple-text)" }}>
                        Agenda & Cronograma
                      </h2>
                      <span
                        style={{
                          fontSize: "0.72rem",
                          padding: "0.12rem 0.5rem",
                          borderRadius: "var(--radius-full)",
                          background: "var(--apple-surface)",
                          color: "var(--apple-text-secondary)",
                          fontWeight: 600,
                          border: "1px solid var(--apple-border)",
                        }}
                      >
                        {events.length} compromisos
                      </span>
                    </div>
                    <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: "0.1rem 0 0 0" }}>
                      Sincronización con Google Calendar y eventos del hogar
                    </p>
                  </div>
                </div>
                <div
                  style={{
                    width: "32px",
                    height: "32px",
                    borderRadius: "var(--radius-full)",
                    background: "var(--apple-surface)",
                    border: "1px solid var(--apple-border)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "var(--apple-text-secondary)",
                    flexShrink: 0,
                  }}
                >
                  {familyAgendaOpen ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
                </div>
              </div>

              {familyAgendaOpen && (
                <CalendarModule
                  events={events}
                  members={members}
                  today={today}
                />
              )}
            </div>
          </div>
        </div>

        {/* 🃏 Tarjeta 8: Centro Multimedia & Web Kiosk (Spotify Connect, YouTube, Navegador Chrome) */}
        <div className="deck-slide">
          <div className="deck-card">
            {shouldRenderSlide(7) ? (
              <MultimediaModule />
            ) : (
              <SlideLoadingPlaceholder label="Multimedia" />
            )}
          </div>
        </div>
      </div>

      {/* ── Globo / Botón Flotante con Icono de Chatbot (Pepe) y Accesos a Cámara / Galería ── */}
      <input
        ref={quickCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: "none" }}
        onChange={handleQuickScanFile}
      />
      <input
        ref={quickGalleryInputRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={handleQuickScanFile}
      />

      <div
        style={{
          position: "fixed",
          bottom: "1.2rem",
          right: "1.2rem",
          zIndex: 90,
          display: "flex",
          alignItems: "center",
          gap: "0.45rem",
        }}
      >
        <button
          type="button"
          onClick={() => quickCameraInputRef.current?.click()}
          style={{
            width: "42px",
            height: "42px",
            borderRadius: "50%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "1.15rem",
            background: "rgba(30, 35, 48, 0.75)",
            backdropFilter: "blur(20px)",
            WebkitBackdropFilter: "blur(20px)",
            border: "1px solid rgba(255, 255, 255, 0.16)",
            boxShadow: "0 6px 20px rgba(0, 0, 0, 0.35)",
            cursor: "pointer",
            transition: "all 0.2s ease",
          }}
          title="Tomar foto con la cámara para que Pepe registre el ticket de gasto"
          aria-label="Cámara de ticket"
        >
          📷
        </button>

        <button
          type="button"
          onClick={() => quickGalleryInputRef.current?.click()}
          style={{
            width: "42px",
            height: "42px",
            borderRadius: "50%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "1.15rem",
            background: "rgba(30, 35, 48, 0.75)",
            backdropFilter: "blur(20px)",
            WebkitBackdropFilter: "blur(20px)",
            border: "1px solid rgba(255, 255, 255, 0.16)",
            boxShadow: "0 6px 20px rgba(0, 0, 0, 0.35)",
            cursor: "pointer",
            transition: "all 0.2s ease",
          }}
          title="Subir foto de ticket desde galería para que Pepe lo organice"
          aria-label="Galería de fotos"
        >
          🖼️
        </button>

        {/* Acceso Directo por Voz a Pepe (Micrófono) */}
        <button
          type="button"
          onClick={() => handleOpenAssistant("", null, true)}
          style={{
            width: "42px",
            height: "42px",
            borderRadius: "50%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "1.2rem",
            background: "linear-gradient(135deg, rgba(255, 59, 48, 0.85), rgba(255, 149, 0, 0.85))",
            backdropFilter: "blur(20px)",
            WebkitBackdropFilter: "blur(20px)",
            border: "1px solid rgba(255, 255, 255, 0.3)",
            boxShadow: "0 6px 20px rgba(255, 59, 48, 0.4)",
            cursor: "pointer",
            transition: "all 0.2s ease",
            color: "#ffffff",
          }}
          title="Hablar directamente con Pepe por voz (Micrófono)"
          aria-label="Hablar por voz con Pepe"
        >
          🎙️
        </button>

        <button
          type="button"
          onClick={() => handleOpenAssistant()}
          className="fab-apple-ai"
          title="Hablar o escribir a Pepe · Asistente del Hogar"
          aria-label="Pepe Asistente Chatbot"
        >
          <span style={{ fontSize: "1.1rem", display: "inline-flex", alignItems: "center" }}>💬</span>
          <span>Pepe</span>
          <span className="status-dot-live" style={{ width: "6px", height: "6px" }} />
        </button>
      </div>

      {/* Modales (montaje bajo demanda para aligerar carga inicial) */}
      {isAssistantOpen && (
        <AiAssistantModal
          isOpen={isAssistantOpen}
          onClose={() => {
            setIsAssistantOpen(false);
            setAssistantInitialFile(null);
            setAssistantStartWithVoice(false);
          }}
          initialPrompt={assistantInitialPrompt}
          initialFile={assistantInitialFile}
          startWithVoice={assistantStartWithVoice}
        />
      )}

      {isSettingsOpen && (
        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          members={members}
        />
      )}

      {isProfileOpen && (
        <ProfileLoginModal
          isOpen={isProfileOpen}
          onClose={() => setIsProfileOpen(false)}
          members={members}
          currentMemberId={currentMemberId ?? null}
        />
      )}

      {/* ── Modo FONDO DE PANTALLA (Screensaver tras 30s de inactividad o manual) ── */}
      {isScreensaverActive && (
        <AmbientScreensaver
          isActive={isScreensaverActive}
          onDismiss={() => {
            setIsScreensaverActive(false);
            resetIdleTimer();
          }}
          weather={weather}
        />
      )}
    </div>
  );
}
