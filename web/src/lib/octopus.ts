import "server-only";
import { getEffectiveConnectionsConfig } from "./connectionsConfig";

export type OctopusAccountSnapshot = {
  accountNumber: string;
  solarWalletEur: number;
  accountBalanceEur: number;
  lastUpdated: string;
};

export type OctopusResult = {
  configured: boolean;
  data: OctopusAccountSnapshot | null;
  error: string | null;
};

const CACHE_TTL_MS = 15 * 60 * 1000;
const KRAKEN_ENDPOINT = "https://api.oees-kraken.energy/v1/graphql/";
const g = globalThis as unknown as {
  __octopusCache?: { at: number; result: OctopusResult };
};

export function invalidateOctopusCache() {
  g.__octopusCache = undefined;
}

/**
 * Conector Cloud de lectura para Octopus Energy España (API Kraken GraphQL).
 * Lee credenciales desde Ajustes del Hogar o variables de entorno OCTOPUS_*.
 */
export async function getOctopusSnapshot(): Promise<OctopusResult> {
  const effective = await getEffectiveConnectionsConfig();
  const email = effective.values.octopusEmail.trim();
  const password = effective.secrets.octopusPassword.trim();
  const configuredAccount = effective.values.octopusAccountNumber.trim();

  if (!email || !password) {
    return { configured: false, data: null, error: null };
  }

  if (g.__octopusCache && Date.now() - g.__octopusCache.at < CACHE_TTL_MS) {
    return g.__octopusCache.result;
  }

  try {
    // 1. Autenticación Kraken (JWT)
    const tokenRes = await fetch(KRAKEN_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        query: `
          mutation obtainKrakenToken($input: ObtainJSONWebTokenInput!) {
            obtainKrakenToken(input: $input) {
              token
            }
          }
        `,
        variables: { input: { email, password } },
      }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });

    if (!tokenRes.ok) {
      return { configured: true, data: null, error: `Octopus auth HTTP ${tokenRes.status}` };
    }

    const tokenJson = (await tokenRes.json()) as {
      data?: { obtainKrakenToken?: { token?: string } };
      errors?: { message?: string }[];
    };

    const jwt = tokenJson?.data?.obtainKrakenToken?.token;
    if (!jwt) {
      const msg = tokenJson?.errors?.[0]?.message || "Credenciales de Octopus Energy rechazadas";
      return { configured: true, data: null, error: msg };
    }

    // 2. Consulta de cuenta y ledgers (Solar Wallet + saldo)
    const accountQuery = configuredAccount
      ? `
        query getAccount($accountNumber: String!) {
          account(accountNumber: $accountNumber) {
            number
            balance
            ledgers {
              ledgerType
              balance
            }
          }
        }
      `
      : `
        query viewerAccount {
          viewer {
            accounts {
              number
              balance
              ledgers {
                ledgerType
                balance
              }
            }
          }
        }
      `;

    const dataRes = await fetch(KRAKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: jwt,
      },
      body: JSON.stringify({
        query: accountQuery,
        variables: configuredAccount ? { accountNumber: configuredAccount } : undefined,
      }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });

    if (!dataRes.ok) {
      return { configured: true, data: null, error: `Octopus API HTTP ${dataRes.status}` };
    }

    const dataJson = (await dataRes.json()) as {
      data?: {
        account?: { number?: string; balance?: number; ledgers?: { ledgerType?: string; balance?: number }[] };
        viewer?: {
          accounts?: { number?: string; balance?: number; ledgers?: { ledgerType?: string; balance?: number }[] }[];
        };
      };
      errors?: { message?: string }[];
    };

    const acc = dataJson?.data?.account ?? dataJson?.data?.viewer?.accounts?.[0];
    if (!acc) {
      return {
        configured: true,
        data: null,
        error: dataJson?.errors?.[0]?.message || "No se encontró ninguna cuenta en Octopus Energy",
      };
    }

    const ledgers = acc.ledgers ?? [];
    const walletLedger = ledgers.find((l) =>
      String(l.ledgerType || "").toUpperCase().includes("SOLAR") ||
      String(l.ledgerType || "").toUpperCase().includes("WALLET"),
    );

    // Kraken suele devolver saldos en céntimos enteros (ej. 1250 = 12,50 €)
    const toEur = (raw?: number) => {
      const val = Number(raw ?? 0);
      return Number((Math.abs(val) >= 100 || Number.isInteger(val) ? val / 100 : val).toFixed(2));
    };

    const result: OctopusResult = {
      configured: true,
      data: {
        accountNumber: acc.number || configuredAccount || "Octopus",
        solarWalletEur: walletLedger ? toEur(walletLedger.balance) : 0,
        accountBalanceEur: toEur(acc.balance),
        lastUpdated: new Date().toISOString(),
      },
      error: null,
    };

    g.__octopusCache = { at: Date.now(), result };
    return result;
  } catch (err) {
    return {
      configured: true,
      data: null,
      error: err instanceof Error ? err.message : "Error conectando con Octopus Energy",
    };
  }
}
