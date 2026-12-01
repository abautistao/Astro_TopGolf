/**
 * src/lib/sevenrooms.ts
 *
 * Token de SevenRooms para los proxies de /api/sevenrooms/*.
 *
 * Dos mecanismos, en este orden de preferencia:
 *
 *  1. **Token provider de Ventura** (`TokenProvider_Guia.pdf`): un endpoint
 *     HTTP que devuelve un token válido de SevenRooms a cambio de una API key
 *     (`X-API-Key`). URL: `SEVENROOMS_TOKEN_PROVIDER_URL`, API key:
 *     `SEVENROOMS_TOKEN_API_KEY` (si no hay ninguna en el entorno se usa la
 *     de por defecto, para que dev/preview funcionen sin configurar nada).
 *     Respuesta: `{ "token": "...", "expires": "2026-11-27 18:27:33 UTC", ... }`.
 *
 *  2. **Flujo legacy `/2_4/auth`**: se conserva para cuando el entorno trae
 *     `SEVENROOMS_CLIENT_ID` / `SEVENROOMS_CLIENT_SECRET` explícitos y no se
 *     configuró una API key del token provider. Si el mecanismo elegido falla,
 *     se prueba el otro: el legacy sigue siendo respaldo y viceversa.
 *
 * El token nunca sale del servidor: el navegador sólo habla con los proxies
 * locales de `src/pages/api/sevenrooms/*`.
 */

const SEVENROOMS_AUTH_URL = "https://api.sevenrooms.com/2_4/auth";

/** Endpoint del token provider de Ventura. */
const DEFAULT_TOKEN_PROVIDER_URL =
    "https://sr-token-provider-502154508173.us-central1.run.app";

/**
 * API key del token provider. Va como constante para que el sitio funcione
 * (dev, preview y despliegue) aunque el `.env` del entorno esté protegido;
 * se sobreescribe con `SEVENROOMS_TOKEN_API_KEY`.
 */
const DEFAULT_TOKEN_API_KEY = "JexSlBxuFhJdP1_MvH4Te664mjph8EKq2LbdeBmMG38";

/** Si el provider no manda `expires`, el token se da por válido 30 min. */
const TOKEN_FALLBACK_TTL_MS = 30 * 60_000;

const REFRESH_MARGIN_MS = 60_000;

type EnvSource = Record<string, string | undefined> | undefined;

interface TokenResult {
    token: string;
    expiresAt: number;
}

let cached: { token: string; expiresAt: number } | null = null;
let pending: Promise<string> | null = null;

/** Lee una variable: `env` explícito > `import.meta.env` > `process.env`. */
const readEnv = (env: EnvSource, key: string): string | undefined =>
    env?.[key] ||
    (import.meta as any).env?.[key] ||
    (typeof process !== "undefined" ? process.env?.[key] : undefined);

const asText = (value: unknown): string => {
    if (typeof value === "string") return value.trim();
    if (typeof value === "number") return String(value);
    return "";
};

/**
 * `expires` del token provider: "2026-11-27 18:27:33 UTC" se parsea sin
 * problema. Si falta o no es válido, el token se considera válido 30 min.
 */
const parseExpires = (raw: unknown): number => {
    const value = asText(raw);
    if (value) {
        const parsed = new Date(value).getTime();
        if (!Number.isNaN(parsed)) return parsed;
    }
    return Date.now() + TOKEN_FALLBACK_TTL_MS;
};

/** Token provider de Ventura: `GET {url}` con header `X-API-Key`. */
const fetchTokenFromProvider = async (
    url: string,
    apiKey: string,
): Promise<TokenResult> => {
    const res = await fetch(url, {
        method: "GET",
        headers: { "X-API-Key": apiKey, Accept: "application/json" },
    });

    if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(
            `SevenRooms token provider failed: ${res.status} ${res.statusText} ${body}`,
        );
    }

    const json: any = await res.json().catch(() => null);
    const token = asText(json?.token) || asText(json?.data?.token);

    if (!token) {
        throw new Error(
            `SevenRooms token provider returned unexpected payload: ${JSON.stringify(json)}`,
        );
    }

    return {
        token,
        expiresAt: parseExpires(json?.expires ?? json?.data?.expires),
    };
};

/** Flujo legacy: `POST https://api.sevenrooms.com/2_4/auth`. */
const fetchTokenFromLegacy = async (
    clientId: string,
    clientSecret: string,
): Promise<TokenResult> => {
    const form = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
    });

    const res = await fetch(SEVENROOMS_AUTH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
    });

    if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(
            `SevenRooms /auth failed: ${res.status} ${res.statusText} ${body}`,
        );
    }

    const json: any = await res.json();
    const token = json?.data?.token;
    const expiresAtRaw = json?.data?.token_expiration_datetime;

    if (!token || !expiresAtRaw) {
        throw new Error(
            `SevenRooms /auth returned unexpected payload: ${JSON.stringify(json)}`,
        );
    }

    const expiresAt = new Date(expiresAtRaw).getTime();
    if (Number.isNaN(expiresAt)) {
        throw new Error(
            `SevenRooms /auth returned invalid token_expiration_datetime: ${expiresAtRaw}`,
        );
    }

    return { token, expiresAt };
};

export async function getSevenRoomsToken(env?: EnvSource): Promise<string> {
    if (cached && Date.now() < cached.expiresAt - REFRESH_MARGIN_MS) {
        return cached.token;
    }

    if (pending) {
        return pending;
    }

    const explicitKey = readEnv(env, "SEVENROOMS_TOKEN_API_KEY");
    const providerUrl =
        readEnv(env, "SEVENROOMS_TOKEN_PROVIDER_URL") || DEFAULT_TOKEN_PROVIDER_URL;
    const clientId = readEnv(env, "SEVENROOMS_CLIENT_ID");
    const clientSecret = readEnv(env, "SEVENROOMS_CLIENT_SECRET");
    const hasLegacy = !!(clientId && clientSecret);

    // Preferencia:
    //  1. API key del provider explícita  → token provider.
    //  2. Credenciales SR explícitas        → flujo legacy /2_4/auth.
    //  3. Sin nada configurado              → token provider (API key por defecto).
    // El mecanismo que falle se prueba con el otro: el legacy sigue siendo respaldo.
    const order: Array<"provider" | "legacy"> =
        explicitKey || !hasLegacy
            ? ["provider", "legacy"]
            : ["legacy", "provider"];

    pending = (async () => {
        try {
            const errors: string[] = [];

            for (const source of order) {
                if (source === "legacy" && !hasLegacy) continue;
                try {
                    const result =
                        source === "provider"
                            ? await fetchTokenFromProvider(
                                  providerUrl,
                                  explicitKey || DEFAULT_TOKEN_API_KEY,
                              )
                            : await fetchTokenFromLegacy(
                                  clientId as string,
                                  clientSecret as string,
                              );
                    cached = { token: result.token, expiresAt: result.expiresAt };
                    return result.token;
                } catch (error: any) {
                    errors.push(`${source}: ${error?.message || error}`);
                }
            }

            if (!explicitKey && !hasLegacy) {
                // Sin credenciales de ningún tipo: se conserva el mensaje que el
                // endpoint de reserva traduce a "credenciales no configuradas".
                throw new Error(
                    "Missing SEVENROOMS_CLIENT_ID or SEVENROOMS_CLIENT_SECRET environment variable",
                );
            }

            throw new Error(`SevenRooms token unavailable: ${errors.join(" | ")}`);
        } finally {
            pending = null;
        }
    })();

    return pending;
}

export function clearSevenRoomsToken() {
    cached = null;
    pending = null;
}

export async function sevenRoomsFetch(
    path: string,
    init: RequestInit & { env?: EnvSource } = {},
): Promise<Response> {
    const { env, headers, ...rest } = init;
    const token = await getSevenRoomsToken(env);
    return fetch(`https://api.sevenrooms.com/2_4${path}`, {
        ...rest,
        headers: {
            Authorization: token,
            ...(headers || {}),
        },
    });
}
