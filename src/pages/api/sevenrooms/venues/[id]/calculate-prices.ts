export const prerender = false;

import type { APIRoute } from "astro";
import { getSevenRoomsToken } from "../../../../../lib/sevenrooms";

/**
 * Cálculo de precios — POST /venues/{venue_id}/calculate_prices
 *
 * Devuelve el desglose real de SevenRooms para un slot (subtotal, impuesto,
 * propina, cargos y total) para que el servidor o el cliente puedan
 * comprobar que el total que se muestra es el que la sede cobra.
 *
 * El body se reenvía tal cual lo manda el cliente (JSON), con los campos que
 * la API documenta: `date`, `time`, `party_size`, `access_persistent_id` y
 * `upsells`.
 */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;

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

    const date = typeof body?.date === "string" ? body.date : "";
    const time = typeof body?.time === "string" ? body.time : "";
    const partySize = Number(body?.party_size);
    const accessPersistentId =
      typeof body?.access_persistent_id === "string" ? body.access_persistent_id : "";

    if (!date || !time || !Number.isFinite(partySize) || partySize < 1 || !accessPersistentId) {
      return new Response(
        JSON.stringify({
          error: "Missing required fields (date, time, party_size, access_persistent_id)",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }

    const payload: Record<string, unknown> = {
      date,
      time,
      party_size: Math.floor(partySize),
      access_persistent_id: accessPersistentId,
    };
    if (Array.isArray(body?.upsells)) payload.upsells = body.upsells;

    const env = locals.runtime?.env;
    const token = await getSevenRoomsToken(env);

    const upstream = `https://api.sevenrooms.com/2_4/venues/${encodeURIComponent(id)}/calculate_prices`;

    const res = await fetch(upstream, {
      method: "POST",
      headers: {
        Authorization: token,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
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
