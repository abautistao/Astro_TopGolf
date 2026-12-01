import type { APIRoute } from 'astro';
import { getSevenRoomsToken } from '../../lib/sevenrooms';

const SEVENROOMS_API = 'https://api.sevenrooms.com/2_4';

/**
 * Subtotal de la RESERVA en centavos: es el valor que SevenRooms valida en
 * `payment_subtotal` ("Payment subtotal in cents", entero) y lo compara
 * contra el subtotal de la reserva que él calcula. Si el campo no viaja, la
 * respuesta es `Invalid payment_subtotal value: None != 80000`.
 *
 * `POST /venues/{venue_id}/calculate_prices` es la fuente autoritativa:
 * devuelve `total_costs.reservation_subtotal` (pesos). Los extras NO forman
 * parte de ese subtotal (van aparte, en `upgrade_inventories`).
 *
 * El cliente legacy multiplicaba el costo del slot por el número de
 * jugadores (`cost × party_size × 100`), lo cual es incorrecto para las
 * canchas por reserva ("60 min x $800" → 80000, no 80000 × N).
 */
async function fetchReservationSubtotalCents(
    venueId: string,
    token: string,
    params: { date: string; time: string; partySize: number; accessPersistentId: string },
): Promise<number | null> {
    try {
        const res = await fetch(
            `${SEVENROOMS_API}/venues/${encodeURIComponent(venueId)}/calculate_prices`,
            {
                method: 'POST',
                headers: {
                    Authorization: token,
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                body: JSON.stringify({
                    date: params.date,
                    time: params.time,
                    party_size: Math.floor(params.partySize),
                    access_persistent_id: params.accessPersistentId,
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

export const POST: APIRoute = async ({ request, locals }) => {
    try {
        const body = await request.json();
        const {
            venue_id,
            date,
            time,
            party_size,
            first_name,
            last_name,
            email,
            phone,
            access_persistent_id,
            notes,
            client_upgrades,
            payment_subtotal
        } = body;

        // Validations
        if (!venue_id || !date || !time || !party_size || !first_name || !last_name || !phone) {
            return new Response(JSON.stringify({ error: "Missing required fields" }), {
                status: 400,
                headers: { "Content-Type": "application/json" }
            });
        }

        const SEVENROOMS_TOKEN = await getSevenRoomsToken(locals.runtime?.env);
        const url = `https://api.sevenrooms.com/2_4/venues/${venue_id}/book`;

        // The SevenRooms API expects application/x-www-form-urlencoded
        const formData = new URLSearchParams();
        formData.append('date', date);
        formData.append('time', time);
        formData.append('party_size', party_size.toString());
        formData.append('first_name', first_name);
        formData.append('last_name', last_name);
        formData.append('phone', phone);

        if (email) {
            formData.append('email', email);
            // Add paylink fields to auto-generate and email the paylink
            formData.append('payment_by_paylink', 'true');
            formData.append('paylink_email', email);
            formData.append('paylink_cancel_time', '60'); // Cancel in 60 minutes if unpaid
            formData.append('paylink_note', 'Enlace de pago seguro para tu reserva en TOCA Social.');
        }
        if (notes) formData.append('notes', notes);
        if (access_persistent_id) formData.append('access_persistent_id', access_persistent_id);

        /**
         * `payment_subtotal` (centavos): SevenRooms lo valida siempre. Se
         * resuelve con `calculate_prices` (autoritativo) y, si no se puede,
         * se usa el valor que declara el cliente.
         */
        let paymentSubtotalCents: number | null = null;
        if (access_persistent_id) {
            paymentSubtotalCents = await fetchReservationSubtotalCents(venue_id, SEVENROOMS_TOKEN, {
                date: String(date),
                time: String(time),
                partySize: Number(party_size),
                accessPersistentId: String(access_persistent_id),
            });
        }
        if (paymentSubtotalCents === null && payment_subtotal) {
            const clientValue = Number(payment_subtotal);
            if (Number.isFinite(clientValue) && clientValue > 0) {
                paymentSubtotalCents = Math.round(clientValue);
            }
        }
        if (paymentSubtotalCents !== null && paymentSubtotalCents > 0) {
            formData.append('payment_subtotal', String(paymentSubtotalCents));
        }

        // Format required by SevenRooms: upgrade_inventories={"<id>":{"price":0, "quantity":1}},...
        if (client_upgrades && Array.isArray(client_upgrades)) {
            const upgradesList = client_upgrades.map((u: any) => {
                // If it's a simple string ID (backwards compatibility), format with price 0
                if (typeof u === 'string') {
                    return `{"${u}":{"price":0,"quantity":1}}`;
                }
                return `{"${u.id}":{"price":${u.price || 0},"quantity":${u.quantity || 1}}}`;
            }).join(',');

            if (upgradesList) {
                formData.append('upgrade_inventories', upgradesList);
            }
        }

        const response = await fetch(url, {
            method: 'PUT',
            headers: {
                'Authorization': SEVENROOMS_TOKEN,
                'Content-Type': 'application/x-www-form-urlencoded'
            },
            body: formData
        });

        const data = await response.json();

        if (!response.ok || (data.status && data.status >= 400)) {
            // Include exactly what was sent in details
            return new Response(JSON.stringify({ 
                error: data.msg || 'Error booking reservation', 
                details: data,
                sent_payload: formData.toString()
            }), {
                status: response.status || 400,
                headers: { "Content-Type": "application/json" }
            });
        }

        return new Response(JSON.stringify({ success: true, data }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
        });

    } catch (error: any) {
        return new Response(JSON.stringify({ error: "Internal server error", details: error.message }), {
            status: 500,
            headers: { "Content-Type": "application/json" }
        });
    }
};
