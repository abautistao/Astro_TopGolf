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
 * Catálogo de extras de la sede. El precio lo decide SIEMPRE el servidor:
 * el navegador manda el que cree, pero aquí se resuelve contra el catálogo
 * de SevenRooms (fuente autoritativa) y si no se puede resolver se rechaza
 * la reserva en vez de confiar en el cliente.
 */
type CatalogEntry = { price: number; min: number; max: number };

const CATALOG_TTL_MS = 5 * 60 * 1000;

let catalogCache: {
  venueId: string;
  expiresAt: number;
  entries: Map<string, CatalogEntry>;
} | null = null;

async function loadUpgradeCatalog(
  venueId: string,
  token: string,
): Promise<Map<string, CatalogEntry>> {
  if (catalogCache && catalogCache.venueId === venueId && Date.now() < catalogCache.expiresAt) {
    return catalogCache.entries;
  }

  const headers = { Authorization: token };
  const entries = new Map<string, CatalogEntry>();

  const catRes = await fetch(
    `${SEVENROOMS_API}/upgrade_categories?venue_id=${encodeURIComponent(venueId)}`,
    { headers },
  );
  if (!catRes.ok) {
    throw new Error(`SevenRooms upgrade_categories failed: ${catRes.status}`);
  }

  const catJson: any = await catRes.json().catch(() => ({}));
  const categories: any[] = Array.isArray(catJson?.data?.upgrade_categories)
    ? catJson.data.upgrade_categories
    : [];

  for (const category of categories.slice(0, 25)) {
    const categoryId = category?.id;
    if (!categoryId) continue;

    const upRes = await fetch(
      `${SEVENROOMS_API}/upgrade_categories/${encodeURIComponent(String(categoryId))}/upgrades`,
      { headers },
    );
    if (!upRes.ok) continue;

    const upJson: any = await upRes.json().catch(() => ({}));
    const ups: any[] = Array.isArray(upJson?.data?.upgrades) ? upJson.data.upgrades : [];

    for (const up of ups) {
      const id = up?.id ?? up?.upgrade_id;
      if (!id) continue;
      const price = Number(up.price ?? up.base_price ?? up.total_cost ?? 0);
      entries.set(String(id), {
        price: Number.isFinite(price) ? Math.max(0, price) : 0,
        min: Number(up.minimum_quantity_required) || 1,
        max: Number(up.maximum_quantity_allowed) || 0,
      });
    }
  }

  catalogCache = { venueId, expiresAt: Date.now() + CATALOG_TTL_MS, entries };
  return entries;
}

/**
 * Un solo objeto JSON con una clave por extra:
 * {"id1":{"price":0,"quantity":1},"id2":{"price":0,"quantity":1}}.
 * Unir varios objetos con coma produce JSON inválido y la reserva se rechaza.
 * El `price` es el del catálogo de la sede, nunca el que declara el navegador.
 */
function buildUpgradeInventories(
  resolved: Record<string, { price: number; quantity: number }>,
): string | null {
  const keys = Object.keys(resolved);
  if (keys.length === 0) return null;
  return JSON.stringify(resolved);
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

    const requested: UpgradeInput[] = Array.isArray(upgrades)
      ? (upgrades as UpgradeInput[]).filter((u) => u && isValidId(u.id))
      : [];

    let upgradeInventories: string | null = null;
    if (requested.length > 0) {
      const catalog = await loadUpgradeCatalog(venue_id, token);
      const resolved: Record<string, { price: number; quantity: number }> = {};

      for (const raw of requested) {
        const entry = catalog.get(String(raw.id));
        if (!entry) {
          return jsonError(
            "No pudimos verificar el precio de uno de los extras seleccionados.",
            400,
          );
        }

        const quantity = Math.max(1, Math.min(99, Math.floor(Number(raw.quantity) || 1)));
        if (quantity < entry.min || (entry.max > 0 && quantity > entry.max)) {
          return jsonError("La cantidad de un extra no es válida para este venue.", 400);
        }

        resolved[String(raw.id)] = { price: entry.price, quantity };
      }

      upgradeInventories = buildUpgradeInventories(resolved);
    }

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
