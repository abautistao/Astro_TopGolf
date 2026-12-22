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
    /**
     * Foto del extra (URL que el navegador puede cargar).
     *
     * SevenRooms la publica en el upgrade (`preview_image_url`, y a veces
     * `image_url`). Si la sede no tiene foto cargada queda VACÍA: el bloque
     * dibuja entonces un icono semántico en vez de una imagen rota.
     */
    imageUrl: string;
    price: number;
    categoryId: string;
    categoryName: string;
    minQuantity: number;
    maxQuantity: number;
}

/**
 * Tipo de extra (upgrade) para elegir el icono cuando SevenRooms no publica
 * una foto del upgrade.
 *
 *  - "time":   tiempo de juego extra ("30 MINUTOS MAS DE JUEGO").
 *  - "credit": crédito, boleto o pase ("PAGA $250 Y OBTEN $300").
 *  - "drink":  barra y bebidas ("Barra Libre").
 *  - "food":   comida, o lo que no se puede clasificar.
 */
export type UpsellKind = "time" | "credit" | "drink" | "food";

export interface UpgradeCategory {
    id: string;
    name: string;
    minQuantity: number;
    maxQuantity: number;
    minQuantityType: string;
    maxQuantityType: string;
}

/**
 * Cómo se cobra el slot:
 *  - "reservation": el costo es de la cancha/reserva COMPLETA (no se
 *    multiplica por el número de jugadores). Ej. "30 min x $450" son
 *    $450 por cancha, no $450 por persona.
 *  - "person": el costo es POR PERSONA. Ej. "JUEGO ILIMITADO" son $299 c/u.
 *
 * SevenRooms lo publica en `availability` (`charge_type`) y en
 * `calculate_prices`; el access_rule lo lleva como `cc_charge_type`.
 */
export type ChargeType = "reservation" | "person";

/** Forma de pago elegida por el huésped en el paso 4. */
export type PaymentMode = "paylink" | "stripe";

export interface TimeSlot {
    /** `access_persistent_id` del slot: es lo que se manda al crear la reserva. */
    accessPersistentId: string;
    /**
     * Identificador único del slot dentro de la respuesta.
     * La API real reutiliza el MISMO `access_persistent_id` para todos los
     * horarios de una tarifa (p. ej. "30 min x $450") y ofrece varias tarifas
     * a la misma hora (30 min y 60 min): con el id solo no se distinguen.
     */
    slotKey: string;
    /** Hora de inicio tal como la publica la API ("19:00" o "3:00 PM"). */
    time: string;
    /** Minutos desde medianoche (para pintar la rejilla de horarios). */
    minutes: number;
    /** Duración en minutos de la reserva. */
    duration: number;
    /** Costo del slot (por persona o por reserva, según `chargeType`). */
    cost: number;
    /** "reservation" (costo por cancha) | "person" (costo por persona). */
    chargeType: ChargeType;
    /** "book" (reservable) | "request" (sólo solicitud). */
    type: string;
    /** El slot se puede reservar ahora mismo. */
    available: boolean;
    /** Turno/grupo al que pertenece el slot (tarifa). */
    groupId: string;
    groupName: string;
    policy: string;
    publicDescription: string;
    /** `access_rule_id` del slot: identifica la regla de acceso que lo genera. */
    accessRuleId: string;
    /** `access_rule.name` (nombre interno de la regla, p. ej. "30 minutos martes a jueves turno 2"). */
    accessRuleName: string;
    /** `public_description_title` (titular público, p. ej. "¡Que empiece el juego!"). */
    publicTitle: string;
    /** `public_long_form_description` ya sin HTML (texto legible). */
    longDescription: string;
    /**
     * Experiencia a la que pertenece el horario (`experience_id` del slot o
     * `access_rule.experience_id`). Vacío cuando el horario es de una regla
     * de acceso sin experiencia asociada (el caso de los tres servicios).
     */
    experienceId: string;
    upsells: Upsell[];
    /**
     * Ids de `upgrade_category` que la API asigna a este slot
     * (`upsell_categories`, o `access_rule.upsell_categories`).
     *
     * Acotan los extras de la tarifa: un access_rule ("30 min x $450",
     * "JUEGO ILIMITADO") sólo ofrece las categorías que tiene asignadas, así
     * que el catálogo completo de la sede (48 upgrades, incluyendo "Eventos")
     * NO es lo que se puede ofrecer con el slot elegido.
     */
    upsellCategories: string[];
}

export interface AvailabilityGroup {
    id: string;
    name: string;
}

/**
 * Grupo de horarios listo para pintar: una tarifa (duración + precio) con sus
 * horas. La API real mete varias tarifas en un mismo turno, así que una tarifa
 * se separa aunque comparta hora con otra.
 */
export interface SlotGroup {
    id: string;
    name: string;
    slots: TimeSlot[];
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
    /** "paylink" (enlace por correo) | "stripe" (tarjeta en línea). */
    payment_mode?: PaymentMode;
    /** Id del PaymentIntent de Stripe (sólo en modo "stripe"). */
    transaction_id?: string;
    /** Subtotal en pesos; el servidor lo convierte a centavos. */
    subtotal?: number;
    /**
     * Subtotal de la RESERVA en pesos (el slot, SIN extras).
     *
     * SevenRooms valida `payment_subtotal` contra este valor (en centavos) y
     * los extras van aparte, en `upgrade_inventories`: un slot de $800 con un
     * extra de $49 sigue siendo 80000. El servidor lo recalcula con
     * `calculate_prices`; este campo es sólo el respaldo cuando SevenRooms no
     * puede calcular los precios.
     */
    reservation_subtotal?: number;
    /** Cumpleaños del huésped en `YYYY-MM-DD` (opcional). */
    birthday?: string;
    /** Opt-in de promociones de la sede. */
    venue_marketing_opt_in?: boolean;
    /** SevenRooms envía el correo de confirmación al huésped. */
    send_client_email?: boolean;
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
    payment_mode?: PaymentMode;
    transaction_id?: string;
    subtotal?: number;
    reservation_subtotal?: number;
    birthday?: string;
    venue_marketing_opt_in?: boolean;
    send_client_email?: boolean;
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

/**
 * Foto de un upgrade (extra).
 *
 * SevenRooms la publica en `preview_image_url` (URL absoluta) y, según la
 * sede, en `image_url`. Sólo se acepta una URL que el navegador pueda
 * cargar tal cual:
 *
 *  - `https://…` / `http://…` → se usa tal cual.
 *  - `//…` (protocolo-relativa) → se le pega `https:`.
 *  - `/…` (ruta del sitio) → se usa tal cual.
 *
 * `preview_image_url_key` es una LLAVE, no una URL ("venue/upgrade.png"): sin
 * el CDN de la sede no se puede resolver, así que se ignora en vez de pintar
 * una imagen rota (el bloque cae en el icono semántico).
 */
const readImageUrl = (raw: any): string => {
    const candidates = [
        asString(raw?.preview_image_url),
        asString(raw?.image_url),
        asString(raw?.preview_image_url_key),
    ];
    for (const value of candidates) {
        if (!value) continue;
        if (/^https?:\/\//i.test(value)) return value;
        if (value.startsWith("//")) return `https:${value}`;
        if (value.startsWith("/")) return value;
    }
    return "";
};

/**
 * Lee el `charge_type` de un slot.
 *
 * La API lo publica en el slot (`charge_type`) y el access_rule que lo genera
 * lo lleva como `cc_charge_type`. Si no viene ninguno se asume "person"
 * (precio por persona), que es el comportamiento histórico del bloque.
 */
const readChargeType = (raw: any): ChargeType => {
    const value =
        asString(raw?.charge_type) || asString(raw?.access_rule?.cc_charge_type);
    return value === "reservation" ? "reservation" : "person";
};

/** Lista de ids: sin vacíos y sin repetidos (el orden se respeta). */
const uniqueIds = (values: unknown): string[] => {
    if (!Array.isArray(values)) return [];
    const out: string[] = [];
    values.forEach((value) => {
        const id = asString(value);
        if (id && !out.includes(id)) out.push(id);
    });
    return out;
};

/**
 * La API de SevenRooms manda descripciones en HTML (`<p id="isPasted" ...>`,
 * `&nbsp;`, `<ul><li>...`). El frontend las pinta como texto plano escapado,
 * así que aquí se quitan las etiquetas y se decodifican las entidades: si no,
 * el usuario lee el markup crudo.
 */
const HTML_ENTITIES: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    ensp: " ",
    emsp: " ",
    hellip: "…",
    mdash: "—",
    ndash: "–",
};

const decodeEntities = (value: string): string =>
    value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, code: string) => {
        const fromCodePoint = (num: number): string =>
            Number.isFinite(num) && num >= 0 && num <= 0x10ffff
                ? String.fromCodePoint(num)
                : match;
        if (code.startsWith("#x") || code.startsWith("#X")) {
            return fromCodePoint(parseInt(code.slice(2), 16));
        }
        if (code.startsWith("#")) {
            return fromCodePoint(parseInt(code.slice(1), 10));
        }
        const named = HTML_ENTITIES[code.toLowerCase()];
        return named ?? match;
    });

/** Quita el HTML de las descripciones de SevenRooms y deja texto legible. */
export const stripHtml = (value: unknown): string => {
    const raw = asString(value);
    if (!raw) return "";
    const withoutTags = raw
        .replace(/<\s*br\s*\/?\s*>/gi, "\n")
        .replace(/<\/\s*(p|div|li|ul|ol|tr|h[1-6])\s*>/gi, "\n")
        .replace(/<[^>]*>/g, " ");
    return decodeEntities(withoutTags)
        .replace(/[ \t\u00a0]+/g, " ")
        .replace(/ *\n+ */g, "\n")
        .trim();
};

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
    // `title` es el nombre público de la experiencia y `name` el interno
    // ("COMBO TRIPLETE DATE" vs "COMBO TRIPLETE PAREJA"): al usuario se le
    // muestra el público.
    name: asString(raw?.title) || asString(raw?.name),
    description: stripHtml(raw?.description),
    offerType: asString(raw?.offer_type),
    defaultPartySize: asNumber(raw?.default_party_size, 1),
    heroImage: asString(raw?.hero_image?.raw_url_key) || asString(raw?.hero_image),
    durationMinutes: asNumber(raw?.duration),
    minPartySize: asNumber(raw?.min_party_size),
    // La API real no manda `price`: el precio de referencia llega como texto
    // en `price_description` (p. ej. "900").
    price:
        asNumber(raw?.price) ||
        asNumber(raw?.thefork_price) ||
        asNumber(raw?.price_description),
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

/**
 * Clasifica un extra por su nombre y descripción para elegir el icono
 * cuando SevenRooms no publica foto.
 *
 * Antes TODOS los addons mostraban el mismo icono de hamburguesa, incluso
 * "30 MINUTOS MAS DE JUEGO" o "PAGA $250 Y OBTEN $300".
 */
export const classifyUpsell = (
    name: unknown,
    description: unknown,
): UpsellKind => {
    const text = `${asString(name)} ${asString(description)}`.toLowerCase();
    // Tiempo de juego extra (30 min, una hora más, game play…).
    if (/minutos|hora|juego|game\s*play|tiempo/.test(text)) return "time";
    // Crédito, boleto, pase o triplete (paga $250 y obtén $300…).
    if (/cr[eé]dito|paga\s*\$|obt[eé]n|boleto|ticket|pass|membres|triplete/.test(text)) {
        return "credit";
    }
    // Barra y bebidas.
    if (/barra|cerveza|drink|bebida|copa|vino|agua|refresco/.test(text)) {
        return "drink";
    }
    // Comida (y lo que no sepamos clasificar).
    return "food";
};

const normalizeUpsell = (raw: any): Upsell => ({
    id: asString(raw?.upgrade_id) || asString(raw?.id),
    name: asString(raw?.name),
    description: stripHtml(raw?.description),
    imageUrl: readImageUrl(raw),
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
 * Extras por slot (access_rule)
 * ------------------------------------------------------------------ */

/**
 * El "Membresía Player Pass" llega como un upgrade más de la API
 * (`category: "Membresía Player Pass"`), pero el bloque lo muestra en su
 * propia caja con stepper. Hay que poder distinguirlo del resto.
 */
const PLAYER_PASS_PATTERN = /player\s*pass/i;

/** ¿Este upgrade es el Player Pass (por nombre o por categoría)? */
export const isPlayerPassUpsell = (upsell: Upsell): boolean =>
    PLAYER_PASS_PATTERN.test(upsell?.name ?? "") ||
    PLAYER_PASS_PATTERN.test(upsell?.categoryName ?? "");

/** Primer upgrade del Player Pass de una lista (o `null` si no está). */
export const findPlayerPassUpsell = (upsells: Upsell[]): Upsell | null => {
    if (!Array.isArray(upsells)) return null;
    for (const upsell of upsells) {
        if (isPlayerPassUpsell(upsell)) return upsell;
    }
    return null;
};

/** Quita el Player Pass de la lista (ya tiene su propia caja en la UI). */
export const withoutPlayerPass = (upsells: Upsell[]): Upsell[] =>
    (Array.isArray(upsells) ? upsells : []).filter(
        (u: Upsell) => !isPlayerPassUpsell(u),
    );

/**
 * Decide qué categorías de extras se piden para el slot elegido.
 *
 * - Con `categorias_extra` configurado en el CMS: sólo esas categorías (y,
 *   si el slot publica las suyas, la intersección con ellas).
 * - Sin configurar: las categorías del propio slot (`upsell_categories`).
 *
 * Nunca se devuelve el catálogo completo de la sede: cada access_rule sólo
 * ofrece las categorías que tiene asignadas.
 */
export const selectUpsellCategoryIds = (
    configuredCategoryIds: string[],
    slotCategoryIds: string[],
): string[] => {
    const configured = uniqueIds(configuredCategoryIds);
    const slotCategories = uniqueIds(slotCategoryIds);
    if (!configured.length) return slotCategories;
    if (!slotCategories.length) return configured;
    const intersection = configured.filter((id) => slotCategories.includes(id));
    // Si el CMS configuró categorías que este slot no tiene, se respetan las
    // del CMS: son la lista explícita del editor y nunca se amplía al
    // catálogo completo de la sede.
    return intersection.length ? intersection : configured;
};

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
    // Las categorías del slot acotan sus extras. La API las publica en el
    // slot (`upsell_categories`) y, en algunas respuestas, dentro del
    // `access_rule` que lo genera.
    const slotCategories = uniqueIds(raw?.upsell_categories);
    const upsellCategories = slotCategories.length
        ? slotCategories
        : uniqueIds(raw?.access_rule?.upsell_categories);
    const accessPersistentId = asString(raw?.access_persistent_id);
    const minutes = timeToMinutes(asString(raw?.time));
    const duration = asNumber(raw?.duration);
    const accessRule = raw?.access_rule;
    return {
        accessPersistentId,
        // La API real repite el `access_persistent_id` en todos los horarios de
        // una misma tarifa y ofrece varias tarifas a la misma hora: la clave
        // única se arma con tarifa + hora + duración.
        slotKey: `${accessPersistentId}|${minutes}|${duration}`,
        time: asString(raw?.time),
        minutes,
        duration,
        cost: asNumber(raw?.cost),
        chargeType: readChargeType(raw),
        type,
        available: type === "book",
        groupId,
        groupName,
        policy: asString(raw?.policy),
        publicDescription:
            asString(raw?.public_time_slot_description) ||
            asString(raw?.public_description_title),
        accessRuleId: asString(raw?.access_rule_id),
        accessRuleName: asString(accessRule?.name),
        publicTitle: asString(raw?.public_description_title),
        longDescription: stripHtml(raw?.public_long_form_description),
        // La experiencia dueña del horario puede venir en el propio slot o en
        // la regla de acceso que lo genera.
        experienceId:
            asString(raw?.experience_id) || asString(accessRule?.experience_id),
        upsells,
        upsellCategories,
    };
};

/** `data.availability[].times[]` → slots planos + grupos (turnos/tarifas). */
export const normalizeAvailability = (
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

    slots.sort((a: TimeSlot, b: TimeSlot) =>
        a.minutes === b.minutes
            ? a.duration - b.duration || a.cost - b.cost
            : a.minutes - b.minutes,
    );

    return { venueId, date, partySize, slots, groups, source };
};

/**
 * Agrupa los slots en tarifas listas para pintar.
 *
 * La API real mete varias tarifas en el mismo turno (p. ej. "30 min x $450" y
 * "60 min x $800" a las 3:00 pm) y comparte el `access_persistent_id` entre
 * los horarios de una misma tarifa. Por eso la tarifa se identifica por:
 *  - el `access_persistent_id`, cuando el turno lo repite (caso real);
 *  - la descripción pública del slot (p. ej. "30 min x $450");
 *  - la duración, cuando no hay descripción (turno con tarifa única).
 * Con eso las horas de una tarjeta no se repiten y dos tarifas a la misma
 * hora quedan en tarjetas distintas.
 */
export function groupSlotsByTariff(
    result: AvailabilityResult | null,
): SlotGroup[] {
    if (!result) return [];

    const groups: SlotGroup[] = [];

    result.groups.forEach((group: AvailabilityGroup) => {
        const slots = result.slots.filter((s: TimeSlot) => s.groupId === group.id);
        if (!slots.length) return;

        const counts = new Map<string, number>();
        slots.forEach((s: TimeSlot) => {
            const key = s.accessPersistentId || s.slotKey;
            counts.set(key, (counts.get(key) ?? 0) + 1);
        });

        const buckets = new Map<string, TimeSlot[]>();
        const descriptions = new Map<string, string>();

        slots.forEach((s: TimeSlot) => {
            const idKey = s.accessPersistentId || s.slotKey;
            const shared = (counts.get(idKey) ?? 0) > 1;
            const key = shared
                ? `id:${idKey}`
                : s.publicDescription
                  ? `desc:${s.duration}|${s.publicDescription}`
                  : `dur:${s.duration}`;
            const bucket = buckets.get(key);
            if (bucket) bucket.push(s);
            else buckets.set(key, [s]);
            if (!descriptions.has(key)) {
                descriptions.set(key, s.publicDescription || "");
            }
        });

        buckets.forEach((tariffSlots: TimeSlot[], key: string) => {
            const first = tariffSlots[0];
            const split = key.startsWith("id:") || key.startsWith("desc:");
            const name = split
                ? descriptions.get(key) || `${first.duration} min`
                : group.name;
            groups.push({
                id: `${group.id}::${key}`,
                name,
                slots: [...tariffSlots].sort(
                    (a: TimeSlot, b: TimeSlot) => a.minutes - b.minutes,
                ),
            });
        });
    });

    if (!groups.length && result.slots.length) {
        groups.push({ id: "all", name: "Horarios", slots: result.slots });
    }

    return groups;
}

/**
 * Servicio reservable de una fecha: una tarjeta del paso de experiencias.
 *
 * Los tres servicios de la sede (30 min, 60 min e ilimitado) NO son
 * experiencias de `/experiences`: son **access rules** que viajan dentro de
 * `availability[].times[]`. Por eso la tarjeta se arma con lo que publica la
 * regla: nombre público, precio, modalidad (`charge_type`) y descripción.
 */
export interface BookingService {
    /**
     * Clave de la tarjeta dentro de una fecha. Incluye el precio: dos servicios
     * con el mismo nombre y distinto precio el mismo día son tarjetas distintas
     * (y una tarjeta nunca muestra un precio que sus horarios no tienen).
     */
    id: string;
    /**
     * Identidad del servicio entre fechas: lo que el huésped ve, SIN el precio.
     * El precio cambia según el día, así que no puede formar parte de la
     * identidad: con él, la elección se perdería al cambiar de fecha. Si en la
     * fecha nueva hay más de un servicio con esta identidad, la elección es
     * ambigua y se limpia (`rematchServiceId`).
     */
    identity: string;
    /** Nombre público que devuelve SevenRooms (`public_time_slot_description`). */
    name: string;
    /** Descripción pública (`public_long_form_description`, sin HTML). */
    description: string;
    /** Precio del servicio (por cancha o por persona, según `chargeType`). */
    price: number;
    chargeType: ChargeType;
    duration: number;
    /** Horarios reservables de ESTE servicio; nunca los de otro. */
    slots: TimeSlot[];
    /** De dónde sale la tarjeta: regla de acceso de availability o `/experiences`. */
    origin: "access_rule" | "experience";
    /** Id de la experiencia dueña (sólo cuando `origin === "experience"`). */
    experienceId: string;
}

/** Nombre con el que se muestra un horario: el público de SevenRooms. */
const serviceNameOf = (slot: TimeSlot): string =>
    slot.publicDescription || slot.accessRuleName || `${slot.duration} min`;

/**
 * Clave de la tarjeta a la que pertenece un horario.
 *
 * Un horario con `experience_id` pertenece a esa experiencia (y sólo a ella);
 * el resto se agrupa por lo que el huésped ve, incluido el precio, para que dos
 * servicios homónimos con distinto precio no se mezclen en la misma tarjeta.
 */
export const serviceKeyOf = (slot: TimeSlot): string =>
    slot.experienceId
        ? `exp:${slot.experienceId}`
        : `rule:${serviceNameOf(slot)}|${slot.duration}|${slot.cost}|${slot.chargeType}`;

/**
 * Identidad del servicio entre fechas (sin el precio).
 *
 * El nombre público suele llevar el precio incrustado ("30 min x $450"): se
 * quita para que un cambio de precio no cambie la identidad. La ambigüedad se
 * resuelve en `rematchServiceId`: si en la fecha nueva hay más de un servicio
 * con esta identidad, la elección se limpia en vez de adivinar.
 */
export const serviceIdentityOf = (slot: TimeSlot): string => {
    if (slot.experienceId) return `exp:${slot.experienceId}`;
    // El separador "x"/"×" sólo se quita cuando está en un límite de palabra
    // (inicio o espacio): si no, se comería la última letra de un nombre
    // ("FutBox $450" → "FutBo").
    const name = serviceNameOf(slot)
        .replace(/(^|\s)[x×]?\s*\$\s*[\d.,]+/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
    return `rule:${name || serviceNameOf(slot)}|${slot.duration}|${slot.chargeType}`;
};

/**
 * Re-matchea la elección del huésped en la fecha nueva.
 *
 * - Si la tarjeta elegida sigue existiendo, se conserva.
 * - Si ya no existe (p. ej. cambió el precio) se busca por identidad y sólo se
 *   adopta cuando hay exactamente una candidata: con dos o más (servicios
 *   homónimos con distinto precio) la elección es ambigua y se devuelve `null`
 *   para que el huésped elija de nuevo.
 */
export const rematchServiceId = (
    services: BookingService[],
    previousId: string | null,
    previousIdentity: string | null,
): string | null => {
    const list = Array.isArray(services) ? services : [];
    if (!previousId) return null;
    if (list.some((s) => s.id === previousId)) return previousId;
    if (!previousIdentity) return null;
    const candidates = list.filter((s) => s.identity === previousIdentity);
    return candidates.length === 1 ? candidates[0].id : null;
};

/**
 * Arma las tarjetas de servicio de una fecha a partir de los horarios
 * reservables (`type: "book"`).
 *
 * - Una tarjeta por **access rule** (los servicios de 30 min, 60 min e
 *   ilimitado), con sus propios horarios.
 * - Una tarjeta por **experiencia** de `/experiences`, sólo si algún horario
 *   de esa fecha la referencia (`experience_id`): nunca recibe los horarios de
 *   otro servicio. Si la experiencia no está en la lista (p. ej.
 *   `mostrar_experiencias=false`), sus horarios no se mezclan con los de otra
 *   tarjeta.
 * - No se filtra por canal (`audience_tiers.channels`): las reglas que el
 *   widget oficial no publica también son servicios reservables aquí.
 */
export function buildServices(
    result: AvailabilityResult | null,
    experiences: Experience[] = [],
): BookingService[] {
    if (!result) return [];

    const byExperienceId = new Map<string, Experience>();
    (Array.isArray(experiences) ? experiences : []).forEach((exp: Experience) => {
        if (exp?.id) byExperienceId.set(exp.id, exp);
    });

    const buckets = new Map<string, TimeSlot[]>();
    result.slots.forEach((slot: TimeSlot) => {
        const key = serviceKeyOf(slot);
        const bucket = buckets.get(key);
        if (bucket) bucket.push(slot);
        else buckets.set(key, [slot]);
    });

    const services: BookingService[] = [];
    buckets.forEach((bucket: TimeSlot[], key: string) => {
        const slots = [...bucket].sort(
            (a: TimeSlot, b: TimeSlot) =>
                a.minutes - b.minutes || a.duration - b.duration || a.cost - b.cost,
        );
        const first = slots[0];
        const price = Math.min(...slots.map((s: TimeSlot) => s.cost));
        const identity = serviceIdentityOf(first);

        if (first.experienceId) {
            const exp = byExperienceId.get(first.experienceId);
            // Sin la experiencia en la lista, sus horarios no se publican en
            // ninguna otra tarjeta.
            if (!exp) return;
            services.push({
                id: key,
                identity,
                name: exp.name || serviceNameOf(first),
                description: exp.description || first.longDescription,
                price,
                chargeType: first.chargeType,
                duration: first.duration,
                slots,
                origin: "experience",
                experienceId: first.experienceId,
            });
            return;
        }

        services.push({
            id: key,
            identity,
            name: serviceNameOf(first),
            description: first.longDescription,
            price,
            chargeType: first.chargeType,
            duration: first.duration,
            slots,
            origin: "access_rule",
            experienceId: "",
        });
    });

    return services;
}

/**
 * Precio que se cobra por un slot, según su `charge_type`.
 *
 *  - "reservation": el costo es de la cancha COMPLETA y NO se multiplica por
 *    el número de jugadores (p. ej. "30 min x $450" → $450 para 4 personas).
 *  - "person": el costo es POR PERSONA (p. ej. "JUEGO ILIMITADO" → $299 × N).
 *
 * Sin esto el bloque cobraba $450 × 4 = $1,800 en las canchas de 30/60 min.
 */
export const slotBaseCost = (slot: TimeSlot, partySize: number): number => {
    const cost = Number(slot?.cost);
    const base = Number.isFinite(cost) ? cost : 0;
    if (!slot || slot.chargeType !== "reservation") {
        const people = Number(partySize);
        return base * (Number.isFinite(people) && people > 0 ? Math.floor(people) : 0);
    }
    return base;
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
    /** Días de la semana (0 = domingo) en los que opera la tarifa; sin valor, todos. */
    days?: number[];
}

/** Rejilla de tarifas del prototipo: día 1:00-2:45 pm, tarde 3:00-7:45 pm, ilimitado 7:00-9:45 pm. */
const DUMMY_GROUPS: DummyGroup[] = [
    {
        id: "dia",
        name: "Tarifa día",
        from: 13 * 60,
        to: 14 * 60 + 45,
        step: 15,
        cost: 300,
        duration: 30,
    },
    {
        id: "tarde",
        name: "Tarifa tarde",
        from: 15 * 60,
        to: 19 * 60 + 45,
        step: 15,
        cost: 500,
        duration: 60,
    },
    {
        id: "ilimitado",
        name: "Juego ilimitado",
        from: 19 * 60,
        to: 21 * 60 + 45,
        step: 15,
        cost: 299,
        duration: 180,
        days: [5, 6],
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
        // El generador dummy no tiene fotos: el bloque dibuja el icono.
        imageUrl: "",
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
            // Una tarifa con días propios no opera el resto de la semana.
            if (group.days && !group.days.includes(day.getDay())) return;
            groups.push({ id: group.id, name: group.name });
            for (let minutes = group.from; minutes <= group.to; minutes += group.step) {
                const seed = hashString(`${venueId}|${date}|${minutes}`);
                const time = `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
                const accessPersistentId = `demo-${date}-${minutes}`;
                slots.push({
                    accessPersistentId,
                    slotKey: `${accessPersistentId}|${minutes}|${group.duration}`,
                    time,
                    minutes,
                    duration: group.duration,
                    // Un precio por tarifa: cada tarjeta de servicio muestra el
                    // precio que de verdad tienen sus horarios.
                    cost: group.cost,
                    // Las tarifas dummy son por persona (300/500 c/u).
                    chargeType: "person",
                    type: "book",
                    // 1 de cada 5 slots aparece ocupado, como en el prototipo.
                    available: seed % 5 !== 0,
                    groupId: group.id,
                    groupName: group.name,
                    policy: "",
                    // El generador dummy no publica descripciones: el nombre de
                    // la tarifa es lo que se muestra como servicio.
                    publicDescription: group.name,
                    accessRuleId: "",
                    accessRuleName: group.name,
                    publicTitle: "",
                    longDescription: "",
                    experienceId: "",
                    upsells: buildDummyUpsells(venueId, date),
                    upsellCategories: [],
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
 * La API real publica la hora en formato 12 h ("3:00 PM"); el endpoint de
 * reserva la espera en 24 h ("15:00"), como el que usa el generador dummy.
 */
export const to24HourTime = (value: string): string => {
    const raw = asString(value);
    const match = raw.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
    if (!match) return raw;
    let hours = parseInt(match[1], 10);
    const minutes = match[2];
    const suffix = (match[3] || "").toLowerCase();
    if (suffix === "pm" && hours < 12) hours += 12;
    if (suffix === "am" && hours === 12) hours = 0;
    return `${String(hours).padStart(2, "0")}:${minutes}`;
};

/**
 * Arma EXACTAMENTE el payload que espera `POST /api/sevenrooms/book`.
 * No se agregan ni se renombran llaves.
 */
export function buildBookingPayload(input: BookingPayloadInput): BookingPayload {
    const payload: BookingPayload = {
        venue_id: asString(input.venue_id),
        date: asString(input.date),
        time: to24HourTime(asString(input.time)),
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

    // Los campos de pago son opcionales: sólo se mandan cuando el flujo los
    // necesita (paylink por correo o tarjeta cobrada con Stripe).
    if (input.payment_mode) payload.payment_mode = input.payment_mode;
    if (input.transaction_id) payload.transaction_id = asString(input.transaction_id);
    if (input.subtotal !== undefined && input.subtotal !== null) {
        payload.subtotal = asNumber(input.subtotal);
    }
    if (input.reservation_subtotal !== undefined && input.reservation_subtotal !== null) {
        payload.reservation_subtotal = asNumber(input.reservation_subtotal);
    }
    if (input.birthday) payload.birthday = asString(input.birthday);
    if (input.venue_marketing_opt_in !== undefined && input.venue_marketing_opt_in !== null) {
        payload.venue_marketing_opt_in = !!input.venue_marketing_opt_in;
    }
    if (input.send_client_email !== undefined && input.send_client_email !== null) {
        payload.send_client_email = !!input.send_client_email;
    }

    return payload;
}

/**
 * Arma la lista `upgrades[]` de la reserva.
 *
 *  - Los extras elegidos con cantidad > 0 (id y precio del catálogo).
 *  - El Player Pass, si el usuario compró, con el id REAL de SevenRooms
 *    (`upgrade_id` del slot) y su precio real: sin él, los passes comprados
 *    en el stepper no llegaban a la reserva.
 */
export const buildBookingUpgrades = (
    items: Array<{ id: string; price: number }>,
    quantities: Record<string, number>,
    playerPass: Upsell | null,
    passes: number,
): BookingUpgrade[] => {
    const out: BookingUpgrade[] = [];
    (Array.isArray(items) ? items : []).forEach((item) => {
        const quantity = Math.max(
            0,
            Math.floor(Number(quantities?.[item.id]) || 0),
        );
        if (quantity <= 0) return;
        out.push({
            id: asString(item.id),
            quantity,
            price: asNumber(item.price),
        });
    });
    const passQuantity = Math.max(0, Math.floor(Number(passes) || 0));
    // Sin upgrade real no se inventa un id: el endpoint de reserva rechaza
    // los ids que no están en el catálogo de la sede.
    if (playerPass?.id && passQuantity > 0) {
        out.push({
            id: asString(playerPass.id),
            quantity: passQuantity,
            price: asNumber(playerPass.price),
        });
    }
    return out;
};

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
