import "server-only";
import { q } from "./db";
import { addDays, isoDate, weekday, normalizeReceiptDate } from "./dates";

export type Member = {
  id: number;
  name: string;
  role: "adult" | "child";
  birthdate: string | null;
  color: string;
  emoji: string;
  telegram_user_id: string | null;
  allergies: string | null;
  pin?: string | null;
  preferred_tab?: string | null;
};
export type Store = { id: number; name: string; color: string; sort: number };
export type ShoppingItem = {
  id: number;
  name: string;
  quantity: string | null;
  store_id: number | null;
  added_by: number | null;
  checked: boolean;
  in_cart?: boolean;
};
export type Staple = { id: number; name: string; emoji: string; store_id: number | null };
export type Task = {
  id: number;
  title: string;
  assignee_id: number | null;
  due_date: string | null;
  recurrence: "daily" | "weekly" | "monthly" | null;
  done: boolean;
  done_at?: string | null;
  created_at?: string | null;
};
export type CalEvent = {
  id: number; title: string; starts_at: string; ends_at: string | null; all_day: boolean;
  member_id: number | null; location: string | null; source: string;
};
export type HealthItem = {
  id: number; member_id: number; kind: string; title: string; due_date: string | null; notes: string | null; done: boolean;
};
export type SchoolRun = {
  dropoff_id: number | null;
  pickup_noon_id?: number | null;
  pickup_id: number | null;
  note: string | null;
};
export type DinnerPlan = { option: "mambo" | "estandar"; title: string; description: string | null; chosen: boolean };

export const DEFAULT_MEMBERS: Member[] = [
  { id: 0, name: "Ambos", role: "adult", birthdate: null, color: "#8b5cf6", emoji: "👥", telegram_user_id: null, allergies: null, preferred_tab: "resumen" },
  { id: 1, name: "Kike", role: "adult", birthdate: "1991-03-13", color: "#3b82f6", emoji: "👨", telegram_user_id: null, allergies: null, preferred_tab: "resumen" },
  { id: 2, name: "Lara", role: "adult", birthdate: "1999-06-19", color: "#ec4899", emoji: "👩", telegram_user_id: null, allergies: null, preferred_tab: "resumen" },
  { id: 3, name: "Fabio", role: "child", birthdate: "2023-09-06", color: "#f59e0b", emoji: "🧒", telegram_user_id: null, allergies: null, preferred_tab: "resumen" },
  { id: 4, name: "Bruno", role: "child", birthdate: "2025-05-22", color: "#10b981", emoji: "👶", telegram_user_id: null, allergies: null, preferred_tab: "resumen" },
];

export const DEFAULT_STORES: Store[] = [
  { id: 1, name: "Mercadona", color: "#00a650", sort: 1 },
  { id: 2, name: "Carrefour", color: "#0055b8", sort: 2 },
  { id: 3, name: "Lidl", color: "#e6a100", sort: 3 },
  { id: 4, name: "Aldi", color: "#00205b", sort: 4 },
  { id: 5, name: "E.Leclerc", color: "#0066b3", sort: 5 },
  { id: 6, name: "Farmacia", color: "#2bb3a3", sort: 6 },
  { id: 7, name: "Otros", color: "#64748b", sort: 99 },
];

// ── Miembros ──────────────────────────────────────────────
export async function getMembers(): Promise<Member[]> {
  const rows = await q<Member>("select id,name,role,birthdate::text,color,emoji,telegram_user_id,allergies,pin,preferred_tab from members order by role, id");
  return rows && rows.length > 0 ? rows : DEFAULT_MEMBERS;
}

export async function updateMember(id: number, f: Partial<Pick<Member, "name" | "birthdate" | "emoji" | "color" | "telegram_user_id" | "allergies" | "pin" | "preferred_tab">>) {
  await q(
    `update members set name=coalesce($2,name), birthdate=$3, emoji=coalesce($4,emoji), color=coalesce($5,color),
     telegram_user_id=$6, allergies=$7, pin=coalesce($8,pin), preferred_tab=coalesce($9,preferred_tab) where id=$1`,
    [id, f.name ?? null, f.birthdate || null, f.emoji ?? null, f.color ?? null, f.telegram_user_id || null, f.allergies || null, f.pin ?? null, f.preferred_tab ?? null],
  );
}

export async function updateMemberPreference(memberId: number, preferredTab: string) {
  await q("update members set preferred_tab = $2 where id = $1", [memberId, preferredTab]);
}

export async function setMemberPin(memberId: number, pin: string) {
  const { hashPin } = await import("./session");
  await q("update members set pin = $2 where id = $1", [memberId, pin ? hashPin(pin) : null]);
}

export async function verifyMemberPin(memberId: number, pin: string): Promise<boolean> {
  const { checkPin, isRateLimited, recordFailure, resetFailures, hashPin } = await import("./session");
  const key = `pin:${memberId}`;
  if (isRateLimited(key)) return false;
  const rows = await q<{ pin: string | null }>("select pin from members where id = $1", [memberId]);
  if (!rows[0]) return false;
  if (!rows[0].pin) return true;
  const { ok, legacy } = checkPin(rows[0].pin, pin);
  if (!ok) { recordFailure(key); return false; }
  resetFailures(key);
  if (legacy) await q("update members set pin = $2 where id = $1", [memberId, hashPin(pin)]);
  return true;
}

// ── Compra ────────────────────────────────────────────────
export async function getStores(): Promise<Store[]> {
  const rows = await q<Store>("select * from stores order by sort, name");
  return rows && rows.length > 0 ? rows : DEFAULT_STORES;
}

export const getStaples = () => q<Staple>("select * from staples order by name");

export async function createStaple(name: string, emoji: string = "🛒", storeId?: number | null) {
  const clean = name.trim();
  if (!clean) return;
  await q(
    `insert into staples (name, emoji, store_id)
     values ($1, $2, $3)
     on conflict (name) do update set emoji = excluded.emoji, store_id = coalesce(excluded.store_id, staples.store_id)`,
    [clean, emoji || "🛒", storeId ?? null],
  );
}

export async function deleteStaple(id: number) {
  await q("delete from staples where id = $1", [id]);
}

export async function toggleStapleByName(name: string, emoji: string = "🛒", storeId?: number | null): Promise<boolean> {
  const clean = name.trim();
  if (!clean) return false;
  const existing = await q<{ id: number }>("select id from staples where lower(name) = lower($1)", [clean]);
  if (existing.length > 0) {
    await q("delete from staples where id = $1", [existing[0].id]);
    return false;
  } else {
    await q(
      "insert into staples (name, emoji, store_id) values ($1, $2, $3) on conflict (name) do nothing",
      [clean, emoji, storeId ?? null],
    );
    return true;
  }
}

/**
 * Deduce un emoji adecuado para un producto básico según su categoría o denominación.
 */
export function inferStapleEmoji(name: string, category?: string | null): string {
  const n = name.toLowerCase();
  const c = (category || "").toLowerCase();

  if (c.includes("lácteo") || c.includes("lacteo") || n.includes("leche") || n.includes("yogur") || n.includes("queso") || n.includes("mantequilla") || n.includes("nata")) return "🥛";
  if (c.includes("huevo") || n.includes("huevo")) return "🥚";
  if (c.includes("pan") || n.includes("pan ") || n.endsWith("pan") || n.includes("tostad") || n.includes("bollo") || n.includes("baguette") || n.includes("croissant")) return "🥖";
  if (c.includes("carnic") || n.includes("pollo") || n.includes("carne") || n.includes("ternera") || n.includes("cerdo") || n.includes("lomo") || n.includes("jamon") || n.includes("jamón") || n.includes("pavo") || n.includes("hamburguesa") || n.includes("salchicha")) return "🥩";
  if (c.includes("pescad") || n.includes("merluza") || n.includes("salmon") || n.includes("salmón") || n.includes("atun") || n.includes("atún") || n.includes("bacalao") || n.includes("gamba") || n.includes("pescado") || n.includes("langostino")) return "🐟";
  if (c.includes("fruta") || c.includes("verdur") || n.includes("manzana") || n.includes("platano") || n.includes("plátano") || n.includes("naranja") || n.includes("fruta") || n.includes("tomate") || n.includes("lechuga") || n.includes("patata") || n.includes("verdura") || n.includes("zanahoria") || n.includes("cebolla")) return "🍎";
  if (c.includes("bebé") || c.includes("bebe") || n.includes("pañal") || n.includes("panal") || n.includes("toallit") || n.includes("potito")) return "🧷";
  if (c.includes("higiene") || n.includes("champu") || n.includes("champú") || n.includes("jabon") || n.includes("jabón") || n.includes("dentifrico") || n.includes("dentífrico") || n.includes("pasta dental") || n.includes("desodorante")) return "🧴";
  if (c.includes("limpieza") || n.includes("detergente") || n.includes("lejia") || n.includes("lejía") || n.includes("suavizante") || n.includes("fregasuelos")) return "🧹";
  if (n.includes("papel higienico") || n.includes("papel higiénico") || n.includes("papel de cocina") || n.includes("servillet")) return "🧻";
  if (c.includes("bebida") || n.includes("agua") || n.includes("zumo") || n.includes("refresco") || n.includes("cafe") || n.includes("café")) return "☕";
  if (c.includes("farmacia") || n.includes("apiretal") || n.includes("dalsy") || n.includes("ibuprofeno") || n.includes("paracetamol") || n.includes("suero")) return "💊";

  return "🛒";
}

/**
 * Auto-promoción a básicos si un producto se compra más de 3 veces en los últimos 30 días.
 * Si no está todavía en staples, se inserta con emoji adecuado y la tienda más frecuente donde se compró.
 * Retorna los nombres de los nuevos básicos auto-promovidos.
 */
export async function syncFrequentStaples(): Promise<string[]> {
  try {
    const candidates = await q<{
      clean_name: string;
      sample_name: string;
      category: string | null;
      purchase_count: number;
    }>(
      `select
         lower(trim(ri.name)) as clean_name,
         min(ri.name) as sample_name,
         max(ri.category) as category,
         count(*)::int as purchase_count
       from receipt_items ri
       join receipts r on r.id = ri.receipt_id
       where r.date >= current_date - 30
       group by lower(trim(ri.name))
       having count(*) > 3`,
    );

    if (!candidates || candidates.length === 0) return [];

    const existingStaples = await q<{ name: string }>("select name from staples");
    const existingSet = new Set(existingStaples.map((s) => s.name.trim().toLowerCase()));

    const promoted: string[] = [];

    for (const cand of candidates) {
      const cleanLower = cand.clean_name.trim().toLowerCase();
      if (!cleanLower || existingSet.has(cleanLower)) continue;

      const rawName = cand.sample_name.trim();
      const stapleName = rawName.charAt(0).toUpperCase() + rawName.slice(1);

      // Obtener la tienda más frecuente para este producto en los últimos 30 días
      const storeRows = await q<{ store_id: number; count: number }>(
        `select r.store_id, count(*)::int as count
         from receipt_items ri
         join receipts r on r.id = ri.receipt_id
         where lower(trim(ri.name)) = $1
           and r.date >= current_date - 30
           and r.store_id is not null
         group by r.store_id
         order by count desc
         limit 1`,
        [cand.clean_name],
      );
      const storeId = storeRows[0]?.store_id ?? null;

      const emoji = inferStapleEmoji(stapleName, cand.category);

      await q(
        `insert into staples (name, emoji, store_id)
         values ($1, $2, $3)
         on conflict (name) do nothing`,
        [stapleName, emoji, storeId],
      );

      existingSet.add(cleanLower);
      promoted.push(stapleName);
    }

    return promoted;
  } catch (err) {
    console.warn("[repo] Error en syncFrequentStaples:", err);
    return [];
  }
}
export const getShopping = () =>
  q<ShoppingItem>(
    `select id, name, quantity, store_id, added_by, checked, coalesce(in_cart, false) as in_cart from shopping_items
     where not checked or checked_at > now() - interval '6 hours'
     order by checked, in_cart desc, created_at desc`,
  );

export async function toggleInCart(id: number) {
  await q(
    "update shopping_items set in_cart = not coalesce(in_cart, false) where id=$1",
    [id],
  );
}

export async function setShoppingItemStore(id: number, storeId: number | null) {
  await q("update shopping_items set store_id = $1 where id = $2", [storeId, id]);
}

export async function batchUpdateShoppingStores(assignments: { id: number; storeId: number }[]) {
  for (const a of assignments) {
    await q("update shopping_items set store_id = $1 where id = $2", [a.storeId, a.id]);
  }
}

export async function findStoreId(text: string): Promise<number | null> {
  const stores = await getStores();
  const t = text.toLowerCase();
  return stores.find((s) => t.includes(s.name.toLowerCase()))?.id ?? null;
}

export async function addShopping(name: string, opts: { storeId?: number | null; quantity?: string | null; by?: number | null } = {}) {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) return;
  const pretty = clean[0].toUpperCase() + clean.slice(1);
  const exists = await q("select 1 from shopping_items where lower(name)=lower($1) and not checked", [pretty]);
  if (exists.length) return;
  let storeId = opts.storeId ?? null;
  if (storeId == null) {
    const st = await q<{ store_id: number | null }>("select store_id from staples where lower(name)=lower($1)", [pretty]);
    storeId = st[0]?.store_id ?? null;
  }
  await q("insert into shopping_items (name, quantity, store_id, added_by, in_cart) values ($1,$2,$3,$4,false)", [
    pretty, opts.quantity ?? null, storeId, opts.by ?? null,
  ]);
}

export async function toggleShopping(id: number) {
  await q(
    "update shopping_items set checked = not checked, in_cart = false, checked_at = case when checked then null else now() end where id=$1",
    [id],
  );
}
export const deleteShopping = (id: number) => q("delete from shopping_items where id=$1", [id]);
export const clearChecked = () => q("delete from shopping_items where checked");

export async function checkShoppingItemByName(name: string): Promise<{ matched: boolean; item?: ShoppingItem }> {
  const items = await getShopping();
  const clean = name.trim().toLowerCase();
  const match = items.find((i) => !i.checked && (i.name.toLowerCase().includes(clean) || clean.includes(i.name.toLowerCase())));
  if (match) {
    await toggleShopping(match.id);
    return { matched: true, item: match };
  }
  return { matched: false };
}

// ── Tareas ────────────────────────────────────────────────
export const getOpenTasks = () =>
  q<Task>(
    `select id,title,assignee_id,due_date::text,recurrence,done from tasks
     where not done or done_at > now() - interval '12 hours'
     order by done, due_date nulls last, created_at`,
  );

export const getTasksWithHistory = () =>
  q<Task>(
    `select id, title, assignee_id, due_date::text, recurrence, done, done_at::text, created_at::text
     from tasks
     where not done or done_at >= current_date - interval '14 days'
     order by done, due_date nulls last, created_at desc`,
  );

export async function updateTaskAssignee(id: number, assigneeId: number | null) {
  await q("update tasks set assignee_id = $2 where id = $1", [id, assigneeId]);
}

export async function addTask(title: string, assigneeId: number | null, due: string | null, recurrence: Task["recurrence"] = null) {
  await q("insert into tasks (title, assignee_id, due_date, recurrence) values ($1,$2,$3,$4)", [
    title.trim(), assigneeId, due, recurrence,
  ]);
}

export async function toggleTask(id: number) {
  const [t] = await q<Task>("select id,title,assignee_id,due_date::text,recurrence,done from tasks where id=$1", [id]);
  if (!t) return;
  if (!t.done && t.recurrence) {
    // Recurrente: se marca hecha y se crea la siguiente ocurrencia
    const base = t.due_date ?? isoDate();
    const next = t.recurrence === "daily" ? addDays(base, 1) : t.recurrence === "weekly" ? addDays(base, 7) : addDays(base, 30);

    // Rotación automática entre adultos del hogar (inspirado en Donetick/Grocy)
    let nextAssignee = t.assignee_id;
    if (t.assignee_id) {
      const adults = await q<{ id: number }>("select id from members where role = 'adult' order by id");
      if (adults.length > 1) {
        const currentIdx = adults.findIndex((a) => a.id === t.assignee_id);
        if (currentIdx !== -1) {
          nextAssignee = adults[(currentIdx + 1) % adults.length].id;
        }
      }
    }

    await addTask(t.title, nextAssignee, next, t.recurrence);
  }
  await q("update tasks set done = not done, done_at = case when done then null else now() end where id=$1", [id]);
}
export const deleteTask = (id: number) => q("delete from tasks where id=$1", [id]);

export async function findTasksByQuery(query: string): Promise<Task[]> {
  return q<Task>(
    `select id,title,assignee_id,due_date::text,recurrence,done,done_at::text,created_at::text
     from tasks
     where title ilike $1
     order by done asc, due_date asc nulls last limit 10`,
    [`%${query.trim()}%`],
  );
}

export async function completeTaskByQuery(query: string): Promise<{ success: boolean; task?: Task }> {
  const matches = await findTasksByQuery(query);
  const pending = matches.find((t) => !t.done) || matches[0];
  if (!pending) return { success: false };
  if (!pending.done) {
    await toggleTask(pending.id);
  }
  return { success: true, task: pending };
}

export async function deleteTaskByQuery(query: string): Promise<{ success: boolean; task?: Task }> {
  const matches = await findTasksByQuery(query);
  if (matches.length === 0) return { success: false };
  const target = matches[0];
  await deleteTask(target.id);
  return { success: true, task: target };
}

// ── Agenda ────────────────────────────────────────────────
export const getEventsBetween = (fromIso: string, toIso: string) =>
  q<CalEvent>(
    `select id,title,starts_at::text,ends_at::text,all_day,member_id,location,source from events
     where starts_at >= ($1::date)::timestamp at time zone 'Europe/Madrid'
       and starts_at <  ($2::date)::timestamp at time zone 'Europe/Madrid'
     order by all_day desc, starts_at`,
    [fromIso, toIso],
  );

export async function addEvent(e: { title: string; date: string; time?: string | null; memberId?: number | null; location?: string | null }) {
  const allDay = !e.time;
  await q(
    `insert into events (title, starts_at, all_day, member_id, location)
     values ($1, ($2::date + coalesce($3::time, '00:00'))::timestamp at time zone 'Europe/Madrid', $4, $5, $6)`,
    [e.title, e.date, e.time || null, allDay, e.memberId ?? null, e.location ?? null],
  );
}

/** Inserta/actualiza eventos que llegan de n8n (Google Calendar / iCloud). */
export async function upsertExternalEvents(
  events: { source: string; external_id: string; title: string; starts_at: string; ends_at?: string | null; all_day?: boolean; member_id?: number | null; location?: string | null }[],
) {
  for (const e of events) {
    await q(
      `insert into events (source, external_id, title, starts_at, ends_at, all_day, member_id, location)
       values ($1,$2,$3,$4,$5,$6,$7,$8)
       on conflict (external_id) do update set title=excluded.title, starts_at=excluded.starts_at,
         ends_at=excluded.ends_at, all_day=excluded.all_day, member_id=excluded.member_id, location=excluded.location`,
      [e.source, e.external_id, e.title, e.starts_at, e.ends_at ?? null, e.all_day ?? false, e.member_id ?? null, e.location ?? null],
    );
  }
}
export const deleteEvent = (id: number) => q("delete from events where id=$1 and source='manual'", [id]);

export async function findEventsByQuery(query: string, fromDate?: string): Promise<CalEvent[]> {
  const cleanQ = query.trim();
  const dateConstraint = fromDate ? "and starts_at >= ($2::date)::timestamp at time zone 'Europe/Madrid'" : "";
  const params: any[] = [`%${cleanQ}%`];
  if (fromDate) params.push(fromDate);
  return q<CalEvent>(
    `select id,title,starts_at::text,ends_at::text,all_day,member_id,location,source from events
     where title ilike $1 ${dateConstraint}
     order by starts_at asc limit 10`,
    params,
  );
}

export async function updateEvent(
  id: number,
  fields: {
    title?: string;
    date?: string;
    time?: string | null;
    memberId?: number | null;
    location?: string | null;
  },
): Promise<boolean> {
  const updates: string[] = [];
  const values: any[] = [];
  let idx = 1;

  if (fields.title !== undefined) {
    updates.push(`title = $${idx++}`);
    values.push(fields.title);
  }
  if (fields.date !== undefined) {
    const timeVal = fields.time !== undefined ? fields.time : null;
    updates.push(`starts_at = ($${idx++}::date + coalesce($${idx++}::time, '00:00'))::timestamp at time zone 'Europe/Madrid'`);
    values.push(fields.date, timeVal);
    updates.push(`all_day = $${idx++}`);
    values.push(!timeVal);
  } else if (fields.time !== undefined) {
    updates.push(`starts_at = (starts_at::date + coalesce($${idx++}::time, '00:00'))::timestamp at time zone 'Europe/Madrid'`);
    values.push(fields.time);
    updates.push(`all_day = $${idx++}`);
    values.push(!fields.time);
  }

  if (fields.memberId !== undefined) {
    updates.push(`member_id = $${idx++}`);
    values.push(fields.memberId);
  }
  if (fields.location !== undefined) {
    updates.push(`location = $${idx++}`);
    values.push(fields.location);
  }

  if (updates.length === 0) return false;
  values.push(id);
  await q(`update events set ${updates.join(", ")} where id = $${idx}`, values);
  return true;
}

// ── Cole ──────────────────────────────────────────────────
export async function getSchoolRun(date: string): Promise<SchoolRun | null> {
  const [o] = await q<SchoolRun>("select dropoff_id,pickup_noon_id,pickup_id,note from school_run_overrides where date=$1", [date]);
  if (o) return o;
  const wd = weekday(date);
  if (wd > 5) return null;
  const [d] = await q<SchoolRun>("select dropoff_id,pickup_noon_id,pickup_id,null as note from school_run_defaults where weekday=$1", [wd]);
  return d ?? null;
}
export async function setSchoolRunOverride(
  date: string,
  dropoff: number | null,
  pickup: number | null,
  note: string | null,
  pickupNoon: number | null = null,
) {
  await q(
    `insert into school_run_overrides (date,dropoff_id,pickup_id,note,pickup_noon_id) values ($1,$2,$3,$4,$5)
     on conflict (date) do update set dropoff_id=excluded.dropoff_id, pickup_id=excluded.pickup_id, note=excluded.note, pickup_noon_id=excluded.pickup_noon_id`,
    [date, dropoff, pickup, note, pickupNoon],
  );
}
export const getSchoolRunDefaults = () =>
  q<{ weekday: number; dropoff_id: number | null; pickup_noon_id: number | null; pickup_id: number | null }>("select * from school_run_defaults order by weekday");
export async function setSchoolRunDefault(wd: number, dropoff: number | null, pickup: number | null, pickupNoon: number | null = null) {
  await q(
    `insert into school_run_defaults (weekday,dropoff_id,pickup_id,pickup_noon_id) values ($1,$2,$3,$4)
     on conflict (weekday) do update set dropoff_id=excluded.dropoff_id, pickup_id=excluded.pickup_id, pickup_noon_id=excluded.pickup_noon_id`,
    [wd, dropoff, pickup, pickupNoon],
  );
}

export async function getSchoolMenu(date: string): Promise<{ lunch: string; dinner_recommendation: string | null } | null> {
  const [r] = await q<{ lunch: string; dinner_recommendation: string | null }>(
    "select lunch, dinner_recommendation from school_menu where date=$1",
    [date],
  );
  return r ?? null;
}
export const getSchoolMenuRange = (from: string, to: string) =>
  q<{ date: string; lunch: string; dinner_recommendation: string | null }>(
    "select date::text, lunch, dinner_recommendation from school_menu where date between $1 and $2 order by date",
    [from, to],
  );
export async function setSchoolMenu(date: string, lunch: string, dinnerRec: string | null = null) {
  await q(
    `insert into school_menu (date,lunch,dinner_recommendation) values ($1,$2,$3)
     on conflict (date) do update set lunch=excluded.lunch, dinner_recommendation=coalesce(excluded.dinner_recommendation, school_menu.dinner_recommendation)`,
    [date, lunch, dinnerRec],
  );
}

// ── Salud ─────────────────────────────────────────────────
export const getHealthUpcoming = (days = 45) =>
  q<HealthItem>(
    `select id,member_id,kind,title,due_date::text,notes,done from health_items
     where not done and (due_date is null or due_date <= current_date + $1::int)
     order by due_date nulls last`,
    [days],
  );
export async function addHealth(memberId: number, kind: string, title: string, due: string | null, notes: string | null) {
  await q("insert into health_items (member_id,kind,title,due_date,notes) values ($1,$2,$3,$4,$5)", [memberId, kind, title, due, notes]);
}
export const completeHealth = (id: number) => q("update health_items set done=true where id=$1", [id]);

// ── Cenas ─────────────────────────────────────────────────
export const getDinnerPlans = (date: string) =>
  q<DinnerPlan>("select option,title,description,chosen from dinner_plans where date=$1 order by option", [date]);
export async function saveDinnerPlans(date: string, plans: { option: string; title: string; description: string }[]) {
  for (const p of plans) {
    await q(
      `insert into dinner_plans (date,option,title,description) values ($1,$2,$3,$4)
       on conflict (date,option) do update set title=excluded.title, description=excluded.description, chosen=false`,
      [date, p.option, p.title, p.description],
    );
  }
}
export async function chooseDinner(date: string, option: string) {
  await q("update dinner_plans set chosen = (option=$2) where date=$1", [date, option]);
}
export const getRecentDinners = (days = 10) =>
  q<{ title: string }>(
    "select title from dinner_plans where chosen and date >= current_date - $1::int order by date desc",
    [days],
  );

// ── Briefings ─────────────────────────────────────────────
export const getLatestBriefing = () =>
  q<{ kind: string; for_date: string; content: string; created_at: string }>(
    "select kind, for_date::text, content, created_at::text from briefings order by created_at desc limit 1",
  ).then((r) => r[0] ?? null);
export async function saveBriefing(kind: "evening" | "morning", forDate: string, content: string) {
  await q("insert into briefings (kind, for_date, content) values ($1,$2,$3)", [kind, forDate, content]);
}

// ── Ajustes ───────────────────────────────────────────────
export async function getSetting(key: string) {
  const [r] = await q<{ value: string }>("select value from settings where key=$1", [key]);
  return r?.value ?? null;
}
export async function setSetting(key: string, value: string) {
  await q("insert into settings (key,value) values ($1,$2) on conflict (key) do update set value=excluded.value", [key, value]);
}

// ── Tickets, Gastos, Perecederos y Comparador de Precios ──
export type Receipt = {
  id: number;
  store_id: number | null;
  company_name?: string | null;
  store_name?: string;
  store_color?: string;
  date: string;
  total_amount: number;
  photo_url: string | null;
  raw_text: string | null;
  items_count?: number;
  items_summary?: string | null;
};

export type ReceiptItem = {
  id: number;
  receipt_id: number;
  name: string;
  quantity: string | null;
  unit_price: number | null;
  total_price: number;
  category: string;
  is_perishable: boolean;
  expiry_date: string | null;
  consumed: boolean;
};

export type PerishableAlert = {
  id: number;
  name: string;
  expiry_date: string;
  days_left: number;
  category: string;
  store_name: string;
  total_price: number;
  receipt_id: number;
};

export type PriceComparison = {
  item_name: string;
  prices: { store_name: string; store_color: string; price: number; date: string }[];
  best_store: string;
  best_price: number;
  max_price: number;
  savings_percent: number;
};

export type HabitInsight = {
  item_name: string;
  category: string;
  purchase_count: number;
  avg_days_between: number;
  last_purchase_date: string;
  estimated_next_purchase: string;
  days_until_needed: number;
  status: "ok" | "soon" | "overdue";
};

export async function getReceipts(limit = 50): Promise<Receipt[]> {
  return q<Receipt>(
    `select r.id, r.store_id, r.company_name, coalesce(r.company_name, s.name, 'Comercio') as store_name, s.color as store_color,
            r.date::text, r.total_amount::float as total_amount, r.photo_url, r.raw_text,
            (select count(*) from receipt_items ri where ri.receipt_id = r.id)::int as items_count,
            (select string_agg(ri.name, ', ') from (select name from receipt_items where receipt_id = r.id limit 3) ri) as items_summary
     from receipts r
     left join stores s on s.id = r.store_id
     order by r.date desc, r.created_at desc
     limit $1`,
    [limit],
  );
}

export async function deleteReceipt(id: number): Promise<void> {
  await q("delete from receipt_items where receipt_id = $1", [id]);
  await q("delete from receipts where id = $1", [id]);
}

export async function getReceiptItems(receiptId: number): Promise<ReceiptItem[]> {
  return q<ReceiptItem>(
    `select id, receipt_id, name, quantity, unit_price::float, total_price::float,
            category, is_perishable, expiry_date::text, consumed
     from receipt_items
     where receipt_id = $1
     order by is_perishable desc, name`,
    [receiptId],
  );
}

export async function getExpiringPerishables(daysAhead = 7): Promise<PerishableAlert[]> {
  const items = await q<{
    id: number;
    name: string;
    expiry_date: string;
    category: string;
    store_name: string | null;
    total_price: number;
    receipt_id: number;
    days_left: number;
  }>(
    `select ri.id, ri.name, ri.expiry_date::text, ri.category, coalesce(s.name, 'Supermercado') as store_name,
            ri.total_price::float as total_price, ri.receipt_id,
            (ri.expiry_date - current_date)::int as days_left
     from receipt_items ri
     join receipts r on r.id = ri.receipt_id
     left join stores s on s.id = r.store_id
     where ri.is_perishable = true
       and ri.consumed = false
       and ri.expiry_date is not null
       and ri.expiry_date <= current_date + $1::int
     order by ri.expiry_date asc, ri.name asc`,
    [daysAhead],
  );

  return items.map((i) => ({
    ...i,
    store_name: i.store_name || "Supermercado",
  }));
}

export async function markItemConsumed(id: number) {
  await q("update receipt_items set consumed = true where id = $1", [id]);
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

export async function getCurrentMonthReceiptItems(): Promise<ReceiptItemMonthly[]> {
  return q<ReceiptItemMonthly>(
    `select ri.id, ri.receipt_id, ri.name, ri.quantity, ri.unit_price::float as unit_price,
            ri.total_price::float as total_price, ri.category,
            coalesce(s.name, 'Supermercado') as store_name, r.date::text as date
     from receipt_items ri
     join receipts r on r.id = ri.receipt_id
     left join stores s on s.id = r.store_id
     where r.date >= date_trunc('month', current_date)
     order by ri.total_price desc, ri.name asc`,
  );
}

export async function updateReceiptItemCategory(itemId: number, newCategory: string) {
  await q("update receipt_items set category = $1 where id = $2", [newCategory.trim(), itemId]);
  return getMonthlyExpenses();
}

export type MonthlyExpenses = {
  current_month_total: number;
  last_month_total: number;
  receipts_total: number;
  utilities_total: number;
  insurances_total: number;
  recurring_total: number;
  current_month_income: number;
  last_month_income: number;
  net_savings: number;
  savings_rate: number;
  by_store: { store_name: string; color: string; total: number; count: number }[];
  by_category: { category: string; total: number; percentage: number }[];
  items?: ReceiptItemMonthly[];
};

export interface MonthlyIncome {
  id: number;
  month: string; // 'YYYY-MM'
  source: string;
  amount: number;
  member_id?: number | null;
  is_recurring: boolean;
  notes?: string | null;
  created_at?: string;
  member_name?: string | null;
}

export interface MonthlyEvolutionItem {
  month: string; // 'YYYY-MM'
  label: string; // 'Nov 2026'
  income: number;
  expenses: number;
  savings: number;
  savings_rate: number;
  receipts_total?: number;
  utilities_total?: number;
  insurances_total?: number;
  recurring_total?: number;
}

export function getCurrentMonthStr(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? String(new Date().getFullYear());
  const m = parts.find((p) => p.type === "month")?.value ?? String(new Date().getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function shiftMonthStr(monthStr: string, deltaMonths: number): string {
  const [y, m] = monthStr.split("-").map(Number);
  const d = new Date(y, m - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function computeMonthIncomeFromList(targetMonth: string, allIncomes: MonthlyIncome[]): number {
  const directIncomes = allIncomes.filter((i) => i.month === targetMonth);
  if (directIncomes.length > 0) {
    return Number(directIncomes.reduce((acc, i) => acc + (i.amount || 0), 0).toFixed(2));
  }
  // Si no hay ingresos específicos este mes, arrastrar ingresos recurrentes del mes previo más reciente
  const priorRecurring = allIncomes.filter((i) => i.is_recurring && i.month <= targetMonth);
  if (priorRecurring.length > 0) {
    const latestMonth = priorRecurring.reduce((max, i) => (i.month > max ? i.month : max), "");
    const latestRecurring = priorRecurring.filter((i) => i.month === latestMonth);
    return Number(latestRecurring.reduce((acc, i) => acc + (i.amount || 0), 0).toFixed(2));
  }
  return 0;
}

function computeRecurringMonthlyCost(rec: { amount: number; frequency: string }): number {
  const amt = rec.amount || 0;
  switch (rec.frequency) {
    case "mensual":
      return amt;
    case "2_plazos": // 2 mensualidades / semestral
      return Number(((amt * 2) / 12).toFixed(2));
    case "3_plazos": // 3 mensualidades / cuatrimestral
      return Number(((amt * 3) / 12).toFixed(2));
    case "trimestral": // 4 cuotas al año
      return Number(((amt * 4) / 12).toFixed(2));
    case "anual":
      return Number((amt / 12).toFixed(2));
    default:
      return amt;
  }
}

function isRecurringActiveInMonth(rec: { start_month: string; end_month?: string | null }, monthStr: string): boolean {
  if (!rec.start_month) return true;
  if (monthStr < rec.start_month) return false;
  if (rec.end_month && monthStr > rec.end_month) return false;
  return true;
}

/**
 * Calcula el importe real cobrado de una póliza en un mes concreto ('YYYY-MM')
 * según su frecuencia de pago y mes de renovación/inicio (sin prorratear en 12 meses).
 */
export function computeInsuranceCostInMonth(
  ins: { annual_cost: number; payment_frequency: string | null; renewal_date: string },
  targetMonth: string,
): { cost: number; installmentIndex?: number; installmentsCount?: number } {
  const annual = Number(ins.annual_cost || 0);
  if (annual <= 0) return { cost: 0 };

  const freq = (ins.payment_frequency || "anual").toLowerCase();
  if (freq === "mensual") {
    return { cost: Number((annual / 12).toFixed(2)), installmentsCount: 12 };
  }

  const renewalMonth = Number((ins.renewal_date || "").slice(5, 7));
  const targetM = Number((targetMonth || "").slice(5, 7));
  if (!renewalMonth || !targetM || renewalMonth < 1 || renewalMonth > 12 || targetM < 1 || targetM > 12) {
    return { cost: 0 };
  }

  const diff = (targetM - renewalMonth + 12) % 12;

  if (freq === "3_plazos") {
    if (diff < 3) {
      return { cost: Number((annual / 3).toFixed(2)), installmentIndex: diff + 1, installmentsCount: 3 };
    }
    return { cost: 0, installmentsCount: 3 };
  }

  if (freq === "2_plazos" || freq === "semestral") {
    if (diff === 0 || diff === 6) {
      return { cost: Number((annual / 2).toFixed(2)), installmentIndex: diff === 0 ? 1 : 2, installmentsCount: 2 };
    }
    return { cost: 0, installmentsCount: 2 };
  }

  if (freq === "trimestral") {
    if (diff % 3 === 0) {
      return { cost: Number((annual / 4).toFixed(2)), installmentIndex: diff / 3 + 1, installmentsCount: 4 };
    }
    return { cost: 0, installmentsCount: 4 };
  }

  // "anual" (pago único en el mes de renovación)
  if (diff === 0) {
    return { cost: Number(annual.toFixed(2)), installmentIndex: 1, installmentsCount: 1 };
  }
  return { cost: 0, installmentsCount: 1 };
}

export async function getMonthlyExpenses(targetMonth?: string): Promise<MonthlyExpenses> {
  const currentMonthStr = targetMonth && /^\d{4}-\d{2}$/.test(targetMonth) ? targetMonth : getCurrentMonthStr();
  const lastMonthStr = shiftMonthStr(currentMonthStr, -1);
  const nextMonthStr = shiftMonthStr(currentMonthStr, 1);
  const monthStart = `${currentMonthStr}-01`;
  const nextMonthStart = `${nextMonthStr}-01`;
  const prevMonthStart = `${lastMonthStr}-01`;

  // 1. Comercios de tickets del mes seleccionado
  const storeRows = await q<{ store_name: string; color: string; total: number; count: number }>(
    `select coalesce(r.company_name, s.name, 'Otros') as store_name, coalesce(s.color, '#64748b') as color,
            sum(r.total_amount)::float as total, count(r.id)::int as count
     from receipts r
     left join stores s on s.id = r.store_id
     where r.date >= $1::date and r.date < $2::date
     group by coalesce(r.company_name, s.name, 'Otros'), s.color
     order by total desc`,
    [monthStart, nextMonthStart],
  );

  // 2. Categorías de artículos de tickets del mes seleccionado
  const categoryRows = await q<{ category: string; total: number }>(
    `select ri.category, sum(ri.total_price)::float as total
     from receipt_items ri
     join receipts r on r.id = ri.receipt_id
     where r.date >= $1::date and r.date < $2::date
     group by ri.category
     order by total desc`,
    [monthStart, nextMonthStart],
  );

  // 3. Totales de tickets del mes seleccionado y mes anterior
  const [currentReceiptsRow] = await q<{ total: number }>(
    "select coalesce(sum(total_amount), 0)::float as total from receipts where date >= $1::date and date < $2::date",
    [monthStart, nextMonthStart],
  );

  const [lastReceiptsRow] = await q<{ total: number }>(
    `select coalesce(sum(total_amount), 0)::float as total from receipts
     where date >= $1::date and date < $2::date`,
    [prevMonthStart, monthStart],
  );

  // 4. Suministros (utility_bills) del mes seleccionado y mes anterior
  const currentBills = await q<{ id: number; service: string; provider: string | null; amount: number; billing_month: string; issue_date: string; notes: string | null }>(
    `select id, service, provider, amount::float as amount, billing_month, issue_date::text, notes
     from utility_bills
     where billing_month = $1
        or (billing_month is null and issue_date >= $2::date and issue_date < $3::date)
     order by amount desc`,
    [currentMonthStr, monthStart, nextMonthStart],
  );

  const [lastBillsRow] = await q<{ total: number }>(
    `select coalesce(sum(amount), 0)::float as total
     from utility_bills
     where billing_month = $1
        or (billing_month is null and issue_date >= $2::date and issue_date < $3::date)`,
    [lastMonthStr, prevMonthStart, monthStart],
  );

  // 5. Pólizas de seguros activas (family_insurances, vigentes desde Nov 2026)
  const activeInsurancesRaw = await q<{ id: number; title: string; category: string; provider: string | null; annual_cost: number; payment_frequency: string | null; renewal_date: string; notes: string | null }>(
    `select id, title, category, provider, annual_cost::float as annual_cost, payment_frequency, renewal_date::text, notes
     from family_insurances
     where active = true
     order by annual_cost desc`
  );
  const activeInsurances = currentMonthStr >= "2026-11" ? activeInsurancesRaw : [];
  const lastInsurances = lastMonthStr >= "2026-11" ? activeInsurancesRaw : [];

  // 6. Gastos Periódicos y Recurrentes (Hipoteca, Inversiones, Suscripciones...)
  const recurringRows = await q<{
    id: number;
    title: string;
    category: string;
    provider: string | null;
    amount: number;
    frequency: string;
    start_month: string;
    end_month: string | null;
    day_of_month: number | null;
    notes: string | null;
  }>(
    `select id, title, category, provider, amount::float as amount, frequency, start_month, end_month, day_of_month, notes
     from recurring_expenses
     where active = true
     order by amount desc`
  );

  // 7. Artículos de tickets del mes seleccionado
  const items = await q<ReceiptItemMonthly>(
    `select ri.id, ri.receipt_id, ri.name, ri.quantity, ri.unit_price::float as unit_price,
            ri.total_price::float as total_price, ri.category,
            coalesce(r.company_name, s.name, 'Supermercado') as store_name, r.date::text as date
     from receipt_items ri
     join receipts r on r.id = ri.receipt_id
     left join stores s on s.id = r.store_id
     where r.date >= $1::date and r.date < $2::date
     order by ri.total_price desc, ri.name asc`,
    [monthStart, nextMonthStart],
  );

  const activeCurrentRecurring = recurringRows.filter((r) => isRecurringActiveInMonth(r, currentMonthStr));
  const activeLastRecurring = recurringRows.filter((r) => isRecurringActiveInMonth(r, lastMonthStr));

  const receiptsTotal = Number((currentReceiptsRow?.total ?? 0).toFixed(2));
  const utilitiesTotal = Number(currentBills.reduce((acc, b) => acc + (b.amount || 0), 0).toFixed(2));
  const insurancesTotal = Number(
    activeInsurances
      .reduce((acc, ins) => acc + computeInsuranceCostInMonth(ins, currentMonthStr).cost, 0)
      .toFixed(2),
  );
  const recurringTotal = Number(activeCurrentRecurring.reduce((acc, r) => acc + computeRecurringMonthlyCost(r), 0).toFixed(2));

  const currentTotal = Number((receiptsTotal + utilitiesTotal + insurancesTotal + recurringTotal).toFixed(2));

  const lastReceiptsTotal = Number((lastReceiptsRow?.total ?? 0).toFixed(2));
  const lastUtilitiesTotal = Number((lastBillsRow?.total ?? 0).toFixed(2));
  const lastInsurancesTotal = Number(
    lastInsurances
      .reduce((acc, ins) => acc + computeInsuranceCostInMonth(ins, lastMonthStr).cost, 0)
      .toFixed(2),
  );
  const lastRecurringTotal = Number(activeLastRecurring.reduce((acc, r) => acc + computeRecurringMonthlyCost(r), 0).toFixed(2));
  const lastTotal = Number((lastReceiptsTotal + lastUtilitiesTotal + lastInsurancesTotal + lastRecurringTotal).toFixed(2));

  // Mapa de categorías integrado (Alimentación + Suministros + Pólizas + Recurrentes)
  const categoryMap = new Map<string, number>();

  for (const c of categoryRows) {
    categoryMap.set(c.category, (categoryMap.get(c.category) ?? 0) + c.total);
  }

  const serviceLabels: Record<string, string> = {
    luz: "Suministros: Luz",
    gas: "Suministros: Gas",
    agua: "Suministros: Agua",
    internet: "Suministros: Internet",
    telefono: "Suministros: Teléfono",
    otro: "Suministros: Otros",
  };

  for (const b of currentBills) {
    const srv = (b.service || "otro").toLowerCase();
    const catName = serviceLabels[srv] || `Suministros: ${b.service}`;
    categoryMap.set(catName, (categoryMap.get(catName) ?? 0) + b.amount);

    items.push({
      id: -(b.id + 10000),
      receipt_id: 0,
      name: `Factura ${b.service.toUpperCase()}${b.provider ? ` (${b.provider})` : ""}${b.notes ? ` · ${b.notes}` : ""}`,
      quantity: "1 mes",
      unit_price: b.amount,
      total_price: b.amount,
      category: catName,
      store_name: b.provider || "Suministros",
      date: b.issue_date || `${b.billing_month}-01`,
    });
  }

  const insLabels: Record<string, string> = {
    hogar: "Seguros: Hogar",
    coche: "Seguros: Coche",
    salud: "Seguros: Salud",
    vida: "Seguros: Vida",
    decesos: "Seguros: Decesos",
  };

  for (const ins of activeInsurances) {
    const { cost: monthlyCost, installmentIndex, installmentsCount } = computeInsuranceCostInMonth(ins, currentMonthStr);
    if (monthlyCost <= 0) continue;

    const rawCat = (ins.category || "general").toLowerCase();
    const catName = insLabels[rawCat] || `Seguros: ${ins.category}`;
    categoryMap.set(catName, (categoryMap.get(catName) ?? 0) + monthlyCost);

    let freqLabel = "Cuota mensual";
    if (ins.payment_frequency === "2_plazos" || ins.payment_frequency === "semestral") {
      freqLabel = `Plazo ${installmentIndex ?? 1}/${installmentsCount ?? 2} (${monthlyCost.toFixed(2)} €)`;
    } else if (ins.payment_frequency === "3_plazos") {
      freqLabel = `Plazo ${installmentIndex ?? 1}/3 (${monthlyCost.toFixed(2)} €)`;
    } else if (ins.payment_frequency === "trimestral") {
      freqLabel = `Trimestre ${installmentIndex ?? 1}/4 (${monthlyCost.toFixed(2)} €)`;
    } else if (ins.payment_frequency === "anual") {
      freqLabel = `Pago anual (${monthlyCost.toFixed(2)} €)`;
    }

    items.push({
      id: -(ins.id + 20000),
      receipt_id: 0,
      name: `${ins.title}${ins.provider ? ` (${ins.provider})` : ""}${ins.notes ? ` · ${ins.notes}` : ""}`,
      quantity: freqLabel,
      unit_price: monthlyCost,
      total_price: monthlyCost,
      category: catName,
      store_name: ins.provider || "Aseguradora",
      date: ins.renewal_date,
    });
  }

  // Integrar gastos recurrentes en categorías e items
  for (const rec of activeCurrentRecurring) {
    const mCost = computeRecurringMonthlyCost(rec);
    categoryMap.set(rec.category, (categoryMap.get(rec.category) ?? 0) + mCost);

    let recFreqLabel = "Gasto mensual";
    if (rec.frequency === "2_plazos") {
      recFreqLabel = `2 mensualidades (${rec.amount.toFixed(2)} €/cuota)`;
    } else if (rec.frequency === "3_plazos") {
      recFreqLabel = `3 mensualidades (${rec.amount.toFixed(2)} €/cuota)`;
    } else if (rec.frequency === "trimestral") {
      recFreqLabel = `Trimestral (${rec.amount.toFixed(2)} €/cuota)`;
    } else if (rec.frequency === "anual") {
      recFreqLabel = `Anual (${rec.amount.toFixed(2)} €/año)`;
    }

    items.push({
      id: -(rec.id + 30000),
      receipt_id: 0,
      name: `${rec.title}${rec.provider ? ` (${rec.provider})` : ""}${rec.notes ? ` · ${rec.notes}` : ""}`,
      quantity: recFreqLabel,
      unit_price: mCost,
      total_price: mCost,
      category: rec.category,
      store_name: rec.provider || "Gasto Periódico",
      date: `${currentMonthStr}-${String(rec.day_of_month || 1).padStart(2, "0")}`,
    });
  }

  const categoriesWithPercent = Array.from(categoryMap.entries())
    .map(([category, total]) => ({
      category,
      total: Number(total.toFixed(2)),
      percentage: currentTotal > 0 ? Math.round((total / currentTotal) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total);

  // Mapa de comercios / proveedores integrado
  const storeMap = new Map<string, { store_name: string; color: string; total: number; count: number }>();

  for (const st of storeRows) {
    storeMap.set(st.store_name, { ...st });
  }

  for (const b of currentBills) {
    const provName = b.provider || (b.service === "luz" || b.service === "gas" ? "Naturgy" : "Suministros");
    const existing = storeMap.get(provName);
    if (existing) {
      existing.total = Number((existing.total + b.amount).toFixed(2));
      existing.count += 1;
    } else {
      storeMap.set(provName, {
        store_name: provName,
        color: b.service === "luz" ? "#ff9f0a" : b.service === "gas" ? "#ff453a" : b.service === "agua" ? "#0a84ff" : "#5e5ce6",
        total: Number(b.amount.toFixed(2)),
        count: 1,
      });
    }
  }

  for (const ins of activeInsurances) {
    const monthlyCost = computeInsuranceCostInMonth(ins, currentMonthStr).cost;
    if (monthlyCost <= 0) continue;
    const provName = ins.provider || "Aseguradora";
    const existing = storeMap.get(provName);
    if (existing) {
      existing.total = Number((existing.total + monthlyCost).toFixed(2));
      existing.count += 1;
    } else {
      storeMap.set(provName, {
        store_name: provName,
        color: "#30d158",
        total: monthlyCost,
        count: 1,
      });
    }
  }

  for (const rec of activeCurrentRecurring) {
    const provName = rec.provider || (rec.title ? rec.title.slice(0, 30) : "Gasto Periódico");
    const mCost = computeRecurringMonthlyCost(rec);
    const existing = storeMap.get(provName);
    if (existing) {
      existing.total = Number((existing.total + mCost).toFixed(2));
      existing.count += 1;
    } else {
      storeMap.set(provName, {
        store_name: provName,
        color: "#5e5ce6",
        total: mCost,
        count: 1,
      });
    }
  }

  const byStore = Array.from(storeMap.values()).sort((a, b) => b.total - a.total);

  // 8. Incomes para balance financiero y tasa de ahorro
  const allIncomes = await q<MonthlyIncome>(
    `select mi.id, mi.month, mi.source, mi.amount::float as amount, mi.member_id, mi.is_recurring, mi.notes, mi.created_at::text,
            m.name as member_name
     from monthly_incomes mi
     left join members m on m.id = mi.member_id
     order by mi.month desc, mi.amount desc`
  );

  const currentIncome = computeMonthIncomeFromList(currentMonthStr, allIncomes);
  const lastIncome = computeMonthIncomeFromList(lastMonthStr, allIncomes);
  const netSavings = Number((currentIncome - currentTotal).toFixed(2));
  const savingsRate = currentIncome > 0 ? Number(((netSavings / currentIncome) * 100).toFixed(1)) : 0;

  return {
    current_month_total: currentTotal,
    last_month_total: lastTotal,
    receipts_total: receiptsTotal,
    utilities_total: utilitiesTotal,
    insurances_total: insurancesTotal,
    recurring_total: recurringTotal,
    current_month_income: currentIncome,
    last_month_income: lastIncome,
    net_savings: netSavings,
    savings_rate: savingsRate,
    by_store: byStore,
    by_category: categoriesWithPercent,
    items,
  };
}

/**
 * Normaliza nombres de productos quitando marcas comunes, acentos y unidades
 * para comparación semántica y limpieza.
 */
export function cleanProductName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(hacendado|carrefour|crf|lidl|aldi|dia|alcampo|auchan|milbona|leclerc|bio|pack|extra|clasica|entera|desnatada|fresca|1l|6x1l|1kg|500g|kg|g|ud|uds)\b/gi, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Normaliza un producto a su denominación canónica española para comparar
 * precios equivalentes entre diferentes cadenas de supermercados (Mercadona, Carrefour, Lidl, Dia, etc.)
 * y evitar duplicar entradas en la despensa.
 */
export function normalizeItemCanonical(name: string): string {
  if (!name) return "";
  const raw = name.trim();
  if (!raw) return "";

  const norm = raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  // 1. Clara de huevo líquida
  if (norm.includes("clara") && (norm.includes("liquida") || norm.includes("pasteu") || norm.includes("huevo"))) {
    return "Clara de huevo líquida";
  }

  // 2. Snack de queso
  if (norm.includes("snack") && norm.includes("queso")) {
    return "Snack de queso";
  }

  // 3. Plátano / Banana
  if (/\b(platano|platanos|banana|bananas)\b/.test(norm)) {
    return "Plátano";
  }

  // 4. Manzana
  if (/\b(manzana|manzanas)\b/.test(norm)) {
    return "Manzana";
  }

  // 5. Huevos
  if (/\b(huevo|huevos)\b/.test(norm)) {
    return "Huevos";
  }

  // 6. Leche (entera, semidesnatada, desnatada)
  if (/\bleche\b/.test(norm)) {
    if (/\b(semi|semidesnatada)\b/.test(norm)) return "Leche semidesnatada";
    if (/\bdesnatada\b/.test(norm)) return "Leche desnatada";
    if (/\bentera\b/.test(norm)) return "Leche entera";
    return "Leche entera";
  }

  // 7. Pan de molde / Pan
  if (norm.includes("pan") && norm.includes("molde")) {
    return "Pan de molde";
  }
  if (/\b(barra|baguette|pistola|chapata)\s*(de\s*)?pan\b/.test(norm) || /\bbarra\b/.test(norm)) {
    return "Barra de pan";
  }
  if (/\bpan\b/.test(norm) && !norm.includes("rallado")) {
    return "Pan";
  }

  // 8. Pollo / Pechuga de pollo
  if (norm.includes("pechuga") && norm.includes("pollo")) {
    return "Pechuga de pollo";
  }
  if (norm.includes("pechuga")) {
    return "Pechuga de pollo";
  }
  if (/\bpollo\b/.test(norm)) {
    return "Pollo";
  }

  // 9. Arroz
  if (/\barroz\b/.test(norm)) {
    return "Arroz";
  }

  // 10. Aceite (oliva virgen extra, oliva, girasol)
  if (norm.includes("aceite") || norm.includes("aove")) {
    if (norm.includes("virgen extra") || norm.includes("aove")) return "Aceite de oliva virgen extra";
    if (norm.includes("oliva")) return "Aceite de oliva";
    if (norm.includes("girasol")) return "Aceite de girasol";
    return "Aceite de oliva";
  }

  // 11. Queso
  if (norm.includes("queso")) {
    if (norm.includes("rallado")) return "Queso rallado";
    if (norm.includes("fresco") || norm.includes("burgos")) return "Queso fresco";
    if (norm.includes("curado") || norm.includes("semicurado") || norm.includes("viejo") || norm.includes("anejo") || norm.includes("añejo")) {
      return "Queso curado";
    }
    return "Queso";
  }

  // 12. Yogur
  if (norm.includes("yogur")) {
    if (norm.includes("natural") || norm.includes("griego")) return "Yogur natural";
    return "Yogur";
  }

  // 13. Tomate
  if (/\btomates?\b/.test(norm)) {
    if (norm.includes("frito")) return "Tomate frito";
    return "Tomate";
  }

  // 14. Patatas
  if (/\b(patatas?|papas?)\b/.test(norm)) {
    return "Patatas";
  }

  // 15. Cebolla
  if (/\bcebollas?\b/.test(norm)) {
    return "Cebolla";
  }

  // 16. Zanahoria
  if (/\bzanahorias?\b/.test(norm)) {
    return "Zanahoria";
  }

  // 17. Lechuga
  if (/\b(lechugas?|cogollos?)\b/.test(norm)) {
    return "Lechuga";
  }

  // 18. Naranja
  if (/\bnaranjas?\b/.test(norm)) {
    return "Naranja";
  }

  // 19. Limón
  if (/\b(limon|limones)\b/.test(norm)) {
    return "Limón";
  }

  // 20. Fresas
  if (/\b(fresas?|fresones?)\b/.test(norm)) {
    return "Fresas";
  }

  // 21. Aguacate
  if (/\baguacates?\b/.test(norm)) {
    return "Aguacate";
  }

  // 22. Pasta
  if (/\b(macarrones|espaguetis?|pasta)\b/.test(norm)) {
    return "Pasta";
  }

  // 23. Pescado común
  if (/\b(salmon|salmones)\b/.test(norm)) return "Salmón";
  if (/\bmerluza\b/.test(norm)) return "Merluza";
  if (/\b(atun|atunes)\b/.test(norm)) return "Atún";

  // 24. Café, Azúcar, Mantequilla
  if (/\b(cafe|cafes)\b/.test(norm)) return "Café";
  if (/\bazucar\b/.test(norm)) return "Azúcar";
  if (/\bmantequilla\b/.test(norm)) return "Mantequilla";

  // Limpieza genérica de marcas, pesos, unidades y formato
  let cleaned = raw
    .replace(/\b(hacendado|carrefour|crf|lidl|milbona|aldi|dia|alcampo|auchan|el pozo|danone|pascual|asturiana)\b/gi, "")
    .replace(/\b\d+([.,]\d+)?\s*(kg|g|l|ml|cl|ud|uds|unidades|pack|piezas?)\b/gi, "")
    .replace(/\b\d+x\d+\b/gi, "")
    .replace(/\b(granel|fresco|fresca|extra|origen|seleccion|selección|calidad|promo)\b/gi, "")
    .replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) cleaned = raw;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Detecta si una línea corresponde a un descuento, promoción, cupón o importe negativo.
 */
export function isDiscountOrPromotion(name?: string | null, price?: number | null): boolean {
  if (price !== undefined && price !== null && price <= 0) return true;
  if (!name) return false;
  const n = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

  return (
    /\b(descuento|dto\.?|promocion|promo|cupon|cupón|bono|reembolso|ahorro|2a\s*unidad|segunda\s*unidad|vale\b)/i.test(n) ||
    /^-?\s*dto\b/i.test(n) ||
    n.startsWith("-")
  );
}

export async function getPriceComparisons(): Promise<PriceComparison[]> {
  const rows = await q<{ item_name: string; store_name: string; store_color: string; price: number; date: string }>(
    `select ph.item_name, s.name as store_name, coalesce(s.color, '#3b82f6') as store_color,
            ph.price::float as price, ph.date::text as date
     from price_history ph
     join stores s on s.id = ph.store_id
     where ph.date >= current_date - 60
     order by ph.date desc, ph.price asc`,
  );

  // Agrupar por producto canónico normalizado para comparar entre diferentes supermercados
  const map = new Map<string, { store_name: string; store_color: string; price: number; date: string }[]>();
  for (const r of rows) {
    const canonicalName = normalizeItemCanonical(r.item_name);
    if (!canonicalName) continue;

    const list = map.get(canonicalName) || [];
    // Mantener el precio más reciente por tienda
    if (!list.some((existing) => existing.store_name === r.store_name)) {
      list.push({
        store_name: r.store_name,
        store_color: r.store_color,
        price: r.price,
        date: r.date,
      });
    }
    map.set(canonicalName, list);
  }

  const result: PriceComparison[] = [];
  for (const [itemName, prices] of map.entries()) {
    if (prices.length >= 2) {
      const sorted = [...prices].sort((a, b) => a.price - b.price);
      const best = sorted[0];
      const max = sorted[sorted.length - 1];
      const savings = max.price > 0 ? Math.round(((max.price - best.price) / max.price) * 100) : 0;
      result.push({
        item_name: itemName,
        prices: sorted,
        best_store: best.store_name,
        best_price: best.price,
        max_price: max.price,
        savings_percent: savings,
      });
    }
  }

  return result.sort((a, b) => b.savings_percent - a.savings_percent);
}

export async function getShoppingHabits(): Promise<HabitInsight[]> {
  // Analizar compras frecuentes para estimar recurrencia (ej. Leche, Pañales, Huevos)
  const rows = await q<{
    name: string;
    category: string;
    count: number;
    last_date: string;
    first_date: string;
  }>(
    `select ri.name, ri.category, count(*)::int as count,
            max(r.date)::text as last_date, min(r.date)::text as first_date
     from receipt_items ri
     join receipts r on r.id = ri.receipt_id
     group by ri.name, ri.category
     having count(*) >= 2
     order by count desc
     limit 8`,
  );

  const today = isoDate();
  const todayDate = new Date(today);

  return rows.map((r) => {
    const first = new Date(r.first_date);
    const last = new Date(r.last_date);
    const daySpan = Math.max(1, Math.round((last.getTime() - first.getTime()) / (1000 * 60 * 60 * 24)));
    const avgDays = Math.max(2, Math.round(daySpan / (r.count - 1)));

    const nextDate = new Date(last);
    nextDate.setDate(nextDate.getDate() + avgDays);
    const estNext = nextDate.toISOString().slice(0, 10);
    const daysUntil = Math.round((nextDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));

    let status: HabitInsight["status"] = "ok";
    if (daysUntil <= 1) status = "overdue";
    else if (daysUntil <= 3) status = "soon";

    return {
      item_name: r.name,
      category: r.category,
      purchase_count: r.count,
      avg_days_between: avgDays,
      last_purchase_date: r.last_date,
      estimated_next_purchase: estNext,
      days_until_needed: daysUntil,
      status,
    };
  });
}

const DYNAMIC_STORE_COLORS = [
  "#8b5cf6", // Purple
  "#f97316", // Orange
  "#ec4899", // Pink
  "#06b6d4", // Cyan
  "#14b8a6", // Teal
  "#84cc16", // Lime
  "#e11d48", // Rose
  "#6366f1", // Indigo
];

/**
 * Detecta si una compañía introducida en "Otros" tiene 3 o más tickets.
 * Si es así, crea automáticamente la nueva tienda y reasigna los tickets y su histórico.
 */
export async function checkAndPromoteCompanyStores(): Promise<string[]> {
  const otrosRows = await q<{ id: number }>("select id from stores where lower(name) = 'otros'");
  const otrosId = otrosRows[0]?.id;
  if (!otrosId) return [];

  const candidates = await q<{ company_name: string; count: number }>(
    `select company_name, count(*)::int as count
     from receipts
     where store_id = $1 and company_name is not null and trim(company_name) != ''
     group by company_name
     having count(*) >= 3`,
    [otrosId],
  );

  if (!candidates || candidates.length === 0) return [];

  const promoted: string[] = [];

  for (const cand of candidates) {
    const rawName = cand.company_name.trim();
    if (!rawName || rawName.toLowerCase() === "otros") continue;

    const storeName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
    const existing = await q<{ id: number }>("select id from stores where lower(name) = lower($1)", [storeName]);
    let storeId: number;

    if (existing.length > 0) {
      storeId = existing[0].id;
    } else {
      const colorIndex = Math.abs(
        storeName.split("").reduce((acc, char) => acc + char.charCodeAt(0), 0)
      ) % DYNAMIC_STORE_COLORS.length;
      const color = DYNAMIC_STORE_COLORS[colorIndex];

      const maxSortRes = await q<{ max_sort: number }>("select coalesce(max(sort), 5) as max_sort from stores where name != 'Otros'");
      const nextSort = (maxSortRes[0]?.max_sort ?? 5) + 1;

      const created = await q<{ id: number }>(
        `insert into stores (name, color, sort)
         values ($1, $2, $3)
         on conflict (name) do update set name = excluded.name
         returning id`,
        [storeName, color, nextSort],
      );
      storeId = created[0]?.id;
    }

    if (storeId) {
      await q(
        `update receipts
         set store_id = $1
         where store_id = $2 and lower(company_name) = lower($3)`,
        [storeId, otrosId, rawName],
      );

      const items = await q<{ name: string }>(
        `select distinct ri.name
         from receipt_items ri
         join receipts r on r.id = ri.receipt_id
         where r.store_id = $1`,
        [storeId],
      );

      for (const item of items) {
        await q(
          `update price_history
           set store_id = $1
           where store_id = $2 and lower(item_name) = lower($3)`,
          [storeId, otrosId, item.name],
        );
      }

      promoted.push(storeName);
    }
  }

  return promoted;
}

export async function recordReceipt(data: {
  storeId: number | null;
  companyName?: string | null;
  date: string;
  totalAmount: number;
  rawText?: string;
  photoUrl?: string;
  items: {
    name: string;
    quantity?: string;
    unitPrice?: number;
    totalPrice: number;
    category: string;
    isPerishable: boolean;
    expiryDate?: string | null;
  }[];
}) {
  const receiptDate = normalizeReceiptDate(data.date);

  const [receipt] = await q<{ id: number }>(
    `insert into receipts (store_id, company_name, date, total_amount, photo_url, raw_text)
     values ($1, $2, $3, $4, $5, $6)
     returning id`,
    [data.storeId, data.companyName ?? null, receiptDate, data.totalAmount, data.photoUrl ?? null, data.rawText ?? null],
  );

  if (!receipt?.id) return null;
  const receiptId = receipt.id;

  for (const item of data.items) {
    // 1. Guardar línea de ticket
    await q(
      `insert into receipt_items (receipt_id, name, quantity, unit_price, total_price, category, is_perishable, expiry_date)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        receiptId,
        item.name,
        item.quantity ?? null,
        item.unitPrice ?? null,
        item.totalPrice,
        item.category,
        item.isPerishable,
        item.expiryDate ?? null,
      ],
    );

    // 2. Historial de precios si tenemos tienda (ignorar descuentos y promociones)
    if (data.storeId && !isDiscountOrPromotion(item.name, item.unitPrice ?? item.totalPrice)) {
      await q(
        `insert into price_history (item_name, store_id, price, date)
         values ($1, $2, $3, $4)`,
        [item.name, data.storeId, item.unitPrice ?? item.totalPrice, receiptDate],
      );
    }

    // 3. Si estaba en la lista de la compra pendiente, marcarlo como comprado
    await q(
      `update shopping_items
       set checked = true, checked_at = now()
       where not checked and lower(name) = lower($1)`,
      [item.name],
    );
  }

  // 4. Comprobar si corresponde auto-crear nueva tienda por alcanzar 3 tickets
  try {
    await checkAndPromoteCompanyStores();
  } catch (err) {
    console.warn("[repo] Error al comprobar auto-promoción de tiendas:", err);
  }

  // 6. Auto-promoción a básicos si se compra más de 3 veces en un mes
  try {
    await syncFrequentStaples();
  } catch (err) {
    console.warn("[repo] Error al sincronizar básicos frecuentes:", err);
  }

  return receiptId;
}

export async function recordManualExpense(data: {
  concept: string;
  amount: number;
  category?: string;
  date?: string;
  storeName?: string;
}): Promise<{ receiptId: number; itemId: number; totalAmount: number; category: string; storeName: string; date: string }> {
  const amount = Math.abs(Number(data.amount) || 0);
  if (amount <= 0) {
    throw new Error("El importe debe ser mayor que 0 €");
  }

  const rawConcept = (data.concept || "Gasto diverso").trim();
  const rawDate = data.date ? normalizeReceiptDate(data.date) : isoDate();
  const rawStore = (data.storeName || "").trim();

  // Inferencia inteligente de categoría si no se proporciona o es genérica
  let category = (data.category || "").trim();
  if (!category || category.toLowerCase() === "otros") {
    const low = rawConcept.toLowerCase();
    if (low.includes("restaurante") || low.includes("comida") || low.includes("cena") || low.includes("bar") || low.includes("café") || low.includes("tapas")) {
      category = "Restaurante";
    } else if (low.includes("farmacia") || low.includes("medicamento") || low.includes("salud") || low.includes("médico")) {
      category = "Salud / Farmacia";
    } else if (low.includes("gasolina") || low.includes("gasoil") || low.includes("parking") || low.includes("aparcamiento") || low.includes("peaje") || low.includes("repsol") || low.includes("cepsa")) {
      category = "Transporte";
    } else if (low.includes("cine") || low.includes("teatro") || low.includes("concierto") || low.includes("ocio") || low.includes("viaje")) {
      category = "Ocio";
    } else if (low.includes("leche") || low.includes("yogur") || low.includes("queso")) {
      category = "Lácteos";
    } else if (low.includes("carne") || low.includes("pollo") || low.includes("ternera") || low.includes("cerdo") || low.includes("lomo")) {
      category = "Carnicería";
    } else if (low.includes("pescado") || low.includes("merluza") || low.includes("salmón") || low.includes("salmon") || low.includes("atún")) {
      category = "Pescadería";
    } else if (low.includes("fruta") || low.includes("verdura") || low.includes("manzana") || low.includes("plátano") || low.includes("platano") || low.includes("tomate")) {
      category = "Fruta y Verdura";
    } else if (low.includes("huevo")) {
      category = "Huevos";
    } else if (low.includes("pan") || low.includes("barra")) {
      category = "Panadería";
    } else if (low.includes("pañal") || low.includes("toallit") || low.includes("champu") || low.includes("higiene")) {
      category = "Bebé / Higiene";
    } else if (low.includes("detergente") || low.includes("limpieza") || low.includes("lejía") || low.includes("suavizante")) {
      category = "Limpieza";
    } else {
      category = category || "Otros";
    }
  }

  const stores = await getStores();
  let matchedStore = stores.find((s) => s.name.toLowerCase() === rawStore.toLowerCase());
  if (!matchedStore && rawStore) {
    matchedStore = stores.find((s) => s.name.toLowerCase().includes(rawStore.toLowerCase()) || rawStore.toLowerCase().includes(s.name.toLowerCase()));
  }

  const otrosStore = stores.find((s) => s.name.toLowerCase() === "otros") || { id: 5, name: "Otros" };
  const storeId = matchedStore ? matchedStore.id : otrosStore.id;
  const storeDisplayName = rawStore || (matchedStore ? matchedStore.name : (category === "Restaurante" ? "Restaurante" : "Gasto Manual"));

  const [receipt] = await q<{ id: number }>(
    `insert into receipts (store_id, company_name, date, total_amount, raw_text)
     values ($1, $2, $3, $4, $5)
     returning id`,
    [storeId, storeDisplayName, rawDate, amount, `Gasto manual: ${rawConcept} (${category})`],
  );

  const receiptId = receipt.id;

  const [item] = await q<{ id: number }>(
    `insert into receipt_items (receipt_id, name, quantity, unit_price, total_price, category, is_perishable)
     values ($1, $2, $3, $4, $5, $6, $7)
     returning id`,
    [receiptId, rawConcept, "1", amount, amount, category, false],
  );

  return {
    receiptId,
    itemId: item.id,
    totalAmount: amount,
    category,
    storeName: storeDisplayName,
    date: rawDate,
  };
}

/**
 * Semilla de tickets desactivada para permitir al usuario comenzar con inventario limpio.
 */
export async function ensureDemoReceipts() {
  return;
}

export type EnergyContract = {
  id: number;
  service: "electricity" | "gas";
  provider: string;
  tariff_name: string;
  access_toll: string | null;
  energy_price_kwh: number;
  power_p1_kw: number | null;
  power_p2_kw: number | null;
  fixed_monthly_price: number | null;
  contract_date: string;
  active: boolean;
  notes: string | null;
  metadata?: Record<string, any>;
  updated_at: string;
};

export async function getEnergyContracts(): Promise<EnergyContract[]> {
  try {
    const rows = await q<EnergyContract>(
      `select id, service, provider, tariff_name, access_toll,
              energy_price_kwh::float as energy_price_kwh,
              power_p1_kw::float as power_p1_kw,
              power_p2_kw::float as power_p2_kw,
              fixed_monthly_price::float as fixed_monthly_price,
              contract_date::text, active, notes, metadata, updated_at::text
       from energy_contracts
       where active = true
       order by service asc`,
    );
    if (rows && rows.length > 0) return rows;
  } catch (err) {
    console.warn("[repo] getEnergyContracts error, returning defaults:", err);
  }

  // Fallback por defecto adaptado a Octopus Energy — Octopus Solar (2.0TD + Excedentes 0,07 €)
  return [
    {
      id: 1,
      service: "electricity",
      provider: "Octopus Energy",
      tariff_name: "Octopus Solar",
      access_toll: "2.0TD",
      energy_price_kwh: 0.177,
      power_p1_kw: 0.12,
      power_p2_kw: 0.12,
      fixed_monthly_price: null,
      contract_date: "2026-12-05",
      active: true,
      notes: "Octopus Solar 2.0TD: P1 Punta 0,244 €/kWh · P2 Llano 0,177 €/kWh · P3 Valle 0,146 €/kWh · Excedentes 0,070 €/kWh (Solar Wallet máx. 1.000 kWh/mes). Potencia contratada P1 5,1 kW / P2 5,1 kW. Planta: 11x540W (5,94 kWp Sureste) + GoodWe GW8K-EHA-G20 + Batería 8,3 kWh.",
      metadata: {
        price_p1: 0.244,
        price_p2: 0.177,
        price_p3: 0.146,
        surplus_price_kwh: 0.07,
        contracted_power_p1_kw: 5.1,
        contracted_power_p2_kw: 5.1,
        solar_wallet_max_kwh: 1000,
        peak_kwp: 5.94,
        battery_kwh: 8.3,
        inverter_model: "GoodWe GW8K-EHA-G20",
        battery_model: "GoodWe GW8.3-BAT-D-G20",
      },
      updated_at: new Date().toISOString(),
    },
    {
      id: 2,
      service: "gas",
      provider: "Naturgy",
      tariff_name: "Tarifa Por Uso Gas",
      access_toll: "RL.2",
      energy_price_kwh: 0.0899,
      power_p1_kw: null,
      power_p2_kw: null,
      fixed_monthly_price: 9.55,
      contract_date: new Date().toISOString().slice(0, 10),
      active: true,
      notes: "Tarifa fija 24h para calefacción de gas y ACS. Optimización por inercia térmica en Salamanca: 20°C día y 17.5°C noche.",
      metadata: {
        comfort_temp: 20.0,
        eco_temp: 17.5,
        ventilation_hours: "13:00 - 15:00",
      },
      updated_at: new Date().toISOString(),
    },
  ];
}

export async function upsertEnergyContract(data: {
  service: "electricity" | "gas";
  provider?: string;
  tariff_name: string;
  access_toll?: string | null;
  energy_price_kwh: number;
  power_p1_kw?: number | null;
  power_p2_kw?: number | null;
  fixed_monthly_price?: number | null;
  notes?: string | null;
  metadata?: Record<string, any>;
}): Promise<number> {
  // Desactivar contrato previo del mismo servicio
  await q("update energy_contracts set active = false where service = $1", [data.service]);

  const [row] = await q<{ id: number }>(
    `insert into energy_contracts (
       service, provider, tariff_name, access_toll, energy_price_kwh,
       power_p1_kw, power_p2_kw, fixed_monthly_price, notes, metadata, active, updated_at
     ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true, now())
     returning id`,
    [
      data.service,
      data.provider || "Naturgy",
      data.tariff_name,
      data.access_toll || (data.service === "electricity" ? "2.0TD" : "RL.2"),
      data.energy_price_kwh,
      data.power_p1_kw ?? null,
      data.power_p2_kw ?? null,
      data.fixed_monthly_price ?? null,
      data.notes ?? null,
      JSON.stringify(data.metadata || {}),
    ],
  );
  return row?.id ?? 0;
}

export async function updateEnergyContract(
  id: number,
  data: Partial<EnergyContract>,
) {
  await q(
    `update energy_contracts
     set provider = coalesce($2, provider),
         tariff_name = coalesce($3, tariff_name),
         access_toll = coalesce($4, access_toll),
         energy_price_kwh = coalesce($5, energy_price_kwh),
         power_p1_kw = coalesce($6, power_p1_kw),
         power_p2_kw = coalesce($7, power_p2_kw),
         fixed_monthly_price = coalesce($8, fixed_monthly_price),
         notes = coalesce($9, notes),
         updated_at = now()
     where id = $1`,
    [
      id,
      data.provider ?? null,
      data.tariff_name ?? null,
      data.access_toll ?? null,
      data.energy_price_kwh ?? null,
      data.power_p1_kw ?? null,
      data.power_p2_kw ?? null,
      data.fixed_monthly_price ?? null,
      data.notes ?? null,
    ],
  );
}

// ── Pólizas & Seguros Familiares ─────────────────────────────
export interface FamilyInsurance {
  id: number;
  title: string;
  category: "hogar" | "coche" | "salud" | "vida" | "decesos" | "otro";
  provider: string;
  policy_number: string | null;
  annual_cost: number;
  payment_frequency: string;
  renewal_date: string;
  active: boolean;
  notes: string | null;
  document_url?: string | null;
  created_at?: string;
}

export async function getFamilyInsurances(): Promise<FamilyInsurance[]> {
  return await q<FamilyInsurance>(
    `select id, title, category, provider, policy_number, annual_cost::float, payment_frequency, renewal_date::text, active, notes, document_url
     from family_insurances order by renewal_date asc`
  );
}

export async function addFamilyInsurance(data: Omit<FamilyInsurance, "id" | "created_at">): Promise<number> {
  const [row] = await q<{ id: number }>(
    `insert into family_insurances (title, category, provider, policy_number, annual_cost, payment_frequency, renewal_date, active, notes, document_url)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
    [
      data.title,
      data.category,
      data.provider,
      data.policy_number || null,
      data.annual_cost,
      data.payment_frequency || "anual",
      data.renewal_date,
      data.active ?? true,
      data.notes || null,
      data.document_url || null,
    ]
  );
  return row?.id ?? 0;
}

export async function deleteFamilyInsurance(id: number): Promise<void> {
  await q("delete from family_insurances where id = $1", [id]);
}

// ── Garantías & Documentos de Valor ──────────────────────────
export interface Warranty {
  id: number;
  item_name: string;
  store_name: string | null;
  purchase_date: string;
  warranty_years: number;
  price: number | null;
  status: string;
  notes: string | null;
  document_url?: string | null;
  created_at?: string;
}

export async function getWarranties(): Promise<Warranty[]> {
  return await q<Warranty>(
    `select id, item_name, store_name, purchase_date::text, warranty_years, price::float, status, notes, document_url
     from warranties order by purchase_date desc`
  );
}

export async function addWarranty(data: Omit<Warranty, "id" | "created_at">): Promise<number> {
  const [row] = await q<{ id: number }>(
    `insert into warranties (item_name, store_name, purchase_date, warranty_years, price, status, notes, document_url)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [
      data.item_name,
      data.store_name || null,
      data.purchase_date,
      data.warranty_years || 3,
      data.price ?? null,
      data.status || "vigente",
      data.notes || null,
      data.document_url || null,
    ]
  );
  return row?.id ?? 0;
}

export async function deleteWarranty(id: number): Promise<void> {
  await q("delete from warranties where id = $1", [id]);
}

// ── Suministros y Facturación Mensual ──────────────────────────
export interface UtilityBill {
  id: number;
  service: "luz" | "gas" | "agua" | "internet" | "telefono" | "otro";
  provider: string | null;
  amount: number;
  billing_month: string; // Formato 'YYYY-MM'
  issue_date: string;
  notes: string | null;
  created_at?: string;
}

export async function getUtilityBills(limit = 60): Promise<UtilityBill[]> {
  return await q<UtilityBill>(
    `select id, service, provider, amount::float, billing_month, issue_date::text, notes
     from utility_bills order by billing_month desc, id desc limit $1`,
    [limit]
  );
}

export async function addUtilityBill(data: Omit<UtilityBill, "id" | "created_at">): Promise<number> {
  const [row] = await q<{ id: number }>(
    `insert into utility_bills (service, provider, amount, billing_month, issue_date, notes)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [
      data.service,
      data.provider || null,
      data.amount,
      data.billing_month,
      data.issue_date || isoDate(),
      data.notes || null,
    ]
  );
  return row?.id ?? 0;
}

export async function deleteUtilityBill(id: number): Promise<void> {
  await q("delete from utility_bills where id = $1", [id]);
}

// ── Gastos Periódicos y Recurrentes (Hipoteca, Inversiones, Cuotas...) ──────
export interface RecurringExpense {
  id: number;
  title: string;
  category: string;
  provider: string | null;
  amount: number;
  frequency: "mensual" | "2_plazos" | "3_plazos" | "trimestral" | "anual";
  start_month: string; // 'YYYY-MM'
  end_month?: string | null;
  day_of_month?: number | null;
  active: boolean;
  notes?: string | null;
  created_at?: string;
}

export async function getRecurringExpenses(): Promise<RecurringExpense[]> {
  return await q<RecurringExpense>(
    `select id, title, category, provider, amount::float, frequency, start_month, end_month, day_of_month, active, notes, created_at::text
     from recurring_expenses order by active desc, amount desc, id desc`
  );
}

export async function addRecurringExpense(data: Omit<RecurringExpense, "id" | "created_at">): Promise<number> {
  const [row] = await q<{ id: number }>(
    `insert into recurring_expenses (title, category, provider, amount, frequency, start_month, end_month, day_of_month, active, notes)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
    [
      data.title,
      data.category || "Vivienda / Hipoteca",
      data.provider || null,
      data.amount,
      data.frequency || "mensual",
      data.start_month,
      data.end_month || null,
      data.day_of_month || 1,
      data.active ?? true,
      data.notes || null,
    ]
  );
  return row?.id ?? 0;
}

export async function toggleRecurringExpenseActive(id: number): Promise<void> {
  await q("update recurring_expenses set active = not active where id = $1", [id]);
}

export async function deleteRecurringExpense(id: number): Promise<void> {
  await q("delete from recurring_expenses where id = $1", [id]);
}

// ── Ingresos Mensuales & Evolución Financiera ───────────────
export async function getMonthlyIncomes(month?: string): Promise<MonthlyIncome[]> {
  if (month) {
    return await q<MonthlyIncome>(
      `select mi.id, mi.month, mi.source, mi.amount::float as amount, mi.member_id, mi.is_recurring, mi.notes, mi.created_at::text,
              m.name as member_name
       from monthly_incomes mi
       left join members m on m.id = mi.member_id
       where mi.month = $1
       order by mi.amount desc, mi.id desc`,
      [month]
    );
  }
  return await q<MonthlyIncome>(
    `select mi.id, mi.month, mi.source, mi.amount::float as amount, mi.member_id, mi.is_recurring, mi.notes, mi.created_at::text,
            m.name as member_name
     from monthly_incomes mi
     left join members m on m.id = mi.member_id
     order by mi.month desc, mi.amount desc, mi.id desc`
  );
}

export async function addMonthlyIncome(data: {
  month: string;
  source: string;
  amount: number;
  member_id?: number | null;
  is_recurring?: boolean;
  notes?: string | null;
}): Promise<number> {
  const [row] = await q<{ id: number }>(
    `insert into monthly_incomes (month, source, amount, member_id, is_recurring, notes)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [
      data.month,
      data.source || "Nómina / Ingreso Principal",
      data.amount,
      data.member_id || null,
      data.is_recurring ?? true,
      data.notes || null,
    ]
  );
  return row?.id ?? 0;
}

export async function updateMonthlyIncome(
  id: number,
  data: {
    month: string;
    source: string;
    amount: number;
    member_id?: number | null;
    is_recurring?: boolean;
    notes?: string | null;
  }
): Promise<void> {
  await q(
    `update monthly_incomes
     set month = $1, source = $2, amount = $3, member_id = $4, is_recurring = $5, notes = $6
     where id = $7`,
    [
      data.month,
      data.source || "Nómina / Ingreso Principal",
      data.amount,
      data.member_id || null,
      data.is_recurring ?? true,
      data.notes || null,
      id,
    ]
  );
}

export async function copyIncomesToMonth(fromMonth: string, toMonth: string): Promise<number> {
  const sourceIncomes = await getMonthlyIncomes(fromMonth);
  if (sourceIncomes.length === 0) return 0;

  const existingTarget = await getMonthlyIncomes(toMonth);
  const existingKeys = new Set(
    existingTarget.map((i) => `${i.source.trim().toLowerCase()}::${Number(i.amount).toFixed(2)}`)
  );

  let copied = 0;
  for (const inc of sourceIncomes) {
    const key = `${inc.source.trim().toLowerCase()}::${Number(inc.amount).toFixed(2)}`;
    if (existingKeys.has(key)) continue;
    await addMonthlyIncome({
      month: toMonth,
      source: inc.source,
      amount: inc.amount,
      member_id: inc.member_id ?? null,
      is_recurring: inc.is_recurring,
      notes: inc.notes ?? null,
    });
    copied += 1;
  }
  return copied;
}

export async function deleteMonthlyIncome(id: number): Promise<void> {
  await q("delete from monthly_incomes where id = $1", [id]);
}

export async function getFinancialEvolution(monthsCount = 6): Promise<MonthlyEvolutionItem[]> {
  const MONTH_NAMES_ES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  const currentMonthStr = getCurrentMonthStr();
  const months: { str: string; label: string }[] = [];

  for (let i = monthsCount - 1; i >= 0; i--) {
    const mStr = shiftMonthStr(currentMonthStr, -i);
    const [yStr, mNumStr] = mStr.split("-");
    const label = `${MONTH_NAMES_ES[Number(mNumStr) - 1]} ${yStr}`;
    months.push({ str: mStr, label });
  }

  const oldestMonthStr = months[0].str;

  // 1. Receipts por mes
  const receiptRows = await q<{ month: string; total: number }>(
    `select to_char(date, 'YYYY-MM') as month, coalesce(sum(total_amount), 0)::float as total
     from receipts
     where to_char(date, 'YYYY-MM') >= $1
     group by to_char(date, 'YYYY-MM')`,
    [oldestMonthStr]
  );
  const receiptsByMonth = new Map<string, number>(receiptRows.map((r) => [r.month, r.total]));

  // 2. Facturas de suministros por mes
  const billRows = await q<{ month: string; total: number }>(
    `select coalesce(billing_month, to_char(issue_date, 'YYYY-MM')) as month,
            coalesce(sum(amount), 0)::float as total
     from utility_bills
     where coalesce(billing_month, to_char(issue_date, 'YYYY-MM')) >= $1
     group by coalesce(billing_month, to_char(issue_date, 'YYYY-MM'))`,
    [oldestMonthStr]
  );
  const billsByMonth = new Map<string, number>(billRows.map((b) => [b.month, b.total]));

  // 3. Pólizas activas (en los meses reales de cobro según su frecuencia)
  const insuranceRows = await q<{ annual_cost: number; payment_frequency: string | null; renewal_date: string }>(
    "select annual_cost::float as annual_cost, payment_frequency, renewal_date::text from family_insurances where active = true"
  );

  // 4. Gastos recurrentes
  const recurringRows = await q<{
    id: number;
    amount: number;
    frequency: string;
    start_month: string;
    end_month: string | null;
  }>(
    "select id, amount::float as amount, frequency, start_month, end_month from recurring_expenses where active = true"
  );

  // 5. Todos los ingresos
  const allIncomes = await q<MonthlyIncome>(
    `select mi.id, mi.month, mi.source, mi.amount::float as amount, mi.member_id, mi.is_recurring, mi.notes
     from monthly_incomes mi
     order by mi.month desc`
  );

  return months
    .map(({ str, label }) => {
      const recTotal = receiptsByMonth.get(str) ?? 0;
      const utilTotal = billsByMonth.get(str) ?? 0;
      const recurringTotal = recurringRows
        .filter((r) => isRecurringActiveInMonth(r, str))
        .reduce((acc, r) => acc + computeRecurringMonthlyCost(r), 0);
      const insForMonth =
        str >= "2026-11"
          ? insuranceRows.reduce((acc, ins) => acc + computeInsuranceCostInMonth(ins, str).cost, 0)
          : 0;

      const totalExpenses = Number((recTotal + utilTotal + insForMonth + recurringTotal).toFixed(2));
      const income = computeMonthIncomeFromList(str, allIncomes);
      const savings = (income > 0 || totalExpenses > 0) ? Number((income - totalExpenses).toFixed(2)) : 0;
      const savingsRate = income > 0 ? Number(((savings / income) * 100).toFixed(1)) : 0;

      return {
        month: str,
        label,
        income,
        expenses: totalExpenses,
        savings,
        savings_rate: savingsRate,
        receipts_total: Number(recTotal.toFixed(2)),
        utilities_total: Number(utilTotal.toFixed(2)),
        insurances_total: Number(insForMonth.toFixed(2)),
        recurring_total: Number(recurringTotal.toFixed(2)),
      };
    })
    .filter((m) => m.income > 0 || m.expenses > 0);
}

// ── Configuración de Piloto Automático Solar & Domótica ─────
export type SmartPlugConfig = {
  id: "ev_charger" | "radiator_1" | "radiator_2" | "cecotec" | "pool_pump" | "pool_heater";
  name: string;
  brandModel: string;
  haEntityId: string;
  maxWatts: number;
  maxAmps: number;
  solarPriority: number; // 1 = máxima prioridad con excedentes
  status: "pending" | "configured";
  autoSolar: boolean;
};

export type SolarAutomationConfig = {
  autoSurplusRadiators: boolean;
  surplusThresholdW: number;
  autoNightBatteryCharge: boolean;
  protectValleyPowerLimit: boolean;
  evMaxAmps: number;
  poolInterlockEnabled: boolean;
  pushOpportunityAlerts?: boolean;
  plantPeakKwp?: number;
  batteryCapacityKwh?: number;
  minReserveSoc?: number;
  tiltDeg?: number;
  azimuthDeg?: number;
  smartPlugs?: SmartPlugConfig[];
};

export const DEFAULT_SMART_PLUGS: SmartPlugConfig[] = [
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

export const DEFAULT_SOLAR_AUTOMATION_CONFIG: SolarAutomationConfig = {
  autoSurplusRadiators: true,
  surplusThresholdW: 1500,
  autoNightBatteryCharge: true,
  protectValleyPowerLimit: true,
  evMaxAmps: 10,
  poolInterlockEnabled: true,
  pushOpportunityAlerts: true,
  plantPeakKwp: 5.94,
  batteryCapacityKwh: 8.3,
  minReserveSoc: 20,
  tiltDeg: 28,
  azimuthDeg: -45,
  smartPlugs: DEFAULT_SMART_PLUGS,
};

export async function getSolarAutomationConfig(): Promise<SolarAutomationConfig> {
  try {
    const [row] = await q<{ value: string }>(
      "select value from settings where key = 'solar_automation_config' limit 1",
    );
    if (!row?.value) return { ...DEFAULT_SOLAR_AUTOMATION_CONFIG };
    const parsed = JSON.parse(row.value) as Partial<SolarAutomationConfig>;
    const merged: SolarAutomationConfig = { ...DEFAULT_SOLAR_AUTOMATION_CONFIG, ...parsed };
    if (Array.isArray(merged.smartPlugs)) {
      merged.smartPlugs = merged.smartPlugs.filter(
        (p) => p.id !== "pool_pump" && p.id !== "pool_heater",
      );
    }
    return merged;
  } catch {
    return { ...DEFAULT_SOLAR_AUTOMATION_CONFIG };
  }
}

export async function saveSolarAutomationConfig(
  patch: Partial<SolarAutomationConfig>,
): Promise<SolarAutomationConfig> {
  const current = await getSolarAutomationConfig();
  const next: SolarAutomationConfig = { ...current, ...patch };
  await q(
    `insert into settings (key, value) values ('solar_automation_config', $1)
     on conflict (key) do update set value = excluded.value`,
    [JSON.stringify(next)],
  );
  return next;
}


// ── Cuentas & Ahorro Familiar ────────────────────────────────
import type {
  SavingsAccountSlug,
  SavingsMovementKind,
  SavingsAccount,
  SavingsMovement,
  SavingsSnapshot,
} from "./savingsShared";
export {
  SAVINGS_CATEGORIES,
  type SavingsAccountSlug,
  type SavingsMovementKind,
  type SavingsAccount,
  type SavingsMovement,
  type SavingsSnapshot,
} from "./savingsShared";

let savingsTablesReady: Promise<void> | null = null;

async function ensureSavingsTables() {
  if (!savingsTablesReady) {
    savingsTablesReady = (async () => {
      await q(`
        create table if not exists savings_accounts (
          id serial primary key,
          slug text not null unique,
          name text not null,
          balance numeric(10,2) not null default 0,
          goal_amount numeric(10,2),
          updated_at timestamptz not null default now()
        )
      `);
      await q(`
        create table if not exists savings_movements (
          id serial primary key,
          month text not null,
          date date not null default current_date,
          kind text not null,
          amount numeric(10,2) not null,
          concept text not null,
          category text not null default 'Ahorro General',
          member_id int references members(id) on delete set null,
          notes text,
          created_at timestamptz not null default now()
        )
      `);
      await q(`
        insert into savings_accounts (slug, name, balance, goal_amount) values
          ('joint', 'Cuenta Conjunta (Ingresos y Gastos)', 3000.00, null),
          ('savings', 'Cuenta de Ahorros', 500.00, 10000.00)
        on conflict (slug) do nothing
      `);
    })().catch((e) => {
      savingsTablesReady = null;
      throw e;
    });
  }
  return savingsTablesReady;
}

function getSavingsMovementDeltas(kind: SavingsMovementKind, amount: number): { jointDelta: number; savingsDelta: number } {
  switch (kind) {
    case "transfer_to_savings":
      return { jointDelta: -amount, savingsDelta: amount };
    case "withdraw_to_joint":
      return { jointDelta: amount, savingsDelta: -amount };
    case "direct_deposit":
      return { jointDelta: 0, savingsDelta: amount };
    case "adjustment":
      return { jointDelta: 0, savingsDelta: 0 };
  }
}

export async function getSavingsSnapshot(): Promise<SavingsSnapshot> {
  await ensureSavingsTables();

  const accounts = await q<SavingsAccount>(
    `select id, slug, name, balance::float as balance, goal_amount::float as goal_amount, updated_at::text
     from savings_accounts
     order by id asc`,
  );

  const jointAccount: SavingsAccount = accounts.find((a) => a.slug === "joint") ?? {
    id: 1,
    slug: "joint",
    name: "Cuenta Conjunta (Ingresos y Gastos)",
    balance: 3000,
    goal_amount: null,
    updated_at: new Date().toISOString(),
  };

  const savingsAccount: SavingsAccount = accounts.find((a) => a.slug === "savings") ?? {
    id: 2,
    slug: "savings",
    name: "Cuenta de Ahorros",
    balance: 500,
    goal_amount: 10000,
    updated_at: new Date().toISOString(),
  };

  const movements = await q<SavingsMovement>(
    `select sm.id, sm.month, to_char(sm.date, 'YYYY-MM-DD') as date,
            sm.kind, sm.amount::float as amount, sm.concept, sm.category,
            sm.member_id, m.name as member_name, sm.notes, sm.created_at::text
     from savings_movements sm
     left join members m on m.id = sm.member_id
     order by sm.date desc, sm.id desc
     limit 100`,
  );

  const catTotals = new Map<string, number>();
  for (const mv of movements) {
    if (mv.kind === "transfer_to_savings" || mv.kind === "direct_deposit") {
      catTotals.set(mv.category, Number(((catTotals.get(mv.category) ?? 0) + mv.amount).toFixed(2)));
    } else if (mv.kind === "withdraw_to_joint") {
      catTotals.set(mv.category, Number(((catTotals.get(mv.category) ?? 0) - mv.amount).toFixed(2)));
    }
  }

  const byCategory = Array.from(catTotals.entries())
    .map(([category, total]) => ({ category, total }))
    .filter((x) => x.total > 0)
    .sort((a, b) => b.total - a.total);

  return { jointAccount, savingsAccount, movements, byCategory };
}

export async function recordSavingsMovement(data: {
  kind: SavingsMovementKind;
  amount: number;
  concept: string;
  category?: string;
  date?: string;
  month?: string;
  member_id?: number | null;
  notes?: string;
}): Promise<number> {
  await ensureSavingsTables();
  const cleanAmount = Math.round(Math.abs(data.amount) * 100) / 100;
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new Error("El importe del movimiento debe ser mayor que 0 €");
  }

  const dateStr = data.date || isoDate();
  const monthStr = data.month || dateStr.slice(0, 7);
  const category = (data.category || "Ahorro General").trim();

  const [row] = await q<{ id: number }>(
    `insert into savings_movements (month, date, kind, amount, concept, category, member_id, notes)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     returning id`,
    [
      monthStr,
      dateStr,
      data.kind,
      cleanAmount,
      data.concept.trim(),
      category,
      data.member_id ?? null,
      data.notes?.trim() || null,
    ],
  );

  const { jointDelta, savingsDelta } = getSavingsMovementDeltas(data.kind, cleanAmount);
  if (jointDelta !== 0) {
    await q("update savings_accounts set balance = balance + $1, updated_at = now() where slug = 'joint'", [jointDelta]);
  }
  if (savingsDelta !== 0) {
    await q("update savings_accounts set balance = balance + $1, updated_at = now() where slug = 'savings'", [savingsDelta]);
  }

  return row?.id ?? 0;
}

export async function updateSavingsAccountBalance(
  slug: SavingsAccountSlug,
  newBalance: number,
  options?: { goal_amount?: number | null; concept?: string },
): Promise<void> {
  await ensureSavingsTables();
  const cleanBalance = Math.round(newBalance * 100) / 100;
  if (!Number.isFinite(cleanBalance) || cleanBalance < 0) {
    throw new Error("El saldo de la cuenta no puede ser negativo");
  }

  const [cur] = await q<{ balance: number }>(
    "select balance::float as balance from savings_accounts where slug = $1 limit 1",
    [slug],
  );
  const prevBalance = cur?.balance ?? 0;
  const delta = Number((cleanBalance - prevBalance).toFixed(2));

  await q(
    `update savings_accounts
     set balance = $2,
         goal_amount = coalesce($3, goal_amount),
         updated_at = now()
     where slug = $1`,
    [slug, cleanBalance, options?.goal_amount ?? null],
  );

  if (delta !== 0) {
    const todayStr = isoDate();
    await q(
      `insert into savings_movements (month, date, kind, amount, concept, category, notes)
       values ($1, $2, 'adjustment', $3, $4, 'Ahorro General', $5)`,
      [
        todayStr.slice(0, 7),
        todayStr,
        Math.abs(delta),
        options?.concept?.trim() ||
          `Ajuste manual saldo (${slug === "joint" ? "Cuenta Conjunta" : "Cuenta de Ahorros"})`,
        `${prevBalance.toFixed(2)} € → ${cleanBalance.toFixed(2)} € (${delta >= 0 ? "+" : ""}${delta.toFixed(2)} €)`,
      ],
    );
  }
}

export async function adjustJointAccountBalance(delta: number): Promise<void> {
  await ensureSavingsTables();
  const cleanDelta = Math.round(delta * 100) / 100;
  if (!Number.isFinite(cleanDelta) || cleanDelta === 0) return;
  await q("update savings_accounts set balance = balance + $1, updated_at = now() where slug = 'joint'", [cleanDelta]);
}

export async function deleteSavingsMovement(id: number): Promise<void> {
  await ensureSavingsTables();
  const [mv] = await q<{ kind: SavingsMovementKind; amount: number }>(
    "select kind, amount::float as amount from savings_movements where id = $1 limit 1",
    [id],
  );
  if (!mv) return;

  await q("delete from savings_movements where id = $1", [id]);

  const { jointDelta, savingsDelta } = getSavingsMovementDeltas(mv.kind, mv.amount);
  if (jointDelta !== 0) {
    await q("update savings_accounts set balance = balance - $1, updated_at = now() where slug = 'joint'", [jointDelta]);
  }
  if (savingsDelta !== 0) {
    await q("update savings_accounts set balance = balance - $1, updated_at = now() where slug = 'savings'", [savingsDelta]);
  }
}

// ── Domótica Avanzada (Ferroli, Verisure/Arlo & Propuestas Agente Muse Glimmer 1.5) ──
import {
  DEFAULT_DOMOTICS_CONFIG,
  type DomoticPlannedAction,
  type DomoticProposalDomain,
  type DomoticProposalRisk,
  type DomoticProposalStatus,
  type DomoticsAutomationConfig,
} from "./domoticsGuardrails";
export {
  DEFAULT_DOMOTICS_CONFIG,
  type DomoticPlannedAction,
  type DomoticProposalDomain,
  type DomoticProposalRisk,
  type DomoticProposalStatus,
  type DomoticsAutomationConfig,
} from "./domoticsGuardrails";

export type DomoticProposal = {
  id: number;
  domain: DomoticProposalDomain;
  title: string;
  reason: string;
  actions: DomoticPlannedAction[];
  risk_level: DomoticProposalRisk;
  status: DomoticProposalStatus;
  source: string;
  model_name: string | null;
  expires_at: string;
  decided_at: string | null;
  decided_by: string | null;
  execution_result: string | null;
  telegram_message_id: string | null;
  created_at: string;
};

let domoticProposalsTableReady: Promise<void> | null = null;

async function ensureDomoticProposalsTable() {
  if (!domoticProposalsTableReady) {
    domoticProposalsTableReady = q(`
      create table if not exists domotic_action_proposals (
        id serial primary key,
        domain text not null check (domain in ('heating','alarm','solar','security','energy')),
        title text not null,
        reason text not null,
        actions_json jsonb not null default '[]'::jsonb,
        risk_level text not null default 'medium' check (risk_level in ('low','medium','high','critical')),
        status text not null default 'pending' check (status in ('pending','approved','rejected','executed','expired','failed')),
        source text not null default 'qwen4_autonomous',
        model_name text,
        expires_at timestamptz not null,
        decided_at timestamptz,
        decided_by text,
        execution_result text,
        telegram_message_id text,
        created_at timestamptz not null default now()
      )
    `)
      .then(() => undefined)
      .catch((e) => {
        domoticProposalsTableReady = null;
        throw e;
      });
  }
  await domoticProposalsTableReady;
}

type RawProposalRow = {
  id: number;
  domain: DomoticProposalDomain;
  title: string;
  reason: string;
  actions_json: unknown;
  risk_level: DomoticProposalRisk;
  status: DomoticProposalStatus;
  source: string;
  model_name: string | null;
  expires_at: string | Date;
  decided_at: string | Date | null;
  decided_by: string | null;
  execution_result: string | null;
  telegram_message_id: string | null;
  created_at: string | Date;
};

function mapProposalRow(row: RawProposalRow): DomoticProposal {
  let actions: DomoticPlannedAction[] = [];
  if (Array.isArray(row.actions_json)) {
    actions = row.actions_json as DomoticPlannedAction[];
  } else if (typeof row.actions_json === "string") {
    try {
      const parsed = JSON.parse(row.actions_json);
      if (Array.isArray(parsed)) actions = parsed as DomoticPlannedAction[];
    } catch {}
  }
  const toIso = (v: string | Date | null): string | null =>
    v == null ? null : v instanceof Date ? v.toISOString() : String(v);
  return {
    id: row.id,
    domain: row.domain,
    title: row.title,
    reason: row.reason,
    actions,
    risk_level: row.risk_level,
    status: row.status,
    source: row.source,
    model_name: row.model_name,
    expires_at: toIso(row.expires_at) ?? new Date().toISOString(),
    decided_at: toIso(row.decided_at),
    decided_by: row.decided_by,
    execution_result: row.execution_result,
    telegram_message_id: row.telegram_message_id,
    created_at: toIso(row.created_at) ?? new Date().toISOString(),
  };
}

export async function getDomoticsAutomationConfig(): Promise<DomoticsAutomationConfig> {
  const defaults: DomoticsAutomationConfig = {
    ...DEFAULT_DOMOTICS_CONFIG,
    arloAppUrl: process.env.ARLO_APP_URL?.trim() || DEFAULT_DOMOTICS_CONFIG.arloAppUrl,
    verisureAppUrl: process.env.VERISURE_APP_URL?.trim() || DEFAULT_DOMOTICS_CONFIG.verisureAppUrl,
  };
  try {
    const [row] = await q<{ value: string }>(
      "select value from settings where key = 'domotics_automation_config' limit 1",
    );
    if (!row?.value) return defaults;
    const parsed = JSON.parse(row.value) as Partial<DomoticsAutomationConfig>;
    return {
      ...defaults,
      ...parsed,
      allowAutonomousDisarm: false,
    };
  } catch {
    return defaults;
  }
}

export async function saveDomoticsAutomationConfig(
  patch: Partial<DomoticsAutomationConfig>,
): Promise<DomoticsAutomationConfig> {
  const current = await getDomoticsAutomationConfig();
  const next: DomoticsAutomationConfig = {
    ...current,
    ...patch,
    allowAutonomousDisarm: false,
    boilerMinTempC: Math.max(15, Math.min(22, Number(patch.boilerMinTempC ?? current.boilerMinTempC) || 16)),
    boilerMaxTempC: Math.max(16, Math.min(23, Number(patch.boilerMaxTempC ?? current.boilerMaxTempC) || 22.5)),
    proposalTtlMinutes: Math.max(5, Math.min(180, Math.round(Number(patch.proposalTtlMinutes ?? current.proposalTtlMinutes) || 30))),
  };
  if (next.boilerMaxTempC < next.boilerMinTempC) {
    next.boilerMaxTempC = Math.min(23, next.boilerMinTempC + 1);
  }
  await q(
    `insert into settings (key, value) values ('domotics_automation_config', $1)
     on conflict (key) do update set value = excluded.value`,
    [JSON.stringify(next)],
  );
  return next;
}

export async function expireStaleDomoticProposals(): Promise<number> {
  await ensureDomoticProposalsTable();
  const rows = await q<{ id: number }>(
    `update domotic_action_proposals
     set status = 'expired'
     where status = 'pending' and expires_at < now()
     returning id`,
  );
  return rows.length;
}

export async function listDomoticProposals(limit = 30): Promise<DomoticProposal[]> {
  await ensureDomoticProposalsTable();
  await expireStaleDomoticProposals();
  const rows = await q<RawProposalRow>(
    `select id, domain, title, reason, actions_json, risk_level, status, source, model_name,
            expires_at, decided_at, decided_by, execution_result, telegram_message_id, created_at
     from domotic_action_proposals
     order by created_at desc
     limit $1`,
    [limit],
  );
  return rows.map(mapProposalRow);
}

export async function getDomoticProposalById(id: number): Promise<DomoticProposal | null> {
  await ensureDomoticProposalsTable();
  const [row] = await q<RawProposalRow>(
    `select id, domain, title, reason, actions_json, risk_level, status, source, model_name,
            expires_at, decided_at, decided_by, execution_result, telegram_message_id, created_at
     from domotic_action_proposals
     where id = $1
     limit 1`,
    [id],
  );
  return row ? mapProposalRow(row) : null;
}

export async function createDomoticProposal(input: {
  domain: DomoticProposalDomain;
  title: string;
  reason: string;
  actions: DomoticPlannedAction[];
  riskLevel: DomoticProposalRisk;
  source?: string;
  modelName?: string | null;
  ttlMinutes?: number;
}): Promise<DomoticProposal> {
  await ensureDomoticProposalsTable();
  const ttlMs = Math.max(5, input.ttlMinutes ?? 30) * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  const [row] = await q<RawProposalRow>(
    `insert into domotic_action_proposals
       (domain, title, reason, actions_json, risk_level, status, source, model_name, expires_at)
     values ($1, $2, $3, $4::jsonb, $5, 'pending', $6, $7, $8::timestamptz)
     returning id, domain, title, reason, actions_json, risk_level, status, source, model_name,
               expires_at, decided_at, decided_by, execution_result, telegram_message_id, created_at`,
    [
      input.domain,
      input.title.slice(0, 180),
      input.reason.slice(0, 1200),
      JSON.stringify(input.actions),
      input.riskLevel,
      input.source ?? "qwen4_autonomous",
      input.modelName ?? null,
      expiresAt,
    ],
  );
  return mapProposalRow(row);
}

export async function updateDomoticProposal(
  id: number,
  patch: {
    status?: DomoticProposalStatus;
    decidedAt?: string | null;
    decidedBy?: string | null;
    executionResult?: string | null;
    telegramMessageId?: string | null;
  },
): Promise<DomoticProposal | null> {
  await ensureDomoticProposalsTable();
  const [row] = await q<RawProposalRow>(
    `update domotic_action_proposals
     set status = coalesce($2, status),
         decided_at = coalesce($3::timestamptz, decided_at),
         decided_by = coalesce($4, decided_by),
         execution_result = coalesce($5, execution_result),
         telegram_message_id = coalesce($6, telegram_message_id)
     where id = $1
     returning id, domain, title, reason, actions_json, risk_level, status, source, model_name,
               expires_at, decided_at, decided_by, execution_result, telegram_message_id, created_at`,
    [
      id,
      patch.status ?? null,
      patch.decidedAt ?? null,
      patch.decidedBy ?? null,
      patch.executionResult ?? null,
      patch.telegramMessageId ?? null,
    ],
  );
  return row ? mapProposalRow(row) : null;
}

export async function hasRecentSimilarProposal(
  domain: DomoticProposalDomain,
  title: string,
  windowMinutes = 60,
): Promise<boolean> {
  await ensureDomoticProposalsTable();
  const sinceIso = new Date(Date.now() - windowMinutes * 60 * 1000).toISOString();
  const [row] = await q<{ n: number }>(
    `select count(*)::int as n
     from domotic_action_proposals
     where domain = $1
       and lower(title) = lower($2)
       and (status = 'pending' or created_at >= $3::timestamptz)`,
    [domain, title.trim(), sinceIso],
  );
  return (row?.n ?? 0) > 0;
}
