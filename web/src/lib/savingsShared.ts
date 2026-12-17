export type SavingsAccountSlug = "joint" | "savings";

export type SavingsMovementKind =
  | "transfer_to_savings"
  | "withdraw_to_joint"
  | "direct_deposit"
  | "adjustment";

export const SAVINGS_CATEGORIES = [
  "Ahorro General",
  "Fondo de Emergencia",
  "Extra / Paga",
  "Vacaciones / Familia",
  "Inversión / Amortización",
] as const;

export interface SavingsAccount {
  id: number;
  slug: SavingsAccountSlug;
  name: string;
  balance: number;
  goal_amount: number | null;
  updated_at: string;
}

export interface SavingsMovement {
  id: number;
  month: string; // 'YYYY-MM'
  date: string; // 'YYYY-MM-DD'
  kind: SavingsMovementKind;
  amount: number;
  concept: string;
  category: string;
  member_id: number | null;
  member_name?: string | null;
  notes: string | null;
  created_at: string;
}

export interface SavingsSnapshot {
  jointAccount: SavingsAccount;
  savingsAccount: SavingsAccount;
  movements: SavingsMovement[];
  byCategory: { category: string; total: number }[];
}
