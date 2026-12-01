export const prerender = false;

import type { APIRoute } from "astro";
import { getSevenRoomsToken } from "../../../../../lib/sevenrooms";

/**
 * Los ids de SevenRooms son alfanuméricos (a veces con guiones o guiones
 * bajos) y MUY largos: `venue_id` 68, `venue_group_id` 75,
 * `upgrade_category` 108 y `upgrade` 120 caracteres. Por eso el límite es
 * 256 y no 64. Cualquier otra cosa —`..`, `.`, `/`, `?`, `#`— se rechaza
 * antes de tocar la API: sin esto un id con traversing reescribe el path
 * del upstream y la petición sale con el token de SevenRooms.
 */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;

export const GET: APIRoute = async ({ request, locals, params }) => {
  try {
    const id = params.id;
    if (!id) {
      return new Response(JSON.stringify({ error: "Missing upgrade_category id" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (!ID_PATTERN.test(id)) {
      return new Response(JSON.stringify({ error: "Invalid upgrade_category id" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const env = locals.runtime?.env;
    const token = await getSevenRoomsToken(env);

    const incoming = new URL(request.url);
    const upstream = new URL(
      `https://api.sevenrooms.com/2_4/upgrade_categories/${encodeURIComponent(id)}/upgrades`,
    );
    incoming.searchParams.forEach((value, key) => {
      upstream.searchParams.append(key, value);
    });

    const res = await fetch(upstream, {
      headers: { Authorization: token },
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
