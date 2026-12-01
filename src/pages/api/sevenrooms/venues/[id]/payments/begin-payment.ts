export const prerender = false;

import type { APIRoute } from "astro";
import { getSevenRoomsToken } from "../../../../../../lib/sevenrooms";

/**
 * Inicio del pago con tarjeta — POST /venues/{venue_id}/payments/begin_payment
 *
 * Crea el PaymentIntent en Stripe y devuelve el `client_secret` con el que el
 * navegador confirma el cobro (`stripe.confirmCardPayment`). La API de
 * SevenRooms exige `application/x-www-form-urlencoded` con `amount` en
 * CENTAVOS.
 *
 * El monto lo calcula el sitio (el total mostrado en el paso 4) y esta ruta
 * sólo lo reenvía: nunca decide el precio.
 */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;

/** Mínimo de $1.00 (100 centavos): SevenRooms no acepta importes menores. */
const MIN_AMOUNT_CENTS = 100;

export const POST: APIRoute = async ({ request, locals, params }) => {
  try {
    const id = params.id;
    if (!id) {
      return new Response(JSON.stringify({ error: "Missing venue id" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (!ID_PATTERN.test(id)) {
      return new Response(JSON.stringify({ error: "Invalid venue id" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const rawAmount = body?.amount;
    // El importe es un entero en CENTAVOS: se exige un número JSON (no
    // texto) para no interpretar cosas como "45000.50" o "1e5".
    const amount = typeof rawAmount === "number" ? rawAmount : NaN;
    if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount < MIN_AMOUNT_CENTS) {
      return new Response(
        JSON.stringify({ error: "Amount must be an integer of cents (>= 100)" }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }

    const env = locals.runtime?.env;
    const token = await getSevenRoomsToken(env);

    const upstream = `https://api.sevenrooms.com/2_4/venues/${encodeURIComponent(id)}/payments/begin_payment`;

    const res = await fetch(upstream, {
      method: "POST",
      headers: {
        Authorization: token,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ amount: String(amount) }),
    });

    const json: any = await res.json().catch(() => ({}));

    if (!res.ok || (typeof json?.status === "number" && json.status >= 400)) {
      return new Response(
        JSON.stringify({ error: json?.msg || json?.message || "SevenRooms begin_payment failed" }),
        { status: res.status || 400, headers: { "Content-Type": "application/json" } },
      );
    }

    return new Response(JSON.stringify({ status: 200, data: json?.data ?? null }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e.message || "Internal error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
};
