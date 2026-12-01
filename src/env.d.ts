/// <reference path="../.astro/types.d.ts" />

type RuntimeEnv = {
  [key: string]: string | undefined;
};

declare namespace App {
  interface Locals {
    runtime?: {
      env: RuntimeEnv;
    };
  }
}

/**
 * Variables de SevenRooms que usa el servidor (proxies `/api/sevenrooms/*`).
 * Ninguna es `PUBLIC_`: el token nunca debe llegar al navegador.
 *
 * - `SEVENROOMS_TOKEN_PROVIDER_URL`: endpoint del token provider de Ventura.
 *   Por defecto: https://sr-token-provider-502154508173.us-central1.run.app
 * - `SEVENROOMS_TOKEN_API_KEY`: API key del token provider (header `X-API-Key`).
 * - `SEVENROOMS_CLIENT_ID` / `SEVENROOMS_CLIENT_SECRET`: credenciales del
 *   flujo legacy `POST /2_4/auth` (sólo si no hay API key del provider).
 */
interface ImportMetaEnv {
  readonly SEVENROOMS_TOKEN_PROVIDER_URL?: string;
  readonly SEVENROOMS_TOKEN_API_KEY?: string;
  readonly SEVENROOMS_CLIENT_ID?: string;
  readonly SEVENROOMS_CLIENT_SECRET?: string;
}
