export const prerender = false;

import type { APIRoute } from "astro";
import { Resend } from "resend";

export const POST: APIRoute = async ({ request, locals }) => {
    const runtime = locals.runtime;
    const RESEND_KEY = runtime?.env?.RESEND_API_KEY || import.meta.env.RESEND_API_KEY;
    const EMAILS = runtime?.env?.EMAIL_RECIPIENTS || import.meta.env.EMAIL_RECIPIENTS;
    const EMAILS_BCC = runtime?.env?.EMAIL_BCC || import.meta.env.EMAIL_BCC;
    const FROM_EMAIL = runtime?.env?.FROM_EMAIL || import.meta.env.FROM_EMAIL;
    const FROM_NAME = runtime?.env?.FROM_NAME || import.meta.env.FROM_NAME;
    const GOOGLE_SHEETS_URL = runtime?.env?.GOOGLE_SHEETS_NEWSLETTER_URL || import.meta.env.GOOGLE_SHEETS_NEWSLETTER_URL;
    const referer = request.headers.get('referer') || 'Directo/Desconocido';

    // 1. Leer los datos de forma flexible (soporta JSON, text/plain de sendBeacon/fetch y FormData)
    const contentType = request.headers.get("content-type") || "";
    let sheetData: Record<string, any> = {};
    let entries: [string, any][] = [];
    let file: File | null = null;

    try {
        if (contentType.includes("multipart/form-data") || contentType.includes("application/x-www-form-urlencoded")) {
            const data = await request.formData();
            entries = [...data.entries()];
            sheetData = Object.fromEntries(data.entries());
            file = data.get("CV") as File | null;
        } else {
            const rawText = await request.text();
            const json = JSON.parse(rawText);
            entries = Object.entries(json);
            sheetData = { ...json };
        }
    } catch (err) {
        return new Response(
            JSON.stringify({ status: "error", message: "Formato de datos inválido" }),
            { status: 400, headers: { "Content-Type": "application/json" } }
        );
    }

    // 2. Limpiar campos y agregar referer
    delete sheetData.CV;
    delete sheetData['cf-turnstile-response'];
    sheetData.Referer = referer;

    const esEnvioFinal = !sheetData.Estado || sheetData.Estado === "Enviado";

    // --- 3. LÓGICA PARA GOOGLE SHEETS ---
    if (GOOGLE_SHEETS_URL) {
        try {
            await fetch(GOOGLE_SHEETS_URL, {
                method: "POST",
                body: JSON.stringify(sheetData),
                headers: { "Content-Type": "text/plain;charset=utf-8" }
            });

            return new Response(
            JSON.stringify({ status: "success", message: "Gracias, haz tu reservación con tu código: ANGRYB15. Tiene vigencia de 30 mins." }),
            { status: 200, headers: { "Content-Type": "application/json" } }
        );
        } catch (e) {
            console.error("Error guardando en Sheets:", e);
        }
    }

    // Si es autoguardado o abandonado, respondemos sin enviar correo
    if (!esEnvioFinal) {
        return new Response(
            JSON.stringify({ status: "success", message: "Borrador sincronizado en Sheets" }),
            { status: 200, headers: { "Content-Type": "application/json" } }
        );
    }

    // --- 4. LÓGICA DE RESEND ---
    if (!RESEND_KEY) {
        return new Response(
            JSON.stringify({ status: "error", message: "Error de configuración: Falta API Key" }),
            { status: 500, headers: { "Content-Type": "application/json" } }
        );
    }

    const resend = new Resend(RESEND_KEY);

    let base64File = null;
    if (file && file.size > 0) {
        const arrayBuffer = await file.arrayBuffer();
        const uint8Array = new Uint8Array(arrayBuffer);
        let binary = "";
        uint8Array.forEach(byte => binary += String.fromCharCode(byte));
        base64File = btoa(binary);
    }

    const recipients = EMAILS ? EMAILS.split(",").map((e: string) => e.trim()) : [];
    const bcc = EMAILS_BCC ? EMAILS_BCC.split(",").map((e: string) => e.trim()) : [];
    const ignoredKeys = ['cf-turnstile-response', 'CV', 'sessionId', 'Estado', 'Referer'];

    const formFields = entries.map(([key, value]) => {
        if (ignoredKeys.includes(key)) return '';
        let fieldValue = value;
        if (key === 'Acepto solicitud') {
            fieldValue = value ? "Sí" : "No";
        }
        return `<p><strong>${key}:</strong> ${fieldValue}</p>`;
    }).join('');

    const subjectData = `Nuevo Lead NEWSLETTER: ${sheetData.email || sheetData.Email || ''}`;

    try {
        const { data: emailData, error } = await resend.emails.send({
            from: `${FROM_NAME} <${FROM_EMAIL}>`,
            to: recipients,
            bcc: bcc,
            subject: subjectData,
            html: `
                <h1>Nuevo LEAD NEWSLETTER</h1>
                ${formFields}
            `,
            attachments: base64File && file ? [{
                content: base64File,
                filename: file.name
            }] : []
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
                message: "GRACIAS! EL FORMULARIO HA SIDO ENVIADO.",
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