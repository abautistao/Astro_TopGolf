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
 *
 * Hay DOS flujos de pago y cada uno manda su propio grupo de campos:
 *  - "paylink" (por defecto): la reserva se crea con `payment_by_paylink` y
 *    SevenRooms manda el enlace de pago al correo del huésped.
 *  - "stripe": el huésped ya pagó con tarjeta en el paso 4, así que NO se
 *    crea paylink; se manda `payment_instrument_token` (el PaymentIntent) y,
 *    si la reserva se crea bien, el cargo se registra en la reserva con
 *    POST /reservations/{id}/add_charge.
 *
 * `payment_subtotal` (centavos) se manda en LOS DOS flujos: SevenRooms lo
 * valida siempre y lo compara contra el subtotal de la reserva. Si no viaja,
 * la reserva se rechaza con `Invalid payment_subtotal value: None != 80000`.
 * El valor autoritativo sale de `POST /venues/{venue_id}/calculate_prices`
 * (`total_costs.reservation_subtotal`). Los extras se declaran en
 * `upgrade_inventories` y además se SUMAN a `payment_subtotal`: el paylink
 * cobra la suma de los campos `payment_*`, no los upgrades por sí solos.
 */

const PAYLINK_CANCEL_MINUTES = 60;
const PAYLINK_NOTE = "Enlace de pago seguro para tu reserva.";

const SEVENROOMS_API = "https://api.sevenrooms.com/2_4";

type UpgradeInput = {
  id?: unknown;
  quantity?: unknown;
  price?: unknown;
};

/**
 * Los ids de SevenRooms son alfanuméricos (a veces con guiones o guiones
 * bajos) y MUY largos: `venue_id` 68, `venue_group_id` 75,
 * `upgrade_category` 108 y `upgrade` 120 caracteres. Por eso el límite es
 * 256 y no 64: con 64 los ids reales se rechazaban y los extras elegidos
 * se perdían en silencio. Cualquier otra cosa —`..`, `.`, `/`, `?`, `#`—
 * se rechaza antes de tocar la API.
 */
function isValidId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(value);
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

/** Fecha de cumpleaños en el formato que espera la API: `YYYY-MM-DD`. */
function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/**
 * Registra en SevenRooms un cargo cobrado fuera del sistema (tarjeta de
 * Stripe). Es una llamada "best effort": si falla, la reserva sigue existiendo
 * y el error no se propaga (el huésped ya pagó).
 */
async function addCharge(
  venueId: string,
  reservationId: string,
  transactionId: string,
  subtotal: number,
  token: string,
): Promise<boolean> {
  try {
    const res = await fetch(
      `${SEVENROOMS_API}/reservations/${encodeURIComponent(reservationId)}/add_charge`,
      {
        method: "POST",
        headers: {
          Authorization: token,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          transaction_id: transactionId,
          subtotal: String(subtotal),
          total: String(subtotal),
          venue_id: venueId,
        }),
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Subtotal de la RESERVA en centavos: es el valor que SevenRooms valida en
 * `payment_subtotal` ("Payment subtotal in cents", entero) y lo compara
 * contra el subtotal de la reserva que él calcula. Si el campo no viaja, la
 * respuesta es `Invalid payment_subtotal value: None != 80000`.
 *
 * Evidencia contra la API real (sede TOCA Social, 2026-11-27):
 *  - slot "60 min x $800" sin extras        → espera 80000
 *  - slot "60 min x $800" + Player Pass $49 → sigue esperando 80000
 *    (los extras se declaran aparte, en `upgrade_inventories`)
 *  - slot "JUEGO ILIMITADO" $299 c/u x 4    → espera 119600 (299 × 4)
 *
 * `POST /venues/{venue_id}/calculate_prices` es la fuente autoritativa:
 * devuelve `total_costs.reservation_subtotal` (pesos) y `upgrade_cost`
 * aparte. Si la llamada falla se devuelve `null` y el llamador decide el
 * respaldo (nunca se inventa un valor).
 */
async function fetchReservationSubtotalCents(
  venueId: string,
  token: string,
  params: {
    date: string;
    time: string;
    partySize: number;
    accessPersistentId: string;
    upsells: Array<{ upsell_id: string; quantity: number }>;
  },
): Promise<number | null> {
  try {
    const res = await fetch(
      `${SEVENROOMS_API}/venues/${encodeURIComponent(venueId)}/calculate_prices`,
      {
        method: "POST",
        headers: {
          Authorization: token,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          date: params.date,
          time: params.time,
          party_size: Math.floor(params.partySize),
          access_persistent_id: params.accessPersistentId,
          upsells: params.upsells,
        }),
      },
    );

    if (!res.ok) return null;

    const json: any = await res.json().catch(() => ({}));
    const subtotal = Number(json?.data?.total_costs?.reservation_subtotal);
    if (!Number.isFinite(subtotal) || subtotal <= 0) return null;

    return Math.round(subtotal * 100);
  } catch {
    return null;
  }
}

/**
 * Lista los paylinks de la reserva (para saber si el enlace de pago se
 * creó). También es "best effort": si falla, la reserva sigue siendo válida.
 */
async function listPaylinks(
  venueId: string,
  reservationId: string,
  token: string,
): Promise<unknown[] | null> {
  try {
    const res = await fetch(
      `${SEVENROOMS_API}/venues/${encodeURIComponent(venueId)}/payments/paylinks/${encodeURIComponent(reservationId)}`,
      { headers: { Authorization: token, Accept: "application/json" } },
    );
    if (!res.ok) return null;
    const json: any = await res.json().catch(() => ({}));
    return Array.isArray(json?.data) ? json.data : null;
  } catch {
    return null;
  }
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
      payment_mode,
      transaction_id,
      subtotal,
      reservation_subtotal,
      birthday,
      venue_marketing_opt_in,
      send_client_email,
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

    /**
     * Modo de pago: "stripe" sólo cuenta si además viene el id de la
     * transacción; sin él se cae al flujo del enlace de pago por correo.
     */
    const transactionId = typeof transaction_id === "string" ? transaction_id.trim() : "";
    const isStripe = payment_mode === "stripe" && !!transactionId;
    const amount = Number(subtotal);
    const subtotalAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;

    /**
     * Subtotal de la RESERVA (el slot, sin extras) que declara el cliente.
     * Es el respaldo cuando SevenRooms no puede calcular los precios; el
     * valor autoritativo es el que devuelve `calculate_prices`.
     */
    const clientReservation = Number(reservation_subtotal);
    const reservationAmount =
      Number.isFinite(clientReservation) && clientReservation > 0 ? clientReservation : 0;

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
    }

    if (isStripe) {
      // El huésped ya pagó con tarjeta: NO se crea paylink. Se manda el
      // PaymentIntent para que SevenRooms lo asocie a la reserva. El
      // `payment_subtotal` se manda igual que en el flujo del enlace de
      // pago (más abajo): SevenRooms lo valida en los dos modos.
      form.set("payment_instrument_token", transactionId);
    } else if (email) {
      // Flujo del enlace de pago por correo.
      form.set("payment_by_paylink", "true");
      form.set("paylink_email", String(email));
      form.set("paylink_cancel_time", String(PAYLINK_CANCEL_MINUTES));
      form.set("paylink_note", PAYLINK_NOTE);
    }

    if (notes) {
      form.set("notes", String(notes));
    }

    // Cumpleaños (YYYY-MM-DD) y preferencias de comunicación.
    if (isIsoDate(birthday)) {
      form.set("birthday", birthday);
    }
    if (venue_marketing_opt_in === true || venue_marketing_opt_in === "true") {
      form.set("venue_marketing_opt_in", "true");
    } else if (venue_marketing_opt_in === false || venue_marketing_opt_in === "false") {
      form.set("venue_marketing_opt_in", "false");
    }
    if (send_client_email === true || send_client_email === "true") {
      form.set("send_client_email", "true");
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
    const resolvedUpgrades: Array<{ id: string; price: number; quantity: number }> = [];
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
        resolvedUpgrades.push({ id: String(raw.id), price: entry.price, quantity });
      }

      upgradeInventories = buildUpgradeInventories(resolved);
    }

    if (upgradeInventories) {
      form.set("upgrade_inventories", upgradeInventories);
    }

    /**
     * `payment_subtotal` (centavos): SevenRooms lo valida en los DOS modos de
     * pago y lo compara contra el subtotal de la reserva. Sin él la reserva se
     * rechaza con `Invalid payment_subtotal value: None != 80000`.
     *
     * El valor se resuelve en este orden:
     *  1. `calculate_prices` de SevenRooms (autoritativo; los extras van
     *     aparte, así que NO forman parte del subtotal de la reserva).
     *  2. `reservation_subtotal` que declara el cliente (slot sin extras).
     *  3. `subtotal` del cliente menos los extras ya resueltos con el
     *     catálogo de la sede.
     *
     * Si nada de esto está disponible no se manda el campo: es mejor que
     * SevenRooms diga cuál espera (`None != 80000`) que mandar un valor
     * inventado.
     *
     * A ese subtotal de la reserva se le SUMAN los extras (en centavos):
     * SevenRooms calcula el importe del paylink como la suma de los campos
     * `payment_*` y no agrega por su cuenta los precios de
     * `upgrade_inventories`. Si el horario es `advanced_payment`, SevenRooms
     * exige que `payment_subtotal` coincida con el cargo de la regla y
     * rechazará la reserva cuando hay extras.
     */
    let paymentSubtotalCents: number | null = null;

    if (access_persistent_id) {
      paymentSubtotalCents = await fetchReservationSubtotalCents(venue_id, token, {
        date: String(date),
        time: String(time),
        partySize,
        accessPersistentId: String(access_persistent_id),
        upsells: resolvedUpgrades.map((u) => ({
          upsell_id: u.id,
          quantity: u.quantity,
        })),
      });
    }

    if (paymentSubtotalCents === null && reservationAmount > 0) {
      paymentSubtotalCents = Math.round(reservationAmount * 100);
    }

    if (paymentSubtotalCents === null && subtotalAmount > 0) {
      const extrasTotal = resolvedUpgrades.reduce(
        (acc, u) => acc + u.price * u.quantity,
        0,
      );
      const base = subtotalAmount - extrasTotal;
      if (base > 0) {
        paymentSubtotalCents = Math.round(base * 100);
      }
    }

    if (paymentSubtotalCents !== null && paymentSubtotalCents > 0) {
      const extrasCents = resolvedUpgrades.reduce(
        (acc, u) => acc + Math.round(u.price * 100) * u.quantity,
        0,
      );
      form.set("payment_subtotal", String(paymentSubtotalCents + extrasCents));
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

    const reservation = data?.data ?? null;
    const reservationId = reservation?.reservation_id ?? null;
    const referenceCode = reservation?.reservation_reference_code ?? null;

    // El cargo de la tarjeta se registra en la reserva (best effort) y los
    // paylinks se listan para confirmar que el enlace se creó.
    let chargeRegistered = false;
    let paylinks: unknown[] | null = null;
    if (isStripe && reservationId) {
      chargeRegistered = await addCharge(
        venue_id,
        String(reservationId),
        transactionId,
        subtotalAmount,
        token,
      );
    } else if (!isStripe && reservationId) {
      paylinks = await listPaylinks(venue_id, String(reservationId), token);
    }

    return new Response(
      JSON.stringify({
        success: true,
        // Código de reserva que se muestra al huésped (p. ej. "54BLG3M8").
        code: referenceCode || reservationId || null,
        reservation_id: reservationId,
        reservation,
        payment_mode: isStripe ? "stripe" : "paylink",
        paylink: !isStripe && email ? { sent_to: String(email) } : null,
        paylinks,
        charge_registered: isStripe ? chargeRegistered : null,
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
