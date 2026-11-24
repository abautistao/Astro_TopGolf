/**
 * src/lib/sevenrooms-booking.ts
 *
 * Capa de datos del componente de reserva SevenRooms (`ReservaSevenRooms.astro`).
 *
 * Reglas del repo que esta capa respeta:
 *  - El navegador NUNCA habla directo con `api.sevenrooms.com` ni ve el token:
 *    todo pasa por los proxies locales `/api/sevenrooms/*`, que son los únicos
 *    que resuelven `SEVENROOMS_CLIENT_ID` / `SEVENROOMS_CLIENT_SECRET` en el servidor.
 *  - La forma cruda de SevenRooms (snake_case, `data.results`, `data.availability[].times[]`,
 *    `data.upgrade_categories[]`, `data.upgrades[]`) se normaliza aquí a tipos propios.
 *  - Sin credenciales el flujo debe seguir siendo verificable: por eso existe un
 *    generador dummy DETERMINISTA (mismo `venueId` + `date` + `partySize` => mismo resultado).
 */

export interface Venue {
    id: string;
    name: string;
    address: string;
    city: string;
    neighborhood: string;
    country: string;
    postalCode: string;
    minGuests: number;
    maxGuests: number;
    currencyCode: string;
    venueGroupId: string;
    policy: string;
    mandatedAge: number;
    mandatedAgeConsent: boolean;
    venueUrlKey: string;
}

export interface Experience {
    id: string;
    name: string;
    description: string;
    offerType: string;
    defaultPartySize: number;
    heroImage: string;
    /** Duración en minutos (si la API la publica). */
    durationMinutes: number;
    minPartySize: number;
    /** Precio unitario de referencia cuando la API lo publica. */
    price: number;
    /** Etiqueta corta tipo "Buen Fin 3x2". */
    badge: string;
    /** Días de la semana (0 = domingo) en los que la experiencia opera. */
    days: number[];
}

export interface Upsell {
    id: string;
    name: string;
    description: string;
    price: number;
    categoryId: string;
    categoryName: string;
    minQuantity: number;
    maxQuantity: number;
}

export interface UpgradeCategory {
    id: string;
    name: string;
    minQuantity: number;
    maxQuantity: number;
    minQuantityType: string;
    maxQuantityType: string;
}

export interface TimeSlot {
    /** `access_persistent_id` del slot: es lo que se manda al crear la reserva. */
    accessPersistentId: string;
    /** Hora de inicio tal como la publica la API ("19:00"). */
    time: string;
    /** Minutos desde medianoche (para pintar la rejilla de horarios). */
    minutes: number;
    /** Duración en minutos de la reserva. */
    duration: number;
    /** Costo por persona. */
    cost: number;
    /** "book" (reservable) | "request" (sólo solicitud). */
    type: string;
    /** El slot se puede reservar ahora mismo. */
    available: boolean;
    /** Turno/grupo al que pertenece el slot (tarifa). */
    groupId: string;
    groupName: string;
    policy: string;
    publicDescription: string;
    upsells: Upsell[];
}

export interface AvailabilityGroup {
    id: string;
    name: string;
}

export interface AvailabilityResult {
    venueId: string;
    /** YYYY-MM-DD */
    date: string;
    partySize: number;
    slots: TimeSlot[];
    groups: AvailabilityGroup[];
    /** "api" = datos reales, "demo" = generador dummy. */
    source: "api" | "demo";
}

export interface BookingUpgrade {
    id: string;
    quantity: number;
    price: number;
}

export interface BookingPayload {
    venue_id: string;
    date: string;
    time: string;
    party_size: number;
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    notes: string;
    access_persistent_id: string;
    upgrades: BookingUpgrade[];
}

export interface BookingPayloadInput {
    venue_id: string;
    date: string;
    time: string;
    party_size: number;
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    notes?: string;
    access_persistent_id?: string;
    upgrades?: BookingUpgrade[];
}

export interface AvailabilityQuery {
    /** YYYY-MM-DD */
    date: string;
    partySize: number;
    /** HH:mm, por defecto 00:00 */
    startTime?: string;
    /** HH:mm, por defecto 23:59 */
    endTime?: string;
}

const API_ROOT = "/api/sevenrooms";

/* ------------------------------------------------------------------ *
 * Helpers de normalización
 * ------------------------------------------------------------------ */

const asString = (value: unknown): string => {
    if (value === null || value === undefined) return "";
    if (typeof value === "string") return value.trim();
    if (typeof value === "number") return String(value);
    return "";
};

const asNumber = (value: unknown, fallback = 0): number => {
    if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
    const parsed = parseFloat(asString(value));
    return Number.isFinite(parsed) ? parsed : fallback;
};

const asBoolean = (value: unknown): boolean =>
    value === true || value === "true" || value === 1 || value === "1";

const fetchJson = async (url: string): Promise<any> => {
    try {
        const res = await fetch(url, { headers: { Accept: "application/json" } });
        if (!res.ok) return null;
        const text = await res.text();
        if (!text) return null;
        return JSON.parse(text);
    } catch {
        return null;
    }
};

/** Hash de cadena simple y estable (mismo algoritmo que el prototipo). */
export const hashString = (value: string): number => {
    let h = 0;
    for (const c of value) h = (h * 31 + c.charCodeAt(0)) | 0;
    return Math.abs(h);
};

const pad = (n: number): string => String(n).padStart(2, "0");

/** Convierte "19:00" (o "7:00 pm") en minutos desde medianoche. */
export const timeToMinutes = (raw: string): number => {
    const value = asString(raw);
    if (!value) return 0;
    const twelve = value.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?/i);
    if (twelve) {
        let hours = parseInt(twelve[1], 10);
        const minutes = parseInt(twelve[2], 10);
        const suffix = (twelve[3] || "").toLowerCase();
        if (suffix === "pm" && hours < 12) hours += 12;
        if (suffix === "am" && hours === 12) hours = 0;
        return hours * 60 + minutes;
    }
    const plain = value.match(/^(\d{1,2}):(\d{2})$/);
    if (plain) return parseInt(plain[1], 10) * 60 + parseInt(plain[2], 10);
    return 0;
};

/** "2026-11-24" a partir de un Date local. */
export const dateKeyOf = (date: Date): string =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** "2026-11-24" a Date local (medianoche). */
export const parseDateKey = (date: string): Date => {
    const parts = asString(date).split("-").map((n) => parseInt(n, 10));
    const year = parts[0] || 1970;
    const month = (parts[1] || 1) - 1;
    const day = parts[2] || 1;
    const result = new Date(year, month, day);
    result.setHours(0, 0, 0, 0);
    return result;
};

/** El lunes el local no opera (regla del prototipo). */
export const isClosedDay = (date: Date): boolean => date.getDay() === 1;

/* ------------------------------------------------------------------ *
 * Venues
 * ------------------------------------------------------------------ */

const normalizeVenue = (raw: any): Venue => ({
    id: asString(raw?.id),
    name: asString(raw?.name) || asString(raw?.internal_name),
    address: asString(raw?.address),
    city: asString(raw?.city),
    neighborhood: asString(raw?.neighborhood),
    country: asString(raw?.country),
    postalCode: asString(raw?.postal_code),
    minGuests: asNumber(raw?.min_guests),
    maxGuests: asNumber(raw?.max_guests),
    currencyCode: asString(raw?.currency_code) || "MXN",
    venueGroupId: asString(raw?.venue_group_id),
    policy: asString(raw?.policy),
    mandatedAge: asNumber(raw?.mandated_age),
    mandatedAgeConsent: asBoolean(raw?.mandated_age_consent),
    venueUrlKey: asString(raw?.venue_url_key),
});

/** `GET /api/sevenrooms/venues` → `data.results[]` normalizado. */
export async function listVenues(): Promise<Venue[]> {
    const json = await fetchJson(`${API_ROOT}/venues`);
    const results = json?.data?.results;
    if (!Array.isArray(results)) return [];
    return results.map(normalizeVenue);
}

/** `GET /api/sevenrooms/venues/{venueId}` → detalle del venue (o `null`). */
export async function getVenue(venueId: string): Promise<Venue | null> {
    if (!venueId) return null;
    const json = await fetchJson(
        `${API_ROOT}/venues/${encodeURIComponent(venueId)}`,
    );
    const data = json?.data;
    if (!data || typeof data !== "object") return null;
    return normalizeVenue(data);
}

/* ------------------------------------------------------------------ *
 * Experiencias
 * ------------------------------------------------------------------ */

const normalizeExperience = (raw: any): Experience => ({
    id: asString(raw?.id),
    name: asString(raw?.name) || asString(raw?.title),
    description: asString(raw?.description),
    offerType: asString(raw?.offer_type),
    defaultPartySize: asNumber(raw?.default_party_size, 1),
    heroImage: asString(raw?.hero_image?.raw_url_key) || asString(raw?.hero_image),
    durationMinutes: asNumber(raw?.duration),
    minPartySize: asNumber(raw?.min_party_size),
    price: asNumber(raw?.price) || asNumber(raw?.thefork_price),
    badge: asString(raw?.badge),
    days: Array.isArray(raw?.days) ? raw.days.map((d: unknown) => asNumber(d)) : [],
});

/**
 * `GET /api/sevenrooms/experiences/{venueId}` → `data.experience[]` normalizado.
 * Defensivo: si el proxy no existe o falla se devuelve `[]` (nunca lanza).
 */
export async function getExperiences(venueId: string): Promise<Experience[]> {
    if (!venueId) return [];
    const json = await fetchJson(
        `${API_ROOT}/experiences/${encodeURIComponent(venueId)}`,
    );
    const list = json?.data?.experience;
    if (!Array.isArray(list)) return [];
    return list
        .map(normalizeExperience)
        .filter((exp: Experience) => !!exp.id || !!exp.name);
}

/* ------------------------------------------------------------------ *
 * Upgrades
 * ------------------------------------------------------------------ */

const normalizeUpsell = (raw: any): Upsell => ({
    id: asString(raw?.upgrade_id) || asString(raw?.id),
    name: asString(raw?.name),
    description: asString(raw?.description),
    price:
        asNumber(raw?.total_cost) ||
        asNumber(raw?.price) ||
        asNumber(raw?.base_price) ||
        asNumber(raw?.subtotal),
    categoryId: asString(raw?.category_id),
    categoryName: asString(raw?.category),
    minQuantity: asNumber(raw?.minimum_quantity_required),
    maxQuantity: asNumber(raw?.maximum_quantity_allowed),
});

/**
 * `GET /api/sevenrooms/upgrade-categories/{categoryId}/upgrades?party_size=N`
 * → `data.upgrades[]` normalizado. Defensivo: `[]` si falla.
 *
 * `venueId` se conserva por simetría con el resto de la capa (el endpoint de
 * upgrades se resuelve por `upgrade_category_id`, que ya está atado a un venue).
 */
export async function getUpgrades(
    _venueId: string,
    categoryId: string,
    partySize: number,
): Promise<Upsell[]> {
    if (!categoryId) return [];
    const params = new URLSearchParams();
    if (partySize > 0) params.set("party_size", String(partySize));
    const query = params.toString();
    const json = await fetchJson(
        `${API_ROOT}/upgrade-categories/${encodeURIComponent(categoryId)}/upgrades${query ? `?${query}` : ""}`,
    );
    const list = json?.data?.upgrades;
    if (!Array.isArray(list)) return [];
    return list.map(normalizeUpsell).filter((u: Upsell) => !!u.id);
}

/** `GET /api/sevenrooms/upgrade-categories?venue_id=` → `data.upgrade_categories[]`. */
export async function getUpgradeCategories(
    venueId: string,
): Promise<UpgradeCategory[]> {
    if (!venueId) return [];
    const json = await fetchJson(
        `${API_ROOT}/upgrade-categories?venue_id=${encodeURIComponent(venueId)}`,
    );
    const list = json?.data?.upgrade_categories;
    if (!Array.isArray(list)) return [];
    return list.map((raw: any) => ({
        id: asString(raw?.id),
        name: asString(raw?.name),
        minQuantity: asNumber(raw?.min_quantity_int),
        maxQuantity: asNumber(raw?.max_quantity_int),
        minQuantityType: asString(raw?.min_quantity_type),
        maxQuantityType: asString(raw?.max_quantity_type),
    }));
}

/* ------------------------------------------------------------------ *
 * Availability
 * ------------------------------------------------------------------ */

const normalizeSlot = (
    raw: any,
    groupId: string,
    groupName: string,
): TimeSlot => {
    const type = asString(raw?.type) || "book";
    const upsells = Array.isArray(raw?.upsells)
        ? raw.upsells.map(normalizeUpsell).filter((u: Upsell) => !!u.id)
        : [];
    return {
        accessPersistentId: asString(raw?.access_persistent_id),
        time: asString(raw?.time),
        minutes: timeToMinutes(asString(raw?.time)),
        duration: asNumber(raw?.duration),
        cost: asNumber(raw?.cost),
        type,
        available: type === "book",
        groupId,
        groupName,
        policy: asString(raw?.policy),
        publicDescription:
            asString(raw?.public_time_slot_description) ||
            asString(raw?.public_description_title),
        upsells,
    };
};

/** `data.availability[].times[]` → slots planos + grupos (turnos/tarifas). */
const normalizeAvailability = (
    json: any,
    venueId: string,
    date: string,
    partySize: number,
    source: "api" | "demo",
): AvailabilityResult => {
    const shifts = Array.isArray(json?.data?.availability)
        ? json.data.availability
        : [];
    const slots: TimeSlot[] = [];
    const groups: AvailabilityGroup[] = [];

    shifts.forEach((shift: any, index: number) => {
        if (shift && asBoolean(shift.is_closed)) return;
        const groupId =
            asString(shift?.shift_category) || asString(shift?.shift_id) || `g${index}`;
        const groupName = asString(shift?.name) || groupId;
        if (!groups.some((g: AvailabilityGroup) => g.id === groupId)) {
            groups.push({ id: groupId, name: groupName });
        }
        const times = Array.isArray(shift?.times) ? shift.times : [];
        times.forEach((time: any) => {
            const slot = normalizeSlot(time, groupId, groupName);
            // "request" significa que sólo se puede solicitar, no reservar.
            if (slot.type !== "book") return;
            slots.push(slot);
        });
    });

    slots.sort((a: TimeSlot, b: TimeSlot) => a.minutes - b.minutes);

    return { venueId, date, partySize, slots, groups, source };
};

/**
 * `GET /api/sevenrooms/venues/{venueId}/availability?date&start_time&end_time&party_size&include_upsells=true`
 */
export async function getAvailability(
    venueId: string,
    query: AvailabilityQuery,
): Promise<AvailabilityResult> {
    const params = new URLSearchParams({
        date: query.date,
        start_time: query.startTime || "00:00",
        end_time: query.endTime || "23:59",
        party_size: String(query.partySize),
        include_upsells: "true",
    });

    if (!venueId) {
        return {
            venueId,
            date: query.date,
            partySize: query.partySize,
            slots: [],
            groups: [],
            source: "api",
        };
    }

    const json = await fetchJson(
        `${API_ROOT}/venues/${encodeURIComponent(venueId)}/availability?${params.toString()}`,
    );
    return normalizeAvailability(
        json,
        venueId,
        query.date,
        query.partySize,
        "api",
    );
}

/**
 * `GET /api/sevenrooms/venue-groups/{venueGroupId}/availability?date&start_time&end_time&party_size&include_upsells=true`
 *
 * Respaldo: cuando el venue no tiene disponibilidad propia pero el grupo de
 * venues sí, la reserva se puede hacer contra el grupo (el proxy ya existe en
 * `src/pages/api/sevenrooms/venue-groups/[id]/availability.ts`).
 */
export async function getVenueGroupAvailability(
    venueGroupId: string,
    query: AvailabilityQuery,
): Promise<AvailabilityResult> {
    const params = new URLSearchParams({
        date: query.date,
        start_time: query.startTime || "00:00",
        end_time: query.endTime || "23:59",
        party_size: String(query.partySize),
        include_upsells: "true",
    });

    if (!venueGroupId) {
        return {
            venueId: "",
            date: query.date,
            partySize: query.partySize,
            slots: [],
            groups: [],
            source: "api",
        };
    }

    const json = await fetchJson(
        `${API_ROOT}/venue-groups/${encodeURIComponent(venueGroupId)}/availability?${params.toString()}`,
    );
    return normalizeAvailability(json, "", query.date, query.partySize, "api");
}

/* ------------------------------------------------------------------ *
 * Generador dummy determinista (modo sin credenciales)
 * ------------------------------------------------------------------ */

interface DummyGroup {
    id: string;
    name: string;
    from: number;
    to: number;
    step: number;
    cost: number;
    duration: number;
}

/** Rejilla de tarifas del prototipo: día 1:00-2:45 pm, tarde 3:00-7:45 pm. */
const DUMMY_GROUPS: DummyGroup[] = [
    {
        id: "dia",
        name: "Tarifa día",
        from: 13 * 60,
        to: 14 * 60 + 45,
        step: 15,
        cost: 300,
        duration: 60,
    },
    {
        id: "tarde",
        name: "Tarifa tarde",
        from: 15 * 60,
        to: 19 * 60 + 45,
        step: 15,
        cost: 500,
        duration: 90,
    },
];

const DUMMY_UPSELLS = [
    { name: "Boneless", description: "8 piezas", price: 189 },
    { name: "Tacos de asada", description: "3 piezas", price: 149 },
    { name: "Pizza pepperoni", description: "Para compartir", price: 229 },
];

/** Extras dummy: mismo venue + misma fecha => misma lista y los mismos precios. */
export function buildDummyUpsells(venueId: string, date: string): Upsell[] {
    const seed = hashString(`${venueId}|${date}|upsells`);
    return DUMMY_UPSELLS.map((item, index) => ({
        id: `demo-up-${index + 1}`,
        name: item.name,
        description: item.description,
        price: item.price + (seed % 3) * 10,
        categoryId: "demo-category",
        categoryName: "Comida y bebida",
        minQuantity: 0,
        maxQuantity: 20,
    }));
}

/**
 * Disponibilidad dummy DETERMINISTA para (venueId, date, partySize).
 * - Lunes cerrado (sin slots).
 * - Mismo input => mismo output (hash de cadena, sin `Math.random`).
 * - Precios, duraciones y extras estables.
 */
export function buildDummyAvailability(
    venueId: string,
    date: string,
    partySize: number,
): AvailabilityResult {
    const day = parseDateKey(date);
    const slots: TimeSlot[] = [];
    const groups: AvailabilityGroup[] = [];

    if (!isClosedDay(day)) {
        DUMMY_GROUPS.forEach((group: DummyGroup) => {
            groups.push({ id: group.id, name: group.name });
            for (let minutes = group.from; minutes <= group.to; minutes += group.step) {
                const seed = hashString(`${venueId}|${date}|${minutes}`);
                const time = `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
                slots.push({
                    accessPersistentId: `demo-${date}-${minutes}`,
                    time,
                    minutes,
                    duration: group.duration,
                    cost: group.cost + (seed % 3) * 25,
                    type: "book",
                    // 1 de cada 5 slots aparece ocupado, como en el prototipo.
                    available: seed % 5 !== 0,
                    groupId: group.id,
                    groupName: group.name,
                    policy: "",
                    publicDescription: "",
                    upsells: buildDummyUpsells(venueId, date),
                });
            }
        });
    }

    return { venueId, date, partySize, slots, groups, source: "demo" };
}

/** Venue dummy (mismos datos que el prototipo) para poder operar sin credenciales. */
export function buildDummyVenue(venueId: string): Venue {
    return {
        id: venueId,
        name: "Galerías Valle Oriente · Monterrey",
        address: "Galerías Valle Oriente, Av. Fundadores 1000, junto al Hilton.",
        city: "Monterrey",
        neighborhood: "",
        country: "México",
        postalCode: "",
        minGuests: 1,
        maxGuests: 12,
        currencyCode: "MXN",
        venueGroupId: "",
        policy: "",
        mandatedAge: 18,
        mandatedAgeConsent: true,
        venueUrlKey: "",
    };
}

/** Experiencias dummy (las del prototipo) para poder operar sin credenciales. */
export function buildDummyExperiences(venueId: string): Experience[] {
    const seed = hashString(`${venueId}|experiences`);
    return [
        {
            id: "demo-f30",
            name: "FutBox 30 min",
            description:
                "Juegos interactivos, marcador en tiempo real y pantalla gigante.",
            offerType: "box",
            defaultPartySize: 1,
            heroImage: "",
            durationMinutes: 30,
            minPartySize: 0,
            price: 300 + (seed % 2) * 100,
            badge: "",
            days: [],
        },
        {
            id: "demo-f60",
            name: "FutBox 60 min",
            description: "El plan completo para la reta con revancha incluida.",
            offerType: "box",
            defaultPartySize: 1,
            heroImage: "",
            durationMinutes: 60,
            minPartySize: 0,
            price: 500 + (seed % 2) * 100,
            badge: "",
            days: [],
        },
        {
            id: "demo-ili",
            name: "Juego Ilimitado",
            description:
                "Juega toda la noche, de 7 a 10 pm. Mínimo 4 jugadores. Viernes y sábado.",
            offerType: "per_person",
            defaultPartySize: 4,
            heroImage: "",
            durationMinutes: 180,
            minPartySize: 4,
            price: 299,
            badge: "",
            days: [5, 6],
        },
        {
            id: "demo-tri",
            name: "Triplete",
            description: "1 h de juego + platillo + bebida por persona.",
            offerType: "per_person",
            defaultPartySize: 1,
            heroImage: "",
            durationMinutes: 60,
            minPartySize: 0,
            price: 450,
            badge: "Buen Fin 3x2",
            days: [],
        },
    ];
}

/* ------------------------------------------------------------------ *
 * Payload de reserva (contrato con el endpoint del padre)
 * ------------------------------------------------------------------ */

/**
 * Arma EXACTAMENTE el payload que espera `POST /api/sevenrooms/book`.
 * No se agregan ni se renombran llaves.
 */
export function buildBookingPayload(input: BookingPayloadInput): BookingPayload {
    return {
        venue_id: asString(input.venue_id),
        date: asString(input.date),
        time: asString(input.time),
        party_size: asNumber(input.party_size),
        first_name: asString(input.first_name),
        last_name: asString(input.last_name),
        email: asString(input.email),
        phone: asString(input.phone),
        notes: asString(input.notes),
        access_persistent_id: asString(input.access_persistent_id),
        upgrades: (input.upgrades ?? []).map((upgrade: BookingUpgrade) => ({
            id: asString(upgrade.id),
            quantity: asNumber(upgrade.quantity),
            price: asNumber(upgrade.price),
        })),
    };
}

/* ------------------------------------------------------------------ *
 * Detección de credenciales
 * ------------------------------------------------------------------ */

let credentialsCache: boolean | null = null;

/**
 * ¿El sitio tiene credenciales de SevenRooms? Se responde con una sola consulta
 * a `GET /api/sevenrooms/venues`: si el proxy responde bien es que el token
 * existe en el servidor. El resultado se cachea para no repetir el request.
 */
export async function hasSevenRoomsCredentials(): Promise<boolean> {
    if (credentialsCache !== null) return credentialsCache;
    try {
        const res = await fetch(`${API_ROOT}/venues`, {
            headers: { Accept: "application/json" },
        });
        if (!res.ok) {
            credentialsCache = false;
            return false;
        }
        const json = await res.json();
        credentialsCache = Array.isArray(json?.data?.results);
    } catch {
        credentialsCache = false;
    }
    return credentialsCache;
}

/** Limpia la cache de credenciales (útil en pruebas). */
export function resetSevenRoomsCredentialsCache(): void {
    credentialsCache = null;
}
