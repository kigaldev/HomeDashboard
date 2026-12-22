"use server";

import { revalidatePath } from "next/cache";
import {
  getActiveMemberId, setActiveMemberCookie, clearActiveMemberCookie, grantPinProof, hasPinProof,
} from "@/lib/session";
import {
  parse, formObject, id as idSchema, optId, shoppingForm, taskForm, longText, imageB64, mime,
  assignments, pinSchema, optionalPinSchema,
} from "@/lib/validation";
import { z } from "zod";
import {
  addShopping,
  toggleShopping,
  toggleInCart,
  setShoppingItemStore,
  batchUpdateShoppingStores,
  getShopping,
  getStores,
  deleteShopping,
  clearChecked,
  addTask,
  toggleTask,
  updateTaskAssignee,
  deleteTask,
  addEvent,
  deleteEvent,
  setSchoolRunOverride,
  addHealth,
  completeHealth,
  chooseDinner,
  updateMember,
  getMembers,
  getSetting,
  setSetting,
  createStaple,
  deleteStaple,
  toggleStapleByName,
  updateMemberPreference,
  setMemberPin,
  verifyMemberPin,
} from "@/lib/repo";
import { ensureDinnerPlans } from "@/lib/dinners";
import { generateBriefing, type BriefingKind } from "@/lib/briefing";
import { runAgentInstruction, type AgentActionResult } from "@/lib/assistant";
import { syncGoogleCalendars } from "@/lib/gcal";
import { optimizeShoppingBasket, type BasketOptimizationResult } from "@/lib/pricesProvider";
import {
  parseReceiptText,
  parseReceiptImage,
  saveProcessedReceipt,
  findMatchingShoppingItems,
  executeReceiptActions,
  type ParsedReceipt,
  type ReceiptReconciliationResult,
  type ParsedReceiptWithMatches,
  type ReceiptActionConfig,
  type ReceiptExecutionResult,
} from "@/lib/receipts";
import { markItemConsumed, ensureDemoReceipts, updateEnergyContract, type EnergyContract, updateReceiptItemCategory, recordManualExpense } from "@/lib/repo";
import { parseEnergyBillText, parseEnergyBillImage } from "@/lib/energy";

export async function addShoppingAction(formData: FormData) {
  const v = parse(shoppingForm, formObject(formData));
  const by = v.by ?? (await getActiveMemberId());
  await addShopping(v.name, { storeId: v.storeId, quantity: v.quantity, by });
  revalidatePath("/");
}

export async function quickAddStapleAction(name: string, storeId: number | null) {
  const v = parse(z.object({ name: z.string().trim().min(1).max(120), storeId: idSchema.nullable() }), { name, storeId });
  const by = await getActiveMemberId();
  await addShopping(v.name, { storeId: v.storeId, by });
  revalidatePath("/");
}

export async function toggleShoppingAction(id: number) {
  id = parse(idSchema, id);
  await toggleShopping(id);
  revalidatePath("/");
}

export async function toggleInCartAction(id: number) {
  id = parse(idSchema, id);
  await toggleInCart(id);
  revalidatePath("/");
}

export async function setShoppingItemStoreAction(id: number, storeId: number | null) {
  ({ id, storeId } = parse(z.object({ id: idSchema, storeId: idSchema.nullable() }), { id, storeId }));
  await setShoppingItemStore(id, storeId);
  revalidatePath("/");
}

export async function optimizeShoppingBasketAction(): Promise<BasketOptimizationResult> {
  const items = await getShopping();
  const stores = await getStores();
  return await optimizeShoppingBasket(items, stores);
}

export async function applyBasketOptimizationAction(items: { id: number; storeId: number }[]) {
  await batchUpdateShoppingStores(parse(assignments, items));
  revalidatePath("/");
}

export async function deleteShoppingAction(id: number) {
  id = parse(idSchema, id);
  await deleteShopping(id);
  revalidatePath("/");
}

export async function clearCheckedShoppingAction() {
  await clearChecked();
  revalidatePath("/");
}

export async function addTaskAction(formData: FormData) {
  const v = parse(taskForm, formObject(formData));
  await addTask(v.title, v.assigneeId, v.dueDate, v.recurrence);
  revalidatePath("/");
}

export async function toggleTaskAction(id: number) {
  id = parse(idSchema, id);
  await toggleTask(id);
  revalidatePath("/");
}

export async function updateTaskAssigneeAction(id: number, assigneeId: number | null) {
  id = parse(idSchema, id);
  assigneeId = parse(optId, assigneeId);
  await updateTaskAssignee(id, assigneeId);
  revalidatePath("/");
}

export async function deleteTaskAction(id: number) {
  id = parse(idSchema, id);
  await deleteTask(id);
  revalidatePath("/");
}

export async function addEventAction(formData: FormData) {
  const title = formData.get("title") as string;
  const date = formData.get("date") as string;
  const time = (formData.get("time") as string) || null;
  const memberIdStr = formData.get("memberId") as string;
  const location = (formData.get("location") as string) || null;
  const memberId = memberIdStr ? parseInt(memberIdStr, 10) : null;

  if (title?.trim() && date) {
    await addEvent({ title, date, time, memberId, location });
    revalidatePath("/");
  }
}

export async function deleteEventAction(id: number) {
  await deleteEvent(id);
  revalidatePath("/");
}

export async function chooseDinnerAction(date: string, option: string) {
  await chooseDinner(date, option);
  revalidatePath("/");
}

export async function regenerateDinnerAction(date: string) {
  await ensureDinnerPlans(date, true);
  revalidatePath("/");
}

export async function setSchoolRunOverrideAction(
  date: string,
  dropoffId: number | null,
  pickupId: number | null,
  note: string | null,
  pickupNoonId: number | null = null,
) {
  await setSchoolRunOverride(date, dropoffId, pickupId, note, pickupNoonId);
  revalidatePath("/");
}

export async function addHealthAction(formData: FormData) {
  const memberIdStr = formData.get("memberId") as string;
  const kind = (formData.get("kind") as string) || "otro";
  const title = formData.get("title") as string;
  const dueDate = (formData.get("dueDate") as string) || null;
  const notes = (formData.get("notes") as string) || null;
  const memberId = memberIdStr ? parseInt(memberIdStr, 10) : 1;

  if (title?.trim()) {
    await addHealth(memberId, kind, title, dueDate, notes);
    revalidatePath("/");
  }
}

export async function completeHealthAction(id: number) {
  await completeHealth(id);
  revalidatePath("/");
}

export async function generateBriefingAction(kind: BriefingKind) {
  const content = await generateBriefing(kind);
  revalidatePath("/");
  return content;
}

export async function updateMemberAction(formData: FormData) {
  const idStr = formData.get("id") as string;
  const name = formData.get("name") as string;
  const birthdate = formData.get("birthdate") as string;
  const emoji = formData.get("emoji") as string;
  const color = formData.get("color") as string;
  const telegramUserId = formData.get("telegramUserId") as string;
  const allergies = formData.get("allergies") as string;

  if (idStr) {
    await updateMember(parseInt(idStr, 10), {
      name: name?.trim() || undefined,
      birthdate: birthdate || null,
      emoji: emoji?.trim() || undefined,
      color: color?.trim() || undefined,
      telegram_user_id: telegramUserId?.trim() || null,
      allergies: allergies?.trim() || null,
    });
    revalidatePath("/");
  }
}

export async function updateSettingAction(key: string, value: string) {
  await setSetting(key, value);
  revalidatePath("/");
}

export async function syncGoogleCalendarAction() {
  const result = await syncGoogleCalendars();
  revalidatePath("/");
  return result;
}

export async function getGcalUrlsAction() {
  const urlKike = await getSetting("gcal_url_kike");
  const urlLara = await getSetting("gcal_url_lara");
  return { urlKike: urlKike || "", urlLara: urlLara || "" };
}

export async function verifyGoogleCalendarAction(member: "kike" | "lara", testUrl?: string) {
  try {
    const key = member === "kike" ? "gcal_url_kike" : "gcal_url_lara";
    const url = testUrl?.trim() || (await getSetting(key));

    if (!url) {
      return { ok: false, message: `No hay URL de Google Calendar especificada para ${member === "kike" ? "Kike" : "Lara"}.` };
    }

    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) {
      return { ok: false, message: `Error HTTP ${res.status}: no se pudo leer el feed. Revisa que sea la 'Dirección secreta en formato iCal'.` };
    }

    const text = await res.text();
    if (!text.includes("BEGIN:VCALENDAR")) {
      return { ok: false, message: "El enlace no contiene un calendario iCal válido (falta BEGIN:VCALENDAR)." };
    }

    const eventMatches = text.match(/BEGIN:VEVENT/gi);
    const count = eventMatches ? eventMatches.length : 0;

    // Sincronizar en base de datos si la URL ya está guardada o se pasó una válida
    if (testUrl) {
      await setSetting(key, testUrl.trim());
    }
    await syncGoogleCalendars();
    revalidatePath("/");

    return {
      ok: true,
      count,
      message: `Calendario verificado con éxito (${count} eventos cargados y sincronizados).`,
    };
  } catch (err: unknown) {
    return { ok: false, message: `Error al verificar iCal: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function verifyTelegramIntegrationAction(targetUserId?: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return { ok: false, status: "no_token", message: "TELEGRAM_BOT_TOKEN no configurado en el servidor (.env.local)." };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(6000) });
    const data = await res.json();
    if (!data.ok) {
      return { ok: false, status: "invalid_token", message: "Token de Telegram no reconocido por la API de Telegram." };
    }
    const members = await getMembers();
    const kike = members.find((m) => m.name.toLowerCase() === "kike");
    const lara = members.find((m) => m.name.toLowerCase() === "lara");
    const userIdToCheck = targetUserId?.trim() || kike?.telegram_user_id;

    if (!userIdToCheck) {
      return {
        ok: true,
        status: "bot_only",
        botUsername: data.result.username,
        botName: data.result.first_name,
        message: `Bot @${data.result.username} (${data.result.first_name}) activo. Introduce tu Telegram User ID para vincularte.`,
      };
    }

    // Comprobar si el usuario ya inició conversación con el bot (/start)
    const chatRes = await fetch(`https://api.telegram.org/bot${token}/getChat?chat_id=${userIdToCheck}`, { signal: AbortSignal.timeout(6000) });
    const chatData = await chatRes.json();

    if (chatData.ok) {
      return {
        ok: true,
        status: "active",
        botUsername: data.result.username,
        botName: data.result.first_name,
        userId: userIdToCheck,
        chatTitle: chatData.result.first_name || chatData.result.username || "Usuario",
        message: `✅ Bot @${data.result.username} activo y vinculado al ID ${userIdToCheck} (${chatData.result.first_name || "Kike"}). Listo para recibir órdenes y notificaciones.`,
      };
    } else {
      return {
        ok: true,
        status: "pending_start",
        botUsername: data.result.username,
        botName: data.result.first_name,
        userId: userIdToCheck,
        message: `Bot @${data.result.username} validado con ID ${userIdToCheck}. Falta abrir @${data.result.username} en Telegram y pulsar 'INICIAR' (/start) para activar los mensajes directos.`,
      };
    }
  } catch (err: unknown) {
    return { ok: false, status: "error", message: `Error al conectar con la API de Telegram: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function runAgentInstructionAction(instruction: string, history: any[] = []): Promise<AgentActionResult> {
  instruction = parse(z.string().trim().min(1).max(4000), instruction);
  history = parse(z.array(z.any()).max(50), history);
  const result = await runAgentInstruction(instruction, history);
  if (result.actionExecuted) {
    revalidatePath("/");
  }
  return result;
}

export async function processReceiptAction(rawText: string): Promise<ParsedReceipt & { reconciliation: ReceiptReconciliationResult }> {
  rawText = parse(longText.min(1), rawText);
  const parsed = await parseReceiptText(rawText);
  const reconciliation = await saveProcessedReceipt(parsed, rawText);
  revalidatePath("/");
  return { ...parsed, reconciliation };
}

export async function processReceiptImageAction(
  base64Image: string,
  mimeType: string = "image/jpeg"
): Promise<ParsedReceipt & { reconciliation: ReceiptReconciliationResult }> {
  base64Image = parse(imageB64.min(1), base64Image);
  mimeType = parse(mime, mimeType);
  const parsed = await parseReceiptImage(base64Image, mimeType);
  const reconciliation = await saveProcessedReceipt(parsed, "[Ticket escaneado mediante Gemini Vision]");
  revalidatePath("/");
  return { ...parsed, reconciliation };
}

export async function scanTicketAction(data: {
  text?: string;
  imageBase64?: string;
  mimeType?: string;
}): Promise<ParsedReceiptWithMatches> {
  data = parse(z.object({ text: longText.optional(), imageBase64: imageB64.optional(), mimeType: mime.optional() }), data);
  let parsed: ParsedReceipt;

  if (data.imageBase64) {
    parsed = await parseReceiptImage(data.imageBase64, data.mimeType || "image/jpeg");
  } else if (data.text) {
    parsed = await parseReceiptText(data.text);
  } else {
    throw new Error("No se proporcionó ninguna imagen ni texto del ticket.");
  }

  const matchedShoppingItems = await findMatchingShoppingItems(parsed.items);

  return {
    ...parsed,
    matchedShoppingItems,
  };
}

export async function executeReceiptActionsAction(
  parsed: ParsedReceipt,
  config: ReceiptActionConfig,
  rawText?: string
): Promise<ReceiptExecutionResult> {
  rawText = parse(longText.optional(), rawText);
  const result = await executeReceiptActions(parsed, config, rawText);
  revalidatePath("/");
  return result;
}

export async function markPerishableConsumedAction(id: number) {
  id = parse(idSchema, id);
  await markItemConsumed(id);
  revalidatePath("/");
}

export async function updateReceiptItemCategoryAction(itemId: number, newCategory: string) {
  const v = parse(
    z.object({
      itemId: idSchema,
      newCategory: z.string().trim().min(1).max(60),
    }),
    { itemId, newCategory }
  );
  const result = await updateReceiptItemCategory(v.itemId, v.newCategory);
  revalidatePath("/");
  return result;
}

export async function seedDemoReceiptsAction() {
  await ensureDemoReceipts();
  revalidatePath("/");
}

// ── Registro de Gasto Manual y Recurrente ─────────────────────────────
export async function createManualExpenseAction(data: {
  concept: string;
  amount: number;
  category?: string;
  date?: string;
  storeName?: string;
  isRecurring?: boolean;
  frequency?: "mensual" | "2_plazos" | "3_plazos" | "trimestral" | "anual";
  startMonth?: string;
  notes?: string;
}) {
  const schema = z.object({
    concept: z.string().trim().min(1, "El concepto es obligatorio").max(200),
    amount: z.number().positive("El importe debe ser superior a 0 €"),
    category: z.string().trim().max(100).optional(),
    date: z.string().trim().max(30).optional(),
    storeName: z.string().trim().max(100).optional(),
    isRecurring: z.boolean().optional(),
    frequency: z.enum(["mensual", "2_plazos", "3_plazos", "trimestral", "anual"]).optional(),
    startMonth: z.string().trim().max(10).optional(),
    notes: z.string().trim().max(500).optional(),
  });

  const parsed = parse(schema, data);

  if (parsed.isRecurring) {
    const { addRecurringExpense } = await import("@/lib/repo");
    const currentMonth = new Date().toISOString().slice(0, 7);
    const id = await addRecurringExpense({
      title: parsed.concept,
      category: parsed.category || "Vivienda / Hipoteca",
      provider: parsed.storeName || null,
      amount: parsed.amount,
      frequency: parsed.frequency || "mensual",
      start_month: parsed.startMonth || parsed.date?.slice(0, 7) || currentMonth,
      day_of_month: parsed.date ? parseInt(parsed.date.slice(8, 10)) : 1,
      active: true,
      notes: parsed.notes || null,
    });
    revalidatePath("/");
    return { success: true, recurringId: id };
  }

  const result = await recordManualExpense({
    concept: parsed.concept,
    amount: parsed.amount,
    category: parsed.category,
    date: parsed.date,
    storeName: parsed.storeName,
  });
  revalidatePath("/");
  return { success: true, ...result };
}

// ── Gastos Periódicos y Recurrentes (Hipoteca, Inversiones, Cuotas...) ──────
export async function toggleRecurringExpenseActiveAction(id: number) {
  const { toggleRecurringExpenseActive } = await import("@/lib/repo");
  await toggleRecurringExpenseActive(id);
  revalidatePath("/");
}

export async function deleteRecurringExpenseAction(id: number) {
  const { deleteRecurringExpense } = await import("@/lib/repo");
  await deleteRecurringExpense(id);
  revalidatePath("/");
}

// ── Ingresos Mensuales Familiares (Nóminas, Extras, Variables) ──────────────
export async function addMonthlyIncomeAction(data: {
  month: string;
  source: string;
  amount: number;
  member_id?: number | null;
  is_recurring?: boolean;
  notes?: string;
  savingsAmount?: number;
  savingsCategory?: string;
  updateJointBalance?: boolean;
}) {
  const { addMonthlyIncome, adjustJointAccountBalance, recordSavingsMovement } = await import("@/lib/repo");
  const id = await addMonthlyIncome({
    month: data.month,
    source: data.source,
    amount: data.amount,
    member_id: data.member_id || null,
    is_recurring: data.is_recurring ?? true,
    notes: data.notes || null,
  });
  if (data.updateJointBalance) {
    await adjustJointAccountBalance(data.amount);
  }
  if (data.savingsAmount && data.savingsAmount > 0) {
    await recordSavingsMovement({
      kind: "transfer_to_savings",
      amount: data.savingsAmount,
      concept: `${data.source} → Ahorro`,
      category: data.savingsCategory || "Ahorro General",
      month: data.month,
      member_id: data.member_id || null,
      notes: data.notes || undefined,
    });
  }
  revalidatePath("/");
  return { success: true, id };
}

export async function updateMonthlyIncomeAction(
  id: number,
  data: {
    month: string;
    source: string;
    amount: number;
    member_id?: number | null;
    is_recurring?: boolean;
    notes?: string;
  }
) {
  const { updateMonthlyIncome } = await import("@/lib/repo");
  await updateMonthlyIncome(id, {
    month: data.month,
    source: data.source,
    amount: data.amount,
    member_id: data.member_id || null,
    is_recurring: data.is_recurring ?? true,
    notes: data.notes || null,
  });
  revalidatePath("/");
  return { success: true };
}

export async function copyIncomesToMonthAction(fromMonth: string, toMonth: string) {
  const { copyIncomesToMonth } = await import("@/lib/repo");
  const copied = await copyIncomesToMonth(fromMonth, toMonth);
  revalidatePath("/");
  return { success: true, copied };
}

export async function deleteMonthlyIncomeAction(id: number) {
  const { deleteMonthlyIncome } = await import("@/lib/repo");
  await deleteMonthlyIncome(id);
  revalidatePath("/");
}

// ── Cuentas & Ahorro Familiar ────────────────────────────────
export async function recordSavingsMovementAction(data: {
  kind: import("@/lib/repo").SavingsMovementKind;
  amount: number;
  concept: string;
  category?: string;
  date?: string;
  month?: string;
  member_id?: number | null;
  notes?: string;
}) {
  const { recordSavingsMovement } = await import("@/lib/repo");
  const id = await recordSavingsMovement(data);
  revalidatePath("/");
  return { success: true, id };
}

export async function updateSavingsAccountBalanceAction(
  slug: import("@/lib/repo").SavingsAccountSlug,
  newBalance: number,
  options?: { goal_amount?: number | null; concept?: string },
) {
  const { updateSavingsAccountBalance } = await import("@/lib/repo");
  await updateSavingsAccountBalance(slug, newBalance, options);
  revalidatePath("/");
  return { success: true };
}

export async function deleteSavingsMovementAction(id: number) {
  const { deleteSavingsMovement } = await import("@/lib/repo");
  await deleteSavingsMovement(id);
  revalidatePath("/");
  return { success: true };
}

// ── Diagnóstico y Control de Webhook de Telegram ─────────
export async function getTelegramWebhookStatusAction() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, error: "TELEGRAM_BOT_TOKEN no configurado" };
  try {
    const [meRes, whRes] = await Promise.all([
      fetch(`https://api.telegram.org/bot${token}/getMe`),
      fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`),
    ]);
    const me = await meRes.json();
    const wh = await whRes.json();
    return {
      ok: true,
      bot: me.result,
      webhook: wh.result,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export async function setTelegramWebhookAction(webhookUrl: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, error: "TELEGRAM_BOT_TOKEN no configurado" };
  try {
    const url = parse(z.string().url("URL de webhook no válida"), webhookUrl.trim());
    const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook?url=${encodeURIComponent(url)}`);
    const data = await res.json();
    return { ok: data.ok, result: data };
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export async function deleteTelegramWebhookAction() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, error: "TELEGRAM_BOT_TOKEN no configurado" };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`);
    const data = await res.json();
    return { ok: data.ok, result: data };
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) };
  }
}

// ── Gestión manual de Básicos (Staples) ───────────────────
export async function addStapleAction(name: string, emoji: string = "🛒", storeId?: number | null) {
  await createStaple(name, emoji, storeId);
  revalidatePath("/");
}

export async function deleteStapleAction(id: number) {
  await deleteStaple(id);
  revalidatePath("/");
}

export async function toggleStapleAction(name: string, emoji: string = "🛒", storeId?: number | null) {
  const added = await toggleStapleByName(name, emoji, storeId);
  revalidatePath("/");
  return added;
}

// ── Zona de Login y Perfiles (Kike y Lara) ─────────────────
export async function setActiveProfileCookieAction(memberId: number) {
  memberId = parse(idSchema, memberId);
  const member = (await getMembers()).find((m) => m.id === memberId);
  if (!member) throw new Error("Perfil no encontrado.");
  // Si tiene PIN, hace falta una verificación reciente (cookie firmada de 2 min)
  if (member.pin && !(await hasPinProof(memberId))) throw new Error("PIN requerido.");
  await setActiveMemberCookie(memberId);
  revalidatePath("/");
}

export async function clearActiveProfileCookieAction() {
  await clearActiveMemberCookie();
  revalidatePath("/");
}

export async function updateProfilePreferenceAction(memberId: number, preferredTab: string) {
  ({ memberId, preferredTab } = parse(z.object({ memberId: idSchema, preferredTab: z.string().trim().min(1).max(40) }), { memberId, preferredTab }));
  await updateMemberPreference(memberId, preferredTab);
  revalidatePath("/");
}

export async function setProfilePinAction(memberId: number, pin: string) {
  memberId = parse(idSchema, memberId);
  pin = parse(optionalPinSchema, pin);
  const member = (await getMembers()).find((m) => m.id === memberId);
  if (!member) throw new Error("Perfil no encontrado.");
  // Cambiar un PIN existente exige ser ese miembro (sesión firmada) o PIN recién verificado
  if (member.pin && (await getActiveMemberId()) !== memberId && !(await hasPinProof(memberId))) {
    throw new Error("No autorizado.");
  }
  await setMemberPin(memberId, pin);
  revalidatePath("/");
}

export async function verifyProfilePinAction(memberId: number, pin: string): Promise<boolean> {
  const v = z.object({ memberId: idSchema, pin: pinSchema }).safeParse({ memberId, pin });
  if (!v.success) return false;
  const ok = await verifyMemberPin(v.data.memberId, v.data.pin);
  if (ok) await grantPinProof(v.data.memberId);
  return ok;
}

// ── Optimización Energética y Memoria de Tarifas (Naturgy) ─
export async function updateEnergyContractAction(id: number, data: Partial<EnergyContract>) {
  await updateEnergyContract(id, data);
  revalidatePath("/");
}

export async function ingestEnergyBillTextAction(text: string) {
  const result = await parseEnergyBillText(text);
  revalidatePath("/");
  return result;
}

export async function ingestEnergyBillImageAction(base64Image: string, mimeType: string = "image/jpeg") {
  const result = await parseEnergyBillImage(base64Image, mimeType);
  revalidatePath("/");
  return result;
}

// ── Eliminación de Ticket / Gasto Manual ─────────────────────
export async function deleteReceiptAction(id: number) {
  const { deleteReceipt } = await import("@/lib/repo");
  await deleteReceipt(id);
  revalidatePath("/");
}

// ── Pólizas & Seguros Familiares ─────────────────────────────
export async function addFamilyInsuranceAction(formData: FormData) {
  const title = formData.get("title") as string;
  const category = (formData.get("category") as any) || "hogar";
  const provider = formData.get("provider") as string;
  const policyNumber = formData.get("policyNumber") as string;
  const annualCostStr = formData.get("annualCost") as string;
  const paymentFrequency = formData.get("paymentFrequency") as string;
  const renewalDate = formData.get("renewalDate") as string;
  const notes = formData.get("notes") as string;
  const documentUrl = formData.get("documentUrl") as string;

  const { addFamilyInsurance } = await import("@/lib/repo");
  await addFamilyInsurance({
    title,
    category,
    provider,
    policy_number: policyNumber || null,
    annual_cost: parseFloat(annualCostStr) || 0,
    payment_frequency: paymentFrequency || "anual",
    renewal_date: renewalDate,
    active: true,
    notes: notes || null,
    document_url: documentUrl || null,
  });
  revalidatePath("/");
}

export async function deleteFamilyInsuranceAction(id: number) {
  const { deleteFamilyInsurance } = await import("@/lib/repo");
  await deleteFamilyInsurance(id);
  revalidatePath("/");
}

// ── Garantías & Documentos de Valor ──────────────────────────
export async function addWarrantyAction(formData: FormData) {
  const itemName = formData.get("itemName") as string;
  const storeName = formData.get("storeName") as string;
  const purchaseDate = formData.get("purchaseDate") as string;
  const warrantyYearsStr = formData.get("warrantyYears") as string;
  const priceStr = formData.get("price") as string;
  const notes = formData.get("notes") as string;
  const documentUrl = formData.get("documentUrl") as string;

  const { addWarranty } = await import("@/lib/repo");
  await addWarranty({
    item_name: itemName,
    store_name: storeName || null,
    purchase_date: purchaseDate,
    warranty_years: parseInt(warrantyYearsStr, 10) || 3,
    price: priceStr ? parseFloat(priceStr) : null,
    status: "vigente",
    notes: notes || null,
    document_url: documentUrl || null,
  });
  revalidatePath("/");
}

export async function deleteWarrantyAction(id: number) {
  const { deleteWarranty } = await import("@/lib/repo");
  await deleteWarranty(id);
  revalidatePath("/");
}

// ── Facturación Mensual de Suministros del Hogar ────────────
export async function addUtilityBillAction(data: {
  service: "luz" | "gas" | "agua" | "internet" | "telefono" | "otro";
  provider?: string;
  amount: number;
  billing_month: string;
  issue_date?: string;
  notes?: string;
}) {
  const { addUtilityBill } = await import("@/lib/repo");
  const id = await addUtilityBill({
    service: data.service,
    provider: data.provider || null,
    amount: data.amount,
    billing_month: data.billing_month,
    issue_date: data.issue_date || new Date().toISOString().slice(0, 10),
    notes: data.notes || null,
  });
  revalidatePath("/");
  return { success: true, id };
}

export async function deleteUtilityBillAction(id: number) {
  const { deleteUtilityBill } = await import("@/lib/repo");
  await deleteUtilityBill(id);
  revalidatePath("/");
}

// ── Recetas & Cenas (Inspirado en Mealie / schema.org) ──────────
// ── Multimedia & YouTube ──────────────────────────────────────────
export async function searchYoutubeAction(query: string) {
  const { searchYoutubeVideos } = await import("@/lib/youtube");
  return await searchYoutubeVideos(query);
}

// ── Control Domótico & Piloto Automático Solar (Fase 2) ───────────
export async function toggleDomoticDeviceAction(
  deviceId: import("@/lib/homeAssistant").DomoticDeviceId,
  turnOn: boolean,
) {
  const [{ toggleDomoticDevice }, { getSolarAutomationConfig }] = await Promise.all([
    import("@/lib/homeAssistant"),
    import("@/lib/repo"),
  ]);
  const cfg = await getSolarAutomationConfig();
  const res = await toggleDomoticDevice(deviceId, turnOn, {
    poolInterlockEnabled: cfg.poolInterlockEnabled,
  });
  revalidatePath("/");
  return res;
}

export async function setGoodWeModeAction(mode: import("@/lib/homeAssistant").GoodWeMode) {
  const { setGoodWeOperationMode } = await import("@/lib/homeAssistant");
  const res = await setGoodWeOperationMode(mode);
  revalidatePath("/");
  return res;
}

export async function updateSolarAutomationConfigAction(
  patch: Partial<import("@/lib/repo").SolarAutomationConfig>,
) {
  const { saveSolarAutomationConfig } = await import("@/lib/repo");
  const next = await saveSolarAutomationConfig(patch);
  revalidatePath("/");
  return { success: true, config: next };
}

export async function getSolarPeriodDataAction(range: "yesterday" | "7d" | "15d") {
  const [{ getSemsDailyBars }, { getHistoricalSolarFromOpenMeteo }, { getSolarAutomationConfig }] =
    await Promise.all([
      import("@/lib/sems"),
      import("@/lib/solarForecast"),
      import("@/lib/repo"),
    ]);

  const cfg = await getSolarAutomationConfig();

  if (range === "7d" || range === "15d") {
    const semsHist = await getSemsDailyBars(range === "7d" ? 7 : 15);
    if (semsHist.ok && semsHist.bars.length > 0) {
      const totalGen = Number(
        semsHist.bars.reduce((s, b) => s + b.generationKwh, 0).toFixed(1),
      );
      return {
        source: "sems-real" as const,
        periodLabel: range === "7d" ? "Últimos 7 días (SEMS+ Real)" : "Últimos 15 días (SEMS+ Real)",
        hourlyCurve: [],
        dailyBars: semsHist.bars,
        totalGenerationKwh: totalGen,
        semsError: null,
      };
    }

    const est = await getHistoricalSolarFromOpenMeteo(range, {
      batteryCapacityKwh: cfg.batteryCapacityKwh,
      minReserveSoc: cfg.minReserveSoc,
    });
    return {
      source: "open-meteo-estimated" as const,
      periodLabel: est?.periodLabel ?? (range === "7d" ? "Últimos 7 días" : "Últimos 15 días"),
      hourlyCurve: [],
      dailyBars: est?.dailyBars ?? [],
      totalGenerationKwh: est?.totalGenerationKwh ?? 0,
      semsError: semsHist.error,
    };
  }

  // range === "yesterday"
  const { getSemsDailyCurve } = await import("@/lib/sems");
  const yDate = new Date();
  yDate.setDate(yDate.getDate() - 1);
  const yesterdayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(yDate);
  const realYesterdayCurve = await getSemsDailyCurve(yesterdayStr).catch(() => null);
  if (realYesterdayCurve && realYesterdayCurve.length > 0) {
    const totalGen = Number(realYesterdayCurve.reduce((s, p) => s + p.pvKw, 0).toFixed(1));
    return {
      source: "sems-real" as const,
      periodLabel: `Ayer (${yesterdayStr}) · SEMS+ Real`,
      hourlyCurve: realYesterdayCurve,
      dailyBars: [],
      totalGenerationKwh: totalGen,
      semsError: null,
    };
  }

  const est = await getHistoricalSolarFromOpenMeteo("yesterday", {
    batteryCapacityKwh: cfg.batteryCapacityKwh,
    minReserveSoc: cfg.minReserveSoc,
  });
  return {
    source: "open-meteo-estimated" as const,
    periodLabel: est?.periodLabel ?? "Ayer",
    hourlyCurve: est?.hourlyCurve ?? [],
    dailyBars: [],
    totalGenerationKwh: est?.totalGenerationKwh ?? 0,
    semsError: null,
  };
}




export async function sendTestPushAction(): Promise<{ ok: boolean; sent: number; error?: string }> {
  const { sendPushToAll, isPushConfigured } = await import("@/lib/push");
  if (!isPushConfigured()) {
    return { ok: false, sent: 0, error: "Este servidor no tiene VAPID_PRIVATE_KEY configurada (los avisos reales salen del Mini PC)." };
  }
  const res = await sendPushToAll({
    title: "🔔 Home Dashboard",
    body: "Notificaciones push activas. Te avisaré cuando haya excedente solar o cambie el modo del inversor.",
    tag: "push-test",
  });
  if (res.error) return { ok: false, sent: 0, error: res.error };
  return res.sent > 0
    ? { ok: true, sent: res.sent }
    : { ok: false, sent: 0, error: "No hay dispositivos suscritos o el servicio push rechazó el envío." };
}

// ── Domótica Avanzada: Ferroli Connect, Verisure/Arlo & Agente Local Muse Glimmer 1.5 ──
export async function setFerroliBoilerTempAction(targetTempC: number) {
  const temp = parse(z.number().finite().min(15).max(23), targetTempC);
  const { setFerroliBoilerTemperature } = await import("@/lib/homeAssistant");
  const res = await setFerroliBoilerTemperature(temp);
  revalidatePath("/");
  return res;
}

export async function setFerroliBoilerModeAction(mode: import("@/lib/homeAssistant").BoilerMode) {
  const validMode = parse(z.enum(["off", "heat", "auto"]), mode);
  const { setFerroliBoilerMode } = await import("@/lib/homeAssistant");
  const res = await setFerroliBoilerMode(validMode);
  revalidatePath("/");
  return res;
}

export async function setVerisureAlarmAction(
  mode: import("@/lib/homeAssistant").AlarmTargetMode,
  pin?: string,
): Promise<{ success: boolean; message: string }> {
  const validMode = parse(
    z.enum(["disarmed", "armed_home", "armed_night", "armed_away", "armed_custom_bypass"]),
    mode,
  );

  if (validMode === "disarmed") {
    const { isRateLimited, recordFailure, resetFailures, checkPin } = await import("@/lib/session");
    const rlKey = "alarm_disarm";
    if (isRateLimited(rlKey)) {
      return {
        success: false,
        message: "Demasiados intentos fallidos de PIN. Espera 15 minutos antes de volver a intentar.",
      };
    }

    const cleanPin = (pin || "").trim();
    if (!/^\d{4,8}$/.test(cleanPin)) {
      return { success: false, message: "Introduce un código PIN numérico (4–8 dígitos) para desconectar la alarma." };
    }

    const { getEffectiveConnectionsConfig } = await import("@/lib/connectionsConfig");
    const effective = await getEffectiveConnectionsConfig();
    const envAlarmPin = effective.secrets.domoticsAlarmPin.trim();
    const envDashPin = process.env.DASHBOARD_PIN?.trim() || "";
    let pinOk = false;
    let hasAnyPinConfigured = Boolean(envAlarmPin || envDashPin);

    if (envAlarmPin && checkPin(envAlarmPin, cleanPin).ok) {
      pinOk = true;
    } else if (!envAlarmPin && envDashPin && checkPin(envDashPin, cleanPin).ok) {
      pinOk = true;
    } else if (!envAlarmPin && !envDashPin) {
      const activeId = await getActiveMemberId();
      const allMembers = await getMembers();
      const adultCandidates = activeId
        ? allMembers.filter((m) => m.id === activeId && m.role === "adult" && m.pin)
        : allMembers.filter((m) => m.role === "adult" && m.pin);
      if (adultCandidates.length > 0) {
        hasAnyPinConfigured = true;
        for (const m of adultCandidates) {
          if (await verifyMemberPin(m.id, cleanPin)) {
            pinOk = true;
            break;
          }
        }
      }
    }

    if (!hasAnyPinConfigured) {
      return {
        success: false,
        message:
          "No hay PIN configurado en el servidor (añade DOMOTICS_ALARM_PIN, DASHBOARD_PIN o un PIN en tu perfil adulto) para habilitar el desarmado remoto.",
      };
    }

    if (!pinOk) {
      recordFailure(rlKey);
      return { success: false, message: "Código PIN incorrecto. La alarma permanece protegida." };
    }
    resetFailures(rlKey);
  }

  const { setVerisureAlarmMode } = await import("@/lib/homeAssistant");
  const res = await setVerisureAlarmMode(validMode);
  revalidatePath("/");
  return res;
}

export async function runQwenDomoticsCheckAction(instruction?: string) {
  const cleanInstruction = instruction?.trim() ? instruction.trim().slice(0, 400) : undefined;
  const { runQwenDomoticsEvaluation } = await import("@/lib/domoticsAgent");
  const { notifyNewDomoticProposal } = await import("@/lib/telegramDomotics");
  const res = await runQwenDomoticsEvaluation({
    trigger: "manual",
    userInstruction: cleanInstruction,
  });
  if (res.createdProposal) {
    await notifyNewDomoticProposal(res.createdProposal).catch(() => {});
  }
  revalidatePath("/");
  return res;
}

export async function approveDomoticProposalAction(proposalId: number) {
  const id = parse(idSchema, proposalId);
  const activeId = await getActiveMemberId();
  const members = await getMembers();
  const decidedBy = members.find((m) => m.id === activeId)?.name || "Dashboard";
  const { executeApprovedProposal } = await import("@/lib/domoticsAgent");
  const res = await executeApprovedProposal(id, decidedBy);
  revalidatePath("/");
  return res;
}

export async function rejectDomoticProposalAction(proposalId: number) {
  const id = parse(idSchema, proposalId);
  const activeId = await getActiveMemberId();
  const members = await getMembers();
  const decidedBy = members.find((m) => m.id === activeId)?.name || "Dashboard";
  const { rejectDomoticProposal } = await import("@/lib/domoticsAgent");
  const res = await rejectDomoticProposal(id, decidedBy);
  revalidatePath("/");
  return res;
}

export async function updateDomoticsConfigAction(
  patch: Partial<import("@/lib/domoticsGuardrails").DomoticsAutomationConfig>,
) {
  const { saveDomoticsAutomationConfig } = await import("@/lib/repo");
  const next = await saveDomoticsAutomationConfig(patch);
  revalidatePath("/");
  return { success: true, config: next };
}

// ── Panel Centralizado de Conexiones del Dashboard ────────────────
export async function getConnectionsConfigForUiAction() {
  const { getConnectionsConfigForUi } = await import("@/lib/connectionsConfig");
  return getConnectionsConfigForUi();
}

export async function saveConnectionsConfigAction(
  patch: import("@/lib/connectionsShared").ConnectionsPatchInput,
) {
  const [
    { saveConnectionsConfig },
    { invalidateHomeAssistantCache },
    { invalidateSemsCache },
    { invalidateOctopusCache },
    { invalidateQwenStatusCache },
  ] = await Promise.all([
    import("@/lib/connectionsConfig"),
    import("@/lib/homeAssistant"),
    import("@/lib/sems"),
    import("@/lib/octopus"),
    import("@/lib/domoticsAgent"),
  ]);

  try {
    const config = await saveConnectionsConfig(patch);
    invalidateHomeAssistantCache();
    invalidateSemsCache();
    invalidateOctopusCache();
    invalidateQwenStatusCache();
    revalidatePath("/");
    return { ok: true, config, message: "Conexiones guardadas correctamente en base de datos." };
  } catch (err) {
    return {
      ok: false,
      config: null,
      message: err instanceof Error ? err.message : "No se pudieron guardar las conexiones.",
    };
  }
}

export async function testHomeAssistantConnectionAction() {
  const { getHomeAssistantSnapshot, invalidateHomeAssistantCache } = await import("@/lib/homeAssistant");
  invalidateHomeAssistantCache();
  const snap = await getHomeAssistantSnapshot(true);

  if (!snap.configured) {
    return {
      ok: false,
      connected: false,
      message: "Falta la URL de Home Assistant o el Token de larga duración (HA_TOKEN).",
    };
  }
  if (!snap.connected) {
    return {
      ok: false,
      connected: false,
      message: snap.error || "No se pudo conectar con Home Assistant.",
    };
  }

  const devicesOk = snap.devices.filter((d) => d.available).length;
  const parts = [
    `GoodWe: ${snap.goodweLive ? `${snap.goodweLive.pvPowerW} W / Bat ${snap.goodweLive.batterySoc}%` : "sin datos aún"}`,
    `Ferroli: ${snap.boiler.available ? `${snap.boiler.currentTempC ?? "—"} °C` : "pendiente"}`,
    `Verisure: ${snap.alarm.available ? snap.alarm.state : "pendiente"}`,
    `Sensores: ${snap.securitySensors.length}`,
    `Cámaras: ${snap.cameras.length}`,
    `Enchufes/Clima: ${devicesOk}/${snap.devices.length}`,
  ];

  return {
    ok: true,
    connected: true,
    message: `Conectado correctamente (${parts.join(" · ")}).`,
  };
}

export async function testLocalQwenConnectionAction() {
  const { getLocalQwenStatus } = await import("@/lib/domoticsAgent");
  const st = await getLocalQwenStatus(true);
  if (!st.configured) {
    return {
      ok: false,
      online: false,
      model: st.model,
      availableModels: [] as string[],
      message: st.error || "Falta la URL del servidor local de Muse Glimmer 1.5.",
    };
  }
  if (!st.online) {
    return {
      ok: false,
      online: false,
      model: st.model,
      availableModels: [] as string[],
      message: `No hay respuesta en ${st.baseUrl}: ${st.error || "offline"}`,
    };
  }
  const modelsText = st.availableModels.length > 0 ? st.availableModels.slice(0, 5).join(", ") : st.model;
  return {
    ok: true,
    online: true,
    model: st.model,
    availableModels: st.availableModels,
    message: `Muse Glimmer 1.5 local online en ${st.baseUrl}. Modelos detectados: ${modelsText}.`,
  };
}

export async function testSolarCloudConnectionAction(target: "sems" | "octopus") {
  if (target === "sems") {
    const { getSemsTelemetry, invalidateSemsCache } = await import("@/lib/sems");
    invalidateSemsCache();
    const res = await getSemsTelemetry();
    if (!res.configured) {
      return { ok: false, message: "Introduce usuario y contraseña de GoodWe SEMS+." };
    }
    if (!res.data) {
      return { ok: false, message: res.error || "No se pudo iniciar sesión en SEMS+." };
    }
    return {
      ok: true,
      message: `SEMS+ conectado (${res.data.stationName || "Planta GoodWe"}): ${res.data.pvPowerW} W · Batería ${res.data.batterySoc}%.`,
    };
  }

  const { getOctopusSnapshot, invalidateOctopusCache } = await import("@/lib/octopus");
  invalidateOctopusCache();
  const res = await getOctopusSnapshot();
  if (!res.configured) {
    return { ok: false, message: "Introduce email y contraseña de Octopus Energy España." };
  }
  if (!res.data) {
    return { ok: false, message: res.error || "No se pudo conectar con Octopus Energy." };
  }
  return {
    ok: true,
    message: `Octopus conectado (cuenta ${res.data.accountNumber}): Solar Wallet ${res.data.solarWalletEur.toFixed(2)} €.`,
  };
}
