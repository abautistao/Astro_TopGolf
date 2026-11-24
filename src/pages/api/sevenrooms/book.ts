export const prerender = false;

import type { APIRoute } from "astro";
import { getSevenRoomsToken } from "../../../lib/sevenrooms";

/**
 * Reserva en SevenRooms — PUT /venues/{venue_id}/book
 *
 * Contrato con el cliente (src/lib/sevenrooms-booking.ts): JSON plano.
 * Traducción al body form-urlencoded que exige la API, conforme a
 * /home/efrenpech/Descargas/venue_reference.json:
 *  - `upgrade_inventories` es UN objeto JSON con una entrada por extra
 *    ({"id1":{"price":0,"quantity":1},"id2":{"price":0,"quantity":1}}).
 *  - `access_persistent_id` sí se envía: es el identificador del slot
 *    devuelto por la llamada de availability.
 *  - `payment_subtotal` NO existe en la API y por eso no se manda.
 */

const PAYLINK_CANCEL_MINUTES = 60;
const PAYLINK_NOTE = "Enlace de pago seguro para tu reserva.";

const SEVENROOMS_API = "https://api.sevenrooms.com/2_4";

type UpgradeInput = {
  id?: unknown;
  quantity?: unknown;
  price?: unknown;
};

function isValidId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

function jsonError(message: string, status: number) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Un solo objeto JSON con una clave por extra. Unir varios objetos con
 * coma produce JSON inválido y la reserva se rechaza.
 */
function buildUpgradeInventories(upgrades: unknown): string | null {
  if (!Array.isArray(upgrades) || upgrades.length === 0) return null;

  const inventories: Record<string, { price: number; quantity: number }> = {};

  for (const raw of upgrades as UpgradeInput[]) {
    if (!raw || !isValidId(raw.id)) continue;
    const quantity = Math.max(1, Math.min(99, Math.floor(Number(raw.quantity) || 1)));
    const price = Math.max(0, Number(raw.price) || 0);
    inventories[raw.id] = { price, quantity };
  }

  const keys = Object.keys(inventories);
  if (keys.length === 0) return null;

  return JSON.stringify(inventories);
}

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const body = await request.json().catch(() => ({}));
    const {
      venue_id,
      date,
      time,
      party_size,
      first_name,
      last_name,
      email,
      phone,
      notes,
      access_persistent_id,
      upgrades,
    } = (body ?? {}) as Record<string, unknown>;

    if (!isValidId(venue_id)) {
      return jsonError("Missing or invalid venue_id", 400);
    }

    const partySize = Number(party_size);
    if (
      !date ||
      !time ||
      !Number.isFinite(partySize) ||
      partySize < 1 ||
      !first_name ||
      !last_name ||
      !phone
    ) {
      return jsonError("Missing required fields", 400);
    }

    const token = await getSevenRoomsToken(locals.runtime?.env);

    const form = new URLSearchParams();
    form.set("date", String(date));
    form.set("time", String(time));
    form.set("party_size", String(Math.floor(partySize)));
    form.set("first_name", String(first_name));
    form.set("last_name", String(last_name));
    form.set("phone", String(phone));

    if (email) {
      form.set("email", String(email));
      form.set("payment_by_paylink", "true");
      form.set("paylink_email", String(email));
      form.set("paylink_cancel_time", String(PAYLINK_CANCEL_MINUTES));
      form.set("paylink_note", PAYLINK_NOTE);
    }

    if (notes) {
      form.set("notes", String(notes));
    }

    // Identificador del slot devuelto por availability: sin él la reserva
    // no queda ligada a la hora elegida.
    if (access_persistent_id) {
      form.set("access_persistent_id", String(access_persistent_id));
    }

    const upgradeInventories = buildUpgradeInventories(upgrades);
    if (upgradeInventories) {
      form.set("upgrade_inventories", upgradeInventories);
    }

    const upstream = `${SEVENROOMS_API}/venues/${encodeURIComponent(venue_id)}/book`;

    const res = await fetch(upstream, {
      method: "PUT",
      headers: {
        Authorization: token,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form,
    });

    const data: any = await res.json().catch(() => ({}));

    if (!res.ok || (typeof data?.status === "number" && data.status >= 400)) {
      // No se devuelve el body enviado: contiene PII del huésped.
      return jsonError(data?.msg || "SevenRooms booking failed", res.status || 400);
    }

    return new Response(
      JSON.stringify({
        success: true,
        reservation: data?.data ?? null,
        paylink: email ? { sent_to: String(email) } : null,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (error: any) {
    const message =
      error?.message === "Missing SEVENROOMS_CLIENT_ID or SEVENROOMS_CLIENT_SECRET environment variable"
        ? "SevenRooms credentials are not configured on this server"
        : error?.message || "Internal server error";

    return jsonError(message, 500);
  }
};
