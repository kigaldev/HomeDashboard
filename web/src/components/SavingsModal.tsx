"use client";

import { useState, useRef, useEffect, useTransition } from "react";
import {
  recordSavingsMovementAction,
  updateSavingsAccountBalanceAction,
} from "@/app/actions";
import {
  SAVINGS_CATEGORIES,
  type SavingsMovementKind,
} from "@/lib/savingsShared";
import type { Member } from "@/lib/repo";

export type SavingsModalMode =
  | "transfer_to_savings"
  | "withdraw_to_joint"
  | "direct_deposit"
  | "adjust_joint"
  | "adjust_savings";

export function SavingsModal({
  isOpen,
  mode,
  onClose,
  members = [],
  defaultMonth,
  jointBalance = 3000,
  savingsBalance = 500,
  savingsGoal = 10000,
}: {
  isOpen: boolean;
  mode: SavingsModalMode;
  onClose: () => void;
  members?: Member[];
  defaultMonth?: string;
  jointBalance?: number;
  savingsBalance?: number;
  savingsGoal?: number | null;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [amount, setAmount] = useState("");
  const [concept, setConcept] = useState("");
  const [category, setCategory] = useState<string>(SAVINGS_CATEGORIES[0]);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [memberId, setMemberId] = useState<number | null>(null);
  const [goalAmount, setGoalAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const isBalanceEdit = mode === "adjust_joint" || mode === "adjust_savings";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) dialog.showModal();
      setError(null);
      setDate(new Date().toISOString().slice(0, 10));
      setNotes("");

      if (mode === "transfer_to_savings") {
        setAmount("");
        setConcept("Aportación a Cuenta de Ahorros");
        setCategory("Ahorro General");
      } else if (mode === "withdraw_to_joint") {
        setAmount("");
        setConcept("Traspaso de Ahorros a Cuenta Conjunta");
        setCategory("Ahorro General");
      } else if (mode === "direct_deposit") {
        setAmount("");
        setConcept("Ingreso directo en Cuenta de Ahorros");
        setCategory("Extra / Paga");
      } else if (mode === "adjust_joint") {
        setAmount(String(jointBalance));
        setConcept("Actualización de saldo en Cuenta Conjunta");
        setGoalAmount("");
      } else if (mode === "adjust_savings") {
        setAmount(String(savingsBalance));
        setConcept("Actualización de saldo en Cuenta de Ahorros");
        setGoalAmount(savingsGoal ? String(savingsGoal) : "10000");
      }
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen, mode, jointBalance, savingsBalance, savingsGoal]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isInside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!isInside) onClose();
    };

    dialog.addEventListener("click", handleBackdropClick);
    return () => dialog.removeEventListener("click", handleBackdropClick);
  }, [onClose]);

  const titleMap: Record<SavingsModalMode, string> = {
    transfer_to_savings: "Mover de Cuenta Conjunta a Ahorros",
    withdraw_to_joint: "Retirar de Ahorros a Cuenta Conjunta",
    direct_deposit: "Ingreso directo en Cuenta de Ahorros",
    adjust_joint: "Actualizar Saldo · Cuenta Conjunta",
    adjust_savings: "Actualizar Saldo · Cuenta de Ahorros",
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanAmt = parseFloat(amount.replace(",", "."));
    if (isNaN(cleanAmt) || (isBalanceEdit ? cleanAmt < 0 : cleanAmt <= 0)) {
      setError(isBalanceEdit ? "Introduce un saldo válido (0 € o mayor)" : "Introduce un importe válido superior a 0 €");
      return;
    }

    setError(null);
    startTransition(async () => {
      try {
        if (isBalanceEdit) {
          const slug = mode === "adjust_joint" ? "joint" : "savings";
          const cleanGoal = goalAmount ? parseFloat(goalAmount.replace(",", ".")) : null;
          await updateSavingsAccountBalanceAction(slug, cleanAmt, {
            goal_amount: slug === "savings" && cleanGoal && !isNaN(cleanGoal) ? cleanGoal : null,
            concept: concept.trim() || undefined,
          });
        } else {
          const monthStr = defaultMonth || date.slice(0, 7);
          await recordSavingsMovementAction({
            kind: mode as SavingsMovementKind,
            amount: cleanAmt,
            concept: concept.trim() || titleMap[mode],
            category,
            date,
            month: monthStr,
            member_id: memberId,
            notes: notes.trim() || undefined,
          });
        }
        onClose();
      } catch (err: any) {
        setError(err?.message || "Error al guardar el movimiento de ahorro");
      }
    });
  };

  return (
    <dialog
      ref={dialogRef}
      style={{
        padding: 0,
        borderRadius: "20px",
        border: "1px solid var(--apple-border)",
        background: "var(--apple-surface)",
        color: "var(--apple-text)",
        maxWidth: "490px",
        width: "92%",
        margin: "auto",
        boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.55)",
      }}
    >
      <div style={{ padding: "1.4rem 1.5rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "1.08rem", fontWeight: 700 }}>
              🏦 {titleMap[mode]}
            </h3>
            <p style={{ margin: "0.2rem 0 0", fontSize: "0.75rem", color: "var(--apple-text-secondary)" }}>
              Conjunta actual: <strong>{jointBalance.toFixed(2)} €</strong> · Ahorros actual:{" "}
              <strong style={{ color: "#64d2ff" }}>{savingsBalance.toFixed(2)} €</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--apple-text-secondary)",
              fontSize: "1.2rem",
              cursor: "pointer",
            }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div>
            <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 600, marginBottom: "0.3rem" }}>
              {isBalanceEdit ? "Nuevo saldo real de la cuenta (€)" : "Importe (€)"}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={isBalanceEdit ? "3000.00" : "500.00"}
              required
              autoFocus
              style={{
                width: "100%",
                padding: "0.6rem 0.8rem",
                borderRadius: "10px",
                border: "1px solid var(--apple-border)",
                background: "var(--apple-surface-secondary)",
                color: "var(--apple-text)",
                fontSize: "1rem",
                fontWeight: 700,
              }}
            />
          </div>

          {!isBalanceEdit && (
            <div>
              <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                Categoría de Ahorro
              </label>
              <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                {SAVINGS_CATEGORIES.map((cat) => {
                  const active = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      style={{
                        padding: "0.3rem 0.65rem",
                        borderRadius: "999px",
                        fontSize: "0.74rem",
                        fontWeight: 600,
                        border: active ? "1px solid rgba(100, 210, 255, 0.7)" : "1px solid var(--apple-border)",
                        background: active ? "rgba(100, 210, 255, 0.16)" : "var(--apple-surface-secondary)",
                        color: active ? "#64d2ff" : "var(--apple-text-secondary)",
                        cursor: "pointer",
                      }}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 600, marginBottom: "0.3rem" }}>
              Concepto
            </label>
            <input
              type="text"
              value={concept}
              onChange={(e) => setConcept(e.target.value)}
              placeholder="Ej. Parte del extra de diciembre"
              required
              style={{
                width: "100%",
                padding: "0.55rem 0.75rem",
                borderRadius: "10px",
                border: "1px solid var(--apple-border)",
                background: "var(--apple-surface-secondary)",
                color: "var(--apple-text)",
                fontSize: "0.86rem",
              }}
            />
          </div>

          {!isBalanceEdit && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 600, marginBottom: "0.3rem" }}>
                  Fecha
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "0.5rem 0.65rem",
                    borderRadius: "10px",
                    border: "1px solid var(--apple-border)",
                    background: "var(--apple-surface-secondary)",
                    color: "var(--apple-text)",
                    fontSize: "0.84rem",
                  }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 600, marginBottom: "0.3rem" }}>
                  Responsable
                </label>
                <select
                  value={memberId ?? ""}
                  onChange={(e) => setMemberId(e.target.value ? Number(e.target.value) : null)}
                  style={{
                    width: "100%",
                    padding: "0.5rem 0.65rem",
                    borderRadius: "10px",
                    border: "1px solid var(--apple-border)",
                    background: "var(--apple-surface-secondary)",
                    color: "var(--apple-text)",
                    fontSize: "0.84rem",
                  }}
                >
                  <option value="">Ambos / Familiar</option>
                  {members
                    .filter((m) => m.role === "adult")
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.emoji} {m.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>
          )}

          {mode === "adjust_savings" && (
            <div>
              <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 600, marginBottom: "0.3rem" }}>
                Objetivo de ahorro (€, opcional)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={goalAmount}
                onChange={(e) => setGoalAmount(e.target.value)}
                placeholder="10000"
                style={{
                  width: "100%",
                  padding: "0.5rem 0.75rem",
                  borderRadius: "10px",
                  border: "1px solid var(--apple-border)",
                  background: "var(--apple-surface-secondary)",
                  color: "var(--apple-text)",
                  fontSize: "0.86rem",
                }}
              />
            </div>
          )}

          {!isBalanceEdit && (
            <div>
              <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 600, marginBottom: "0.3rem" }}>
                Notas (opcional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ej. Extra de 700 € -> 500 € a ahorro"
                style={{
                  width: "100%",
                  padding: "0.5rem 0.75rem",
                  borderRadius: "10px",
                  border: "1px solid var(--apple-border)",
                  background: "var(--apple-surface-secondary)",
                  color: "var(--apple-text)",
                  fontSize: "0.84rem",
                }}
              />
            </div>
          )}

          {error && (
            <div style={{ fontSize: "0.78rem", color: "var(--apple-red)", fontWeight: 600 }}>
              ⚠️ {error}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "0.4rem" }}>
            <button type="button" onClick={onClose} className="btn-secondary" style={{ fontSize: "0.82rem", padding: "0.45rem 0.95rem" }}>
              Cancelar
            </button>
            <button type="submit" disabled={isPending} className="btn-primary" style={{ fontSize: "0.82rem", padding: "0.45rem 1rem" }}>
              {isPending ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
