export const prerender = false;

import type { APIRoute } from "astro";
import { getSevenRoomsToken } from "../../../../../../lib/sevenrooms";

/**
 * Datos de cobro de la sede — GET /venues/{venue_id}/payments/payout_profile
 *
 * Devuelve las credenciales públicas que el navegador necesita para el pago
 * con tarjeta en línea (Stripe):
 *  - `payment_system` ("STRIPE")
 *  - `account_id` (cuenta conectada de Stripe de la sede)
 *  - `sevenrooms_public_key` (clave pública de Stripe: NO es un secreto)
 *
 * El token de SevenRooms nunca sale del servidor: el navegador pide este
 * proxy y recibe sólo la clave pública.
 */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;

export const GET: APIRoute = async ({ locals, params }) => {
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

    const env = locals.runtime?.env;
    const token = await getSevenRoomsToken(env);

    const upstream = `https://api.sevenrooms.com/2_4/venues/${encodeURIComponent(id)}/payments/payout_profile`;

    const res = await fetch(upstream, {
      headers: { Authorization: token, Accept: "application/json" },
    });

    const data = await res.json().catch(() => ({}));
    return new Response(JSON.stringify(data), {
      status: res.status,
      headers: { "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e.message || "Internal error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
};
