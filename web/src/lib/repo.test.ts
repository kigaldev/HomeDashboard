import { describe, it, expect, beforeAll } from "vitest";

// VERCEL=1 fuerza PGlite en memoria; sin DATABASE_URL no se toca ningún Postgres real.
process.env.VERCEL = "1";
delete process.env.DATABASE_URL;

describe("repo + db (PGlite en memoria)", () => {
  let repo: typeof import("./repo");
  let db: typeof import("./db");
  const isoDaysAgo = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return d.toISOString().slice(0, 10);
  };

  beforeAll(async () => {
    db = await import("./db");
    repo = await import("./repo");
    await db.getDb();
  });

  it("aplica esquema y semillas", async () => {
    const members = await repo.getMembers();
    expect(members.length).toBeGreaterThan(0);
    const stores = await repo.getStores();
    expect(stores.length).toBeGreaterThan(0);
  });

  it("addShopping capitaliza, normaliza espacios y evita duplicados", async () => {
    await repo.addShopping("  pan   de   molde ");
    await repo.addShopping("Pan de molde");
    const items = (await repo.getShopping()).filter((i) => i.name === "Pan de molde");
    expect(items).toHaveLength(1);
  });

  it("addShopping ignora cadenas vacías", async () => {
    const before = (await repo.getShopping()).length;
    await repo.addShopping("   ");
    expect((await repo.getShopping()).length).toBe(before);
  });

  it("toggleShopping marca y desmarca un producto como comprado", async () => {
    await repo.addShopping("zumo test");
    const item = (await repo.getShopping()).find((i) => i.name === "Zumo test");
    expect(item).toBeTruthy();
    await repo.toggleShopping(item!.id);
    const after = (await repo.getShopping()).find((i) => i.id === item!.id);
    expect(after?.checked).toBe(true);
  });

  it("findStoreId encuentra tienda por nombre dentro del texto", async () => {
    const stores = await repo.getStores();
    const s = stores[0];
    expect(await repo.findStoreId(`compra en ${s.name.toUpperCase()} hoy`)).toBe(s.id);
    expect(await repo.findStoreId("zzz-no-existe")).toBeNull();
  });

  it("addTask + toggleTask", async () => {
    await repo.addTask("Tarea de prueba", null, "2026-11-03");
    const tasks = await repo.getOpenTasks();
    const t = tasks.find((x) => x.title === "Tarea de prueba");
    expect(t).toBeTruthy();
    await repo.toggleTask(t!.id);
    // las completadas permanecen visibles 12 h, marcadas como done
    const after = (await repo.getOpenTasks()).find((x) => x.id === t!.id);
    expect(after?.done).toBe(true);
  });

  it("syncFrequentStaples auto-promueve productos comprados más de 3 veces en los últimos 30 días", async () => {
    // Verificar deducción de emojis
    expect(repo.inferStapleEmoji("Yogur natural", "Lácteos")).toBe("🥛");
    expect(repo.inferStapleEmoji("Baguette rústica", "Panadería")).toBe("🥖");
    expect(repo.inferStapleEmoji("Pechuga de pollo", "Carnicería")).toBe("🥩");
    expect(repo.inferStapleEmoji("Plátano de Canarias", "Fruta y Verdura")).toBe("🍎");

    const stores = await repo.getStores();
    const storeId = stores[0].id;
    const testItem = "Kéfir ecológico";

    // Registrar 3 compras: aún no debe promoverse (requiere más de 3 veces)
    for (let i = 0; i < 3; i++) {
      await repo.recordReceipt({
        storeId,
        date: isoDaysAgo(2),
        totalAmount: 4.5,
        items: [
          {
            name: testItem,
            totalPrice: 1.5,
            category: "Lácteos",
            isPerishable: true,
          },
        ],
      });
    }

    let currentStaples = await repo.getStaples();
    expect(currentStaples.find((s) => s.name.toLowerCase() === testItem.toLowerCase())).toBeUndefined();

    // 4ª compra: al superar 3 veces en 30 días, recordReceipt ejecuta syncFrequentStaples automáticamente
    await repo.recordReceipt({
      storeId,
      date: isoDaysAgo(1),
      totalAmount: 4.5,
      items: [
        {
          name: testItem,
          totalPrice: 1.5,
          category: "Lácteos",
          isPerishable: true,
        },
      ],
    });

    currentStaples = await repo.getStaples();
    const promoted = currentStaples.find((s) => s.name.toLowerCase() === testItem.toLowerCase());
    expect(promoted).toBeDefined();
    expect(promoted?.emoji).toBe("🥛");
    expect(promoted?.store_id).toBe(storeId);

    // Una llamada adicional no lo duplica ni lo re-promueve
    const secondSync = await repo.syncFrequentStaples();
    expect(secondSync).not.toContain(promoted?.name);
  });

  describe("normalizeItemCanonical", () => {
    it("normaliza nombres crudos, abreviados y marcas a denominaciones canónicas", () => {
      expect(repo.normalizeItemCanonical("BANANA GRANEL")).toBe("Plátano");
      expect(repo.normalizeItemCanonical("Plátanos de Canarias")).toBe("Plátano");
      expect(repo.normalizeItemCanonical("SNACK QUESO CRF 200G")).toBe("Snack de queso");
      expect(repo.normalizeItemCanonical("CLARA LIQUIDA PASTEU")).toBe("Clara de huevo líquida");
      expect(repo.normalizeItemCanonical("Manzana Roja 2 kg")).toBe("Manzana");
      expect(repo.normalizeItemCanonical("MANZANA GOLDEN")).toBe("Manzana");
      expect(repo.normalizeItemCanonical("Leche entera 1L")).toBe("Leche entera");
      expect(repo.normalizeItemCanonical("LECHE ENTERA HACENDADO")).toBe("Leche entera");
      expect(repo.normalizeItemCanonical("Leche semidesnatada")).toBe("Leche semidesnatada");
      expect(repo.normalizeItemCanonical("HUEVOS L 12 UD")).toBe("Huevos");
      expect(repo.normalizeItemCanonical("Huevos camperos")).toBe("Huevos");
      expect(repo.normalizeItemCanonical("Pan de molde blanco")).toBe("Pan de molde");
      expect(repo.normalizeItemCanonical("PAN MOLDE FAMILIAR")).toBe("Pan de molde");
      expect(repo.normalizeItemCanonical("PECHUGA POLLO CORRAL")).toBe("Pechuga de pollo");
      expect(repo.normalizeItemCanonical("Pechuga de pollo filetes")).toBe("Pechuga de pollo");
      expect(repo.normalizeItemCanonical("Arroz redondo 1kg")).toBe("Arroz");
      expect(repo.normalizeItemCanonical("ARROZ EXTRA")).toBe("Arroz");
      expect(repo.normalizeItemCanonical("ACEITE OLIVA VIRGEN EXTRA")).toBe("Aceite de oliva virgen extra");
      expect(repo.normalizeItemCanonical("Aceite de oliva suave 1L")).toBe("Aceite de oliva");
      expect(repo.normalizeItemCanonical("Yogur natural pack 4")).toBe("Yogur natural");
      expect(repo.normalizeItemCanonical("Yogures naturales")).toBe("Yogur natural");
    });
  });

  describe("recordReceipt y tachado automático de la lista de la compra", () => {
    it("tacha automáticamente de la lista de la compra los productos que coinciden con el ticket", async () => {
      await repo.addShopping("Arroz redondo");
      const before = (await repo.getShopping()).find((i) => i.name === "Arroz redondo" && !i.checked);
      expect(before).toBeDefined();

      await repo.recordReceipt({
        storeId: 1,
        date: "25/10/2026",
        totalAmount: 14.5,
        items: [
          { name: "Arroz redondo", totalPrice: 1.2, category: "Despensa", isPerishable: false },
          { name: "Detergente lavadora", totalPrice: 8.5, category: "Limpieza", isPerishable: false },
          { name: "DESCUENTO EN 2ª UNIDAD", totalPrice: -1.2, category: "Descuento", isPerishable: false },
        ],
      });

      const after = (await repo.getShopping()).find((i) => i.id === before!.id);
      expect(after?.checked).toBe(true);
    });

    it("guarda la fecha real de emisión en receipts y price_history", async () => {
      const stores = await repo.getStores();
      const s = stores[0];

      await repo.recordReceipt({
        storeId: s.id,
        date: "25/10/2026 18:45:00",
        totalAmount: 3.5,
        items: [
          { name: "Leche entera fresca", totalPrice: 3.5, category: "Lácteos", isPerishable: true },
        ],
      });

      const receipts = await repo.getReceipts(5);
      const r = receipts.find((x) => x.total_amount === 3.5);
      expect(r).toBeDefined();
      expect(r?.date).toBe("2026-10-25");
    });
  });

  describe("getPriceComparisons con productos compatibles", () => {
    it("agrupa productos equivalentes entre diferentes supermercados (ej: Manzana Roja Lidl vs MANZANA GOLDEN Carrefour)", async () => {
      const stores = await repo.getStores();
      const mercadona = stores.find((s) => s.name === "Mercadona") || stores[0];
      const carrefour = stores.find((s) => s.name === "Carrefour") || stores[1];

      // Insertar en price_history con nombres crudos pero canónicamente idénticos
      await repo.recordReceipt({
        storeId: mercadona.id,
        date: isoDaysAgo(5),
        totalAmount: 1.5,
        items: [
          { name: "Manzana Roja 2 kg", totalPrice: 1.5, unitPrice: 1.5, category: "Fruta y Verdura", isPerishable: true },
        ],
      });

      await repo.recordReceipt({
        storeId: carrefour.id,
        date: isoDaysAgo(3),
        totalAmount: 2.0,
        items: [
          { name: "MANZANA GOLDEN", totalPrice: 2.0, unitPrice: 2.0, category: "Fruta y Verdura", isPerishable: true },
        ],
      });

      const comparisons = await repo.getPriceComparisons();
      const manzanaComp = comparisons.find((c) => c.item_name === "Manzana");

      expect(manzanaComp).toBeDefined();
      expect(manzanaComp?.prices).toHaveLength(2);
      expect(manzanaComp?.best_price).toBe(1.5);
      expect(manzanaComp?.max_price).toBe(2.0);
      expect(manzanaComp?.best_store).toBe(mercadona.name);
      expect(manzanaComp?.savings_percent).toBe(25);
    });
  });

  describe("updateReceiptItemCategory y explorer", () => {
    it("actualiza la categoría de un ítem y recalcula los totales mensuales", async () => {
      const stores = await repo.getStores();
      const receiptId = await repo.recordReceipt({
        storeId: stores[0].id,
        date: new Date().toISOString().slice(0, 10),
        totalAmount: 12.5,
        items: [
          { name: "Yogur Natural", totalPrice: 4.5, unitPrice: 1.5, category: "Lácteos", isPerishable: true },
          { name: "Detergente Lavadora", totalPrice: 8.0, unitPrice: 8.0, category: "Limpieza", isPerishable: false },
        ],
      });

      expect(receiptId).toBeTruthy();
      const items = await repo.getReceiptItems(receiptId!);
      const yogur = items.find((i) => i.name === "Yogur Natural");
      expect(yogur).toBeDefined();

      const expenses = await repo.updateReceiptItemCategory(yogur!.id, "Desayunos");
      expect(expenses.by_category.some((c) => c.category === "Desayunos")).toBe(true);

      const itemsUpdated = await repo.getReceiptItems(receiptId!);
      const yogurUpdated = itemsUpdated.find((i) => i.id === yogur!.id);
      expect(yogurUpdated?.category).toBe("Desayunos");
    });
  });

  describe("monthly_incomes y evolución financiera", () => {
    it("computeMonthIncomeFromList suma ingresos específicos y arrastra recurrentes", () => {
      const incomes = [
        { id: 1, month: "2026-10", source: "Nómina Kike", amount: 2400, is_recurring: true },
        { id: 2, month: "2026-10", source: "Nómina Lara", amount: 2100, is_recurring: true },
        { id: 3, month: "2026-11", source: "Nómina Kike", amount: 2500, is_recurring: true },
        { id: 4, month: "2026-11", source: "Paga Extra", amount: 1000, is_recurring: false },
      ];

      // Mes con entradas específicas
      const novTotal = repo.computeMonthIncomeFromList("2026-11", incomes);
      expect(novTotal).toBe(3500);

      // Mes sin entradas directas pero con recurrentes previas
      const dicTotal = repo.computeMonthIncomeFromList("2026-12", incomes);
      expect(dicTotal).toBe(2500); // Sólo las recurrentes del mes más reciente (2026-11: Nómina Kike)
    });

    it("addMonthlyIncome y getMonthlyIncomes guardan y recuperan ingresos", async () => {
      const id = await repo.addMonthlyIncome({
        month: "2026-11",
        source: "Nómina Test",
        amount: 2200,
        is_recurring: true,
        notes: "Nómina mensual de prueba",
      });
      expect(id).toBeGreaterThan(0);

      const list = await repo.getMonthlyIncomes("2026-11");
      const found = list.find((i) => i.id === id);
      expect(found).toBeDefined();
      expect(found?.amount).toBe(2200);
      expect(found?.source).toBe("Nómina Test");

      await repo.deleteMonthlyIncome(id);
      const afterList = await repo.getMonthlyIncomes("2026-11");
      expect(afterList.some((i) => i.id === id)).toBe(false);
    });
  });

  describe("cuentas y ahorro familiar", () => {
    it("inicializa Cuenta Conjunta (3000 €) y Cuenta de Ahorros (500 €), transfiere y revierte al borrar", async () => {
      const initial = await repo.getSavingsSnapshot();
      expect(initial.jointAccount.balance).toBe(3000);
      expect(initial.savingsAccount.balance).toBe(500);

      // Ejemplo del usuario: extra de 700 € en Conjunta -> 500 € destinados a Ahorros
      await repo.adjustJointAccountBalance(700);
      const mvId = await repo.recordSavingsMovement({
        kind: "transfer_to_savings",
        amount: 500,
        concept: "Extra diciembre → Ahorro",
        category: "Extra / Paga",
        month: "2026-12",
      });
      expect(mvId).toBeGreaterThan(0);

      const afterTransfer = await repo.getSavingsSnapshot();
      expect(afterTransfer.jointAccount.balance).toBe(3200);
      expect(afterTransfer.savingsAccount.balance).toBe(1000);
      expect(afterTransfer.byCategory.find((c) => c.category === "Extra / Paga")?.total).toBe(500);

      // Al borrar el movimiento se revierte el traspaso en ambas cuentas
      await repo.deleteSavingsMovement(mvId);
      const afterDelete = await repo.getSavingsSnapshot();
      expect(afterDelete.jointAccount.balance).toBe(3700);
      expect(afterDelete.savingsAccount.balance).toBe(500);
    });
  });

  describe("computeInsuranceCostInMonth (cobro real por plazos)", () => {
    it("cobra los seguros 3_plazos únicamente en sus 3 meses reales (sin repartir en 12 meses)", () => {
      const ford = { annual_cost: 674.24, payment_frequency: "3_plazos", renewal_date: "2026-05-27" };
      expect(repo.computeInsuranceCostInMonth(ford, "2026-05").cost).toBe(224.75);
      expect(repo.computeInsuranceCostInMonth(ford, "2026-06").cost).toBe(224.75);
      expect(repo.computeInsuranceCostInMonth(ford, "2026-07").cost).toBe(224.75);
      expect(repo.computeInsuranceCostInMonth(ford, "2026-12").cost).toBe(0);

      const lynk = { annual_cost: 705, payment_frequency: "3_plazos", renewal_date: "2026-10-13" };
      expect(repo.computeInsuranceCostInMonth(lynk, "2026-10").cost).toBe(235);
      expect(repo.computeInsuranceCostInMonth(lynk, "2026-11").cost).toBe(235);
      expect(repo.computeInsuranceCostInMonth(lynk, "2026-12").cost).toBe(235);
      expect(repo.computeInsuranceCostInMonth(lynk, "2027-01").cost).toBe(0);

      const hogar = { annual_cost: 600, payment_frequency: "anual", renewal_date: "2026-09-05" };
      expect(repo.computeInsuranceCostInMonth(hogar, "2026-09").cost).toBe(600);
      expect(repo.computeInsuranceCostInMonth(hogar, "2026-12").cost).toBe(0);
    });
  });
});
