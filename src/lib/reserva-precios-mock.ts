// src/lib/reserva-precios-mock.ts
// Maqueta simulada de precios y horarios de la tarjeta de reserva del Hero de
// TopGolf (variante "reserva").
//
// Es el ÚNICO origen de los precios, de los captions de las pestañas y de los
// horarios: en Strapi no hay ningún campo de precio. Para conectar la API real
// basta sustituir el cuerpo de obtenerPreciosReserva() por un fetch que
// devuelva la misma forma (PreciosReserva): la tarjeta consume esa forma tanto
// en el servidor como en el navegador y no sabe de dónde salen los datos.
//
// Los importes son pesos mexicanos por persona. "Por hora" cobra una hora por
// persona al precio del bloque en que empieza la visita; "All in" cobra un
// precio fijo por persona, sin importar la hora.

export type ModoReserva = 'por_hora' | 'all_in';

export const MODO_POR_HORA: ModoReserva = 'por_hora';
export const MODO_ALL_IN: ModoReserva = 'all_in';

/** Límites del selector de jugadores (S6: de 1 a 6 personas). */
export const JUGADORES_MIN = 1;
export const JUGADORES_MAX = 6;

/** Precio fijo por persona del ALL IN. */
export const PRECIO_ALL_IN = 499;

/** Franja horaria con su precio por persona por hora. */
export interface FranjaPrecio {
    /** "HH:MM" en formato de 24 horas. */
    inicio: string;
    /** "HH:MM" en formato de 24 horas; si es menor que `inicio`, cruza la medianoche. */
    fin: string;
    /** Pesos por persona por hora. */
    precio: number;
}

/** Una opción del selector de hora de llegada. */
export interface OpcionHorario {
    /** Valor que viaja en el parámetro `reservacion_hora`. */
    id: string;
    /** Texto visible de la opción. */
    etiqueta: string;
    /** Pesos por persona. */
    precio: number;
}

/** Forma que devuelve la fuente de datos (hoy la maqueta, mañana la API). */
export interface PreciosReserva {
    /** "YYYY-MM-DD". */
    fecha: string;
    /** 0 = domingo … 6 = sábado; -1 cuando la fecha no se pudo leer. */
    dia_semana: number;
    por_hora: {
        /** Precio mínimo de la tabla, el que anuncia la pestaña. */
        precio_desde: number;
        horarios: OpcionHorario[];
    };
    all_in: {
        precio: number;
        horarios: OpcionHorario[];
    };
}

const FRANJAS_LUNES_MIERCOLES: FranjaPrecio[] = [
    { inicio: '12:00', fin: '17:59', precio: 199 },
    { inicio: '18:00', fin: '23:00', precio: 249 }
];

const FRANJAS_JUEVES: FranjaPrecio[] = [
    { inicio: '12:00', fin: '14:59', precio: 199 },
    { inicio: '15:00', fin: '17:59', precio: 249 },
    { inicio: '18:00', fin: '23:00', precio: 299 }
];

const FRANJAS_VIERNES: FranjaPrecio[] = [
    { inicio: '12:00', fin: '14:59', precio: 199 },
    { inicio: '15:00', fin: '17:59', precio: 249 },
    { inicio: '18:00', fin: '22:59', precio: 299 },
    { inicio: '23:00', fin: '01:00', precio: 199 }
];

const FRANJAS_SABADO: FranjaPrecio[] = [
    { inicio: '11:00', fin: '13:59', precio: 199 },
    { inicio: '14:00', fin: '17:59', precio: 249 },
    { inicio: '18:00', fin: '22:59', precio: 299 },
    { inicio: '23:00', fin: '01:00', precio: 199 }
];

const FRANJAS_DOMINGO: FranjaPrecio[] = [
    { inicio: '10:00', fin: '13:59', precio: 199 },
    { inicio: '14:00', fin: '22:00', precio: 249 }
];

/** Tabla simulada: las franjas dependen del día de la semana de la fecha. */
export const FRANJAS_POR_DIA: Record<number, FranjaPrecio[]> = {
    0: FRANJAS_DOMINGO,
    1: FRANJAS_LUNES_MIERCOLES,
    2: FRANJAS_LUNES_MIERCOLES,
    3: FRANJAS_LUNES_MIERCOLES,
    4: FRANJAS_JUEVES,
    5: FRANJAS_VIERNES,
    6: FRANJAS_SABADO
};

/** El ALL IN no depende del día: All Day o All Night (desde las 19:00). */
export const HORARIOS_ALL_IN: OpcionHorario[] = [
    { id: 'all_day', etiqueta: 'All Day', precio: PRECIO_ALL_IN },
    { id: 'all_night', etiqueta: 'All Night (desde 19:00)', precio: PRECIO_ALL_IN }
];

/** Precio mínimo de toda la tabla: el "Desde $199" de la pestaña. */
export const PRECIO_DESDE_POR_HORA: number = Object.values(FRANJAS_POR_DIA)
    .flat()
    .reduce((minimo, franja) => Math.min(minimo, franja.precio), Number.POSITIVE_INFINITY);

const aMinutos = (hora: string): number => {
    const [horas, minutos] = String(hora ?? '').split(':').map(Number);
    const horasValidas = Number.isFinite(horas) ? horas : 0;
    const minutosValidos = Number.isFinite(minutos) ? minutos : 0;
    return horasValidas * 60 + minutosValidos;
};

const desdeMinutos = (minutos: number): string => {
    const normalizado = ((minutos % 1440) + 1440) % 1440;
    const horas = Math.floor(normalizado / 60);
    const resto = normalizado % 60;
    return `${String(horas).padStart(2, '0')}:${String(resto).padStart(2, '0')}`;
};

/** "$1,196": separador de miles con coma, como en los diseños. */
export const formatearPrecio = (valor: number): string => {
    if (!Number.isFinite(valor)) return '$0';
    const entero = Math.round(valor);
    const conMiles = String(Math.abs(entero)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${entero < 0 ? '-' : ''}$${conMiles}`;
};

/** "20:00" → "8:00 pm"; "00:00" → "12:00 am". */
export const formatearHora = (hora: string): string => {
    const minutos = aMinutos(hora);
    const horas24 = Math.floor(minutos / 60) % 24;
    const resto = minutos % 60;
    const sufijo = horas24 < 12 ? 'am' : 'pm';
    const horas12 = horas24 % 12 === 0 ? 12 : horas24 % 12;
    return `${horas12}:${String(resto).padStart(2, '0')} ${sufijo}`;
};

/**
 * Horas de inicio que caben enteras en una franja: una por hora, desde `inicio`
 * y mientras la hora completa no se pase del `fin` (un fin a las :59 admite la
 * hora que empieza en :00 anterior; una franja que cruza la medianoche sigue
 * contando hasta el día siguiente).
 */
export const horasDeFranja = (franja: FranjaPrecio): string[] => {
    const inicio = aMinutos(franja.inicio);
    let fin = aMinutos(franja.fin);
    if (fin <= inicio) fin += 24 * 60;

    const horas: string[] = [];
    for (let minuto = inicio; minuto + 60 <= fin + 1; minuto += 60) {
        horas.push(desdeMinutos(minuto));
    }
    return horas;
};

/** Opciones de "Por hora" de una fecha: una por hora de inicio de cada franja. */
export const construirHorariosPorHora = (franjas: FranjaPrecio[]): OpcionHorario[] =>
    (Array.isArray(franjas) ? franjas : []).flatMap((franja) =>
        horasDeFranja(franja).map((hora) => ({
            id: hora,
            etiqueta: `${formatearHora(hora)} · ${formatearPrecio(franja.precio)} por persona/hora`,
            precio: franja.precio
        }))
    );

/** Opciones de "All in": All Day y All Night, siempre al precio fijo. */
export const construirHorariosAllIn = (): OpcionHorario[] =>
    HORARIOS_ALL_IN.map((opcion) => ({
        id: opcion.id,
        etiqueta: `${opcion.etiqueta} · ${formatearPrecio(opcion.precio)} por persona`,
        precio: opcion.precio
    }));

/** Día de la semana de una fecha "YYYY-MM-DD"; null si la fecha no es válida. */
export const diaSemanaDe = (fecha: string): number | null => {
    const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fecha ?? '').trim());
    if (!coincidencia) return null;

    const anio = Number(coincidencia[1]);
    const mes = Number(coincidencia[2]);
    const dia = Number(coincidencia[3]);
    const utc = new Date(Date.UTC(anio, mes - 1, dia));
    if (Number.isNaN(utc.getTime())) return null;

    // 2026-02-31 se normalizaría a marzo: se descarta si el día no coincide.
    if (
        utc.getUTCFullYear() !== anio ||
        utc.getUTCMonth() !== mes - 1 ||
        utc.getUTCDate() !== dia
    ) {
        return null;
    }

    return utc.getUTCDay();
};

/** Fecha de hoy en local, en "YYYY-MM-DD". */
export const fechaHoy = (ahora: Date = new Date()): string =>
    `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(
        ahora.getDate()
    ).padStart(2, '0')}`;

/** true sólo si la fecha es válida y anterior a `hoy`. */
export const esFechaPasada = (fecha: string, hoy: string = fechaHoy()): boolean => {
    if (diaSemanaDe(fecha) === null || diaSemanaDe(hoy) === null) return false;
    return String(fecha).trim() < String(hoy).trim();
};

/** Forma vacía: la que usa la tarjeta cuando no hay datos que mostrar. */
export const preciosVacios = (fecha: string): PreciosReserva => ({
    fecha: String(fecha ?? ''),
    dia_semana: -1,
    por_hora: { precio_desde: PRECIO_DESDE_POR_HORA, horarios: [] },
    all_in: { precio: PRECIO_ALL_IN, horarios: [] }
});

/**
 * Fuente de datos de la tarjeta. Hoy devuelve la maqueta; para conectar la API
 * basta reemplazar el cuerpo manteniendo la forma de PreciosReserva.
 */
export const obtenerPreciosReserva = async (fecha: string): Promise<PreciosReserva> => {
    const dia = diaSemanaDe(fecha);
    const franjas = dia === null ? [] : (FRANJAS_POR_DIA[dia] ?? []);

    return {
        fecha: String(fecha ?? ''),
        dia_semana: dia ?? -1,
        por_hora: {
            precio_desde: PRECIO_DESDE_POR_HORA,
            horarios: construirHorariosPorHora(franjas)
        },
        all_in: {
            precio: PRECIO_ALL_IN,
            horarios: construirHorariosAllIn()
        }
    };
};

/** Horarios del modo elegido, tolerando una respuesta a medio llenar. */
export const horariosDe = (datos: PreciosReserva | null, modo: ModoReserva): OpcionHorario[] => {
    const lista = modo === MODO_ALL_IN ? datos?.all_in?.horarios : datos?.por_hora?.horarios;
    return Array.isArray(lista) ? lista : [];
};

/** Total: jugadores × precio de la opción elegida (una hora en "Por hora"). */
export const calcularTotal = (
    modo: ModoReserva,
    jugadores: number,
    opcion: OpcionHorario | null | undefined
): number | null => {
    if (!opcion || !Number.isFinite(jugadores) || jugadores < JUGADORES_MIN) return null;
    const precio = Number(opcion.precio);
    if (!Number.isFinite(precio)) return null;
    return Math.round(jugadores) * precio;
};

/** "4 personas × 1 hora" / "4 personas × $499". */
export const etiquetaResumen = (modo: ModoReserva, jugadores: number): string => {
    const personas = jugadores === 1 ? '1 persona' : `${jugadores} personas`;
    return modo === MODO_ALL_IN
        ? `${personas} × ${formatearPrecio(PRECIO_ALL_IN)}`
        : `${personas} × 1 hora`;
};

/** Caption de la pestaña "Por hora". */
export const captionPorHora = (precioDesde: number): string =>
    `Desde ${formatearPrecio(precioDesde)}`;

/** Caption de la pestaña "All in". */
export const captionAllIn = (precio: number): string => `limitado ${formatearPrecio(precio)}`;

/** Texto de la opción vacía cuando la fuente no devuelve horarios. */
export const SIN_HORARIOS = 'Sin horarios disponibles';
