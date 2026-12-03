export const prerender = false;

import type { APIRoute } from "astro";
import { Resend } from "resend";

export const POST: APIRoute = async ({ request, locals }) => {
    // 1. Obtener variables de entorno (Cloudflare o Local)
    const runtime = locals.runtime;
    const RESEND_KEY = runtime?.env?.RESEND_API_KEY || import.meta.env.RESEND_API_KEY;
    const EMAILS = runtime?.env?.EMAIL_RECIPIENTS_EVENTS || import.meta.env.EMAIL_RECIPIENTS_EVENTS;
    const EMAILS_BCC = runtime?.env?.EMAIL_BCC || import.meta.env.EMAIL_BCC;
    const FROM_EMAIL = runtime?.env?.FROM_EMAIL || import.meta.env.FROM_EMAIL;
    const FROM_NAME = runtime?.env?.FROM_NAME || import.meta.env.FROM_NAME;
    const GOOGLE_EVENTS_URL = runtime?.env?.GOOGLE_SHEETS_EVENTS_AUTOSAVE_URL || import.meta.env.GOOGLE_SHEETS_EVENTS_AUTOSAVE_URL;
    const referer = request.headers.get('referer') || 'Directo/Desconocido';

    // 2. Leer los datos de forma flexible (soporta JSON/text/plain y FormData)
    let sheetData: Record<string, any> = {};
    const contentType = request.headers.get("content-type") || "";

    try {
        if (contentType.includes("multipart/form-data") || contentType.includes("application/x-www-form-urlencoded")) {
            const formData = await request.formData();
            sheetData = Object.fromEntries(formData.entries());
        } else {
            const rawText = await request.text();
            sheetData = JSON.parse(rawText);
        }
    } catch (err) {
        return new Response(
            JSON.stringify({ status: "error", message: "Formato de datos inválido" }),
            { status: 400, headers: { "Content-Type": "application/json" } }
        );
    }

    sheetData.Referer = referer;
    const esEnvioFinal = sheetData.Estado === "Enviado";

    // --- 3. LÓGICA PARA GOOGLE SHEETS (Se ejecuta SIEMPRE: borrador, abandonado y enviado) ---
    if (GOOGLE_EVENTS_URL) {
        try {
            const sheetRes = await fetch(GOOGLE_EVENTS_URL, {
                method: "POST",
                body: JSON.stringify(sheetData),
                headers: { "Content-Type": "text/plain;charset=utf-8" }
            });
            const sheetResult = await sheetRes.json();

            if (sheetResult.status !== "success") {
                console.error("Apps Script devolvió error:", sheetResult.error);
            }
        } catch (e) {
            console.error("Error conectando con Sheets:", e);
        }
    }

    // Si es solo autoguardado ("Borrador (Escribiendo)") o "Abandonado", terminamos aquí sin enviar email
    if (!esEnvioFinal) {
        return new Response(
            JSON.stringify({ status: "success", message: "Borrador sincronizado en Sheets" }),
            { status: 200, headers: { "Content-Type": "application/json" } }
        );
    }

    // --- 4. LÓGICA DE RESEND (Solo se ejecuta cuando el usuario da clic en Enviar) ---
    if (!RESEND_KEY) {
        return new Response(
            JSON.stringify({ status: "error", message: "Error de configuración: Falta API Key" }),
            { status: 500, headers: { "Content-Type": "application/json" } }
        );
    }

    const resend = new Resend(RESEND_KEY);
    const recipients = EMAILS ? EMAILS.split(",").map((e: string) => e.trim()) : [];
    const bcc = EMAILS_BCC ? EMAILS_BCC.split(",").map((e: string) => e.trim()) : [];

    // Campos técnicos que no queremos mostrar en el correo
    const ignoredKeys = ['cf-turnstile-response', 'CV', 'sessionId', 'Estado', 'Referer'];

    const formFields = Object.entries(sheetData).map(([key, value]) => {
        if (ignoredKeys.includes(key)) return '';

        let fieldValue = value;
        if (key === 'Acepto solicitud') {
            fieldValue = value ? "Sí" : "No";
        }

        return `<p><strong>${key}:</strong> ${fieldValue}</p>`;
    }).join('');

    const subjectData = `Nuevo Lead Evento: - ${sheetData['Nombre Completo'] || ''}`;

    try {
        const { data: emailData, error } = await resend.emails.send({
            from: `${FROM_NAME} <${FROM_EMAIL}>`,
            to: recipients,
            bcc: bcc,
            subject: subjectData,
            html: `
                <h1>Nuevo Lead de Evento</h1>
                ${formFields}
            `,
        });

        if (error) {
            return new Response(
                JSON.stringify({ status: "error", message: error.message }),
                { status: 500, headers: { "Content-Type": "application/json" } }
            );
        }

        return new Response(
            JSON.stringify({
                status: "success",
                message: "Correo y datos enviados exitosamente",
                id: emailData?.id
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
        );
    } catch (e) {
        return new Response(
            JSON.stringify({ status: "error", message: "Error interno del servidor" }),
            { status: 500, headers: { "Content-Type": "application/json" } }
        );
    }
};