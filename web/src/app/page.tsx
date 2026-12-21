export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

import { isoDate, longDate, greeting, addDays } from "@/lib/dates";
import {
  getMembers,
  getCurrentMonthStr,
  getLatestBriefing,
  getSchoolMenu,
  getShopping,
  getStores,
  getStaples,
  getTasksWithHistory,
  getSchoolRun,
  getHealthUpcoming,
  getEventsBetween,
  getReceipts,
  getExpiringPerishables,
  getMonthlyExpenses,
  getPriceComparisons,
  getShoppingHabits,
  getEnergyContracts,
  getFamilyInsurances,
  getWarranties,
  getUtilityBills,
  getRecurringExpenses,
  getMonthlyIncomes,
  getFinancialEvolution,
  getSavingsSnapshot,
  getSolarAutomationConfig,
  getDomoticsAutomationConfig,
  listDomoticProposals,
  syncFrequentStaples,
} from "@/lib/repo";
import { getLocalQwenStatus } from "@/lib/domoticsAgent";
import { getWeather } from "@/lib/weather";
import { getSolarForecast } from "@/lib/solarForecast";
import { getSemsTelemetry } from "@/lib/sems";
import { getOctopusSnapshot } from "@/lib/octopus";
import { getHomeAssistantSnapshot } from "@/lib/homeAssistant";
import { ensureDinnerPlans } from "@/lib/dinners";
import { getLatestNews } from "@/lib/news";
import { getSchoolCommuteTraffic } from "@/lib/traffic";
import { syncMontessoriMenu } from "@/lib/schoolMenu";
import { generateBriefing } from "@/lib/briefing";
import { getActiveMemberId } from "@/lib/session";
import { getDbStatus } from "@/lib/db";
import { DashboardClient } from "@/components/DashboardClient";

export default async function HomePage() {
  // Sincronizaciones no bloqueantes en segundo plano
  syncFrequentStaples().catch(() => {});

  const today = isoDate();
  const formattedDate = longDate(today);
  const currentGreeting = greeting();

  const currentMemberId = await getActiveMemberId();

  const [
    members,
    weather,
    latestBriefingRow,
    dinners,
    schoolMenuRow,
    shoppingItems,
    stores,
    staples,
    tasks,
    schoolRun,
    healthUpcoming,
    events,
    receipts,
    perishables,
    monthlyExpenses,
    priceComparisons,
    habits,
    energyContracts,
    insurances,
    warranties,
    utilityBills,
    recurringExpenses,
    monthlyIncomes,
    incomeEvolution,
    news,
    traffic,
    solarForecast,
    semsTelemetry,
    octopusSnapshot,
    haSnapshot,
    solarAutomationConfig,
    domoticsConfig,
    domoticProposals,
    qwenStatus,
    savingsSnapshot,
  ] = await Promise.all([
    getMembers(),
    getWeather(),
    getLatestBriefing(),
    ensureDinnerPlans(today),
    getSchoolMenu(today),
    getShopping(),
    getStores(),
    getStaples(),
    getTasksWithHistory(),
    getSchoolRun(today),
    getHealthUpcoming(30),
    getEventsBetween(today, addDays(today, 60)),
    getReceipts(50),
    getExpiringPerishables(7),
    getMonthlyExpenses(),
    getPriceComparisons(),
    getShoppingHabits(),
    getEnergyContracts(),
    getFamilyInsurances(),
    getWarranties(),
    getUtilityBills(50),
    getRecurringExpenses(),
    getMonthlyIncomes(),
    getFinancialEvolution(6),
    getLatestNews(),
    getSchoolCommuteTraffic(),
    getSolarForecast().catch(() => null),
    getSemsTelemetry().catch(() => null),
    getOctopusSnapshot().catch(() => null),
    getHomeAssistantSnapshot().catch(() => null),
    getSolarAutomationConfig().catch(() => null),
    getDomoticsAutomationConfig().catch(() => null),
    listDomoticProposals(30).catch(() => []),
    getLocalQwenStatus().catch(() => null),
    getSavingsSnapshot().catch(() => null),
  ]);

  const currentMonthStr = getCurrentMonthStr();
  const historicalMonths = incomeEvolution
    .map((item) => item.month)
    .filter((m) => m !== currentMonthStr);
  const historicalEntries = await Promise.all(
    historicalMonths.map(async (m) => [m, await getMonthlyExpenses(m)] as const),
  );
  const monthlyExpensesByMonth: Record<string, typeof monthlyExpenses> = {
    [currentMonthStr]: monthlyExpenses,
    ...Object.fromEntries(historicalEntries),
  };

  const todayWeather = weather?.days.find((d) => d.date === today) ?? null;
  const schoolLunch = schoolMenuRow?.lunch ?? null;
  const schoolDinnerRec = schoolMenuRow?.dinner_recommendation ?? null;

  // Solo si es día lectivo (Lunes a Viernes) y no hay menú, programar sync en segundo plano
  const dayOfWeek = new Date().getDay();
  const isSchoolDay = dayOfWeek >= 1 && dayOfWeek <= 5;
  if (!schoolLunch && isSchoolDay) {
    syncMontessoriMenu().catch((e) => {
      console.warn("[page] Auto-sync menú escolar en segundo plano:", e);
    });
  }

  // Briefing: Usar el último generado sin bloquear la respuesta HTTP con llamadas lentas a Gemini
  let latestBriefing = latestBriefingRow?.content ?? null;
  if (!latestBriefing) {
    const isEvening = new Date().getHours() >= 20;
    const kind = isEvening ? "evening" : "morning";
    generateBriefing(kind).catch((e) => {
      console.warn("[page] Auto-briefing en segundo plano:", e);
    });
    latestBriefing = `☀️ **${currentGreeting}**. Bienvenido al centro de mandos de tu hogar. Todo en orden para hoy ${formattedDate}.`;
  }

  return (
    <DashboardClient
      members={members}
      currentMemberId={currentMemberId}
      weather={weather}
      today={today}
      formattedDate={formattedDate}
      greeting={currentGreeting}
      latestBriefing={latestBriefing}
      todayWeather={todayWeather}
      dinners={dinners}
      schoolLunch={schoolLunch}
      schoolDinnerRec={schoolDinnerRec}
      shoppingItems={shoppingItems}
      stores={stores}
      staples={staples}
      tasks={tasks}
      schoolRun={schoolRun}
      healthUpcoming={healthUpcoming}
      events={events}
      receipts={receipts}
      perishables={perishables}
      monthlyExpenses={monthlyExpenses}
      monthlyExpensesByMonth={monthlyExpensesByMonth}
      currentMonthStr={currentMonthStr}
      priceComparisons={priceComparisons}
      habits={habits}
      energyContracts={energyContracts}
      insurances={insurances}
      warranties={warranties}
      utilityBills={utilityBills}
      recurringExpenses={recurringExpenses}
      monthlyIncomes={monthlyIncomes}
      incomeEvolution={incomeEvolution}
      news={news}
      traffic={traffic}
      solarForecast={solarForecast}
      semsTelemetry={semsTelemetry}
      octopusSnapshot={octopusSnapshot}
      haSnapshot={haSnapshot}
      solarAutomationConfig={solarAutomationConfig}
      domoticsConfig={domoticsConfig}
      domoticProposals={domoticProposals}
      qwenStatus={qwenStatus}
      savingsSnapshot={savingsSnapshot}
      dbStatus={getDbStatus()}
    />
  );
}
