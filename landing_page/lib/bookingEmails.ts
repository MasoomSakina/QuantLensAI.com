export interface BookingEmailPayload {
  name: string;
  email: string;
  inquiry: string;
  date: string;      // Expected YYYY-MM-DD
  timeSlot: string;  // e.g. "09:00 AM (UTC)" or "09:00"
  calendarUrl?: string;
}

export interface BookingEmailResult {
  clientSent: boolean;
  adminSent: boolean;
  clientId?: string;
  adminId?: string;
  errors: string[];
}

const LOGO_URL = 'https://quantlensai.com/ql-circle-logo.png';
const DEFAULT_FROM_EMAIL = 'support@quantlensai.com';
const DEFAULT_ADMIN_EMAIL = 'masoomsakina88@gmail.com';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatFromHeader(rawFrom: string): string {
  const trimmed = rawFrom.trim();
  return trimmed.includes('<') ? trimmed : `QuantLensAI <${trimmed}>`;
}

function formatUtcSlot(dateIso: string, timeSlot: string): { range: string; label: string } {
  const dateMatch = dateIso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = timeSlot.trim().toUpperCase().match(/(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/);
  if (!dateMatch || !timeMatch) {
    return { range: '', label: `${dateIso} ${timeSlot}`.trim() };
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  let hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const ampm = timeMatch[3];

  if (ampm === 'PM' && hour !== 12) hour += 12;
  if (ampm === 'AM' && hour === 12) hour = 0;

  const start = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const compact = (dt: Date) =>
    dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const hh = String(start.getUTCHours()).padStart(2, '0');
  const mm = String(start.getUTCMinutes()).padStart(2, '0');

  return {
    range: `${compact(start)}/${compact(end)}`,
    label: `${dateIso} at ${hh}:${mm} UTC`,
  };
}

export function buildGoogleCalendarUrl(input: BookingEmailPayload): string {
  if (input.calendarUrl) return input.calendarUrl;
  const { range } = formatUtcSlot(input.date, input.timeSlot);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `QuantLensAI Consultation — ${input.name}`,
    details: `Institutional consultation briefing.\nName: ${input.name}\nEmail: ${input.email}\nInquiry: ${input.inquiry}`,
  });
  if (range) params.set('dates', range);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function renderBrandBadge(): string {
  return `
    <div style="margin-bottom: 20px;">
      <div style="display: inline-block; background-color: #0F1B29; border: 1px solid #1E3A5F; border-radius: 40px; padding: 8px 18px 8px 8px;">
        <img
          src="${LOGO_URL}"
          alt="QuantLensAI"
          width="44"
          height="44"
          style="display: inline-block; vertical-align: middle; border: 0; border-radius: 50%; width: 44px; height: 44px; margin-right: 8px;"
        />
        <span style="display: inline-block; vertical-align: middle; color: #10D692; font-size: 20px; font-weight: bold; font-family: Arial, sans-serif; line-height: 44px;">
          QuantLensAI
        </span>
      </div>
    </div>
  `;
}

function buildClientHtml(input: BookingEmailPayload, slotLabel: string, calendarUrl: string): string {
  const safeName = escapeHtml(input.name);
  const safeInquiry = escapeHtml(input.inquiry || 'General Consultation');
  const safeSlot = escapeHtml(slotLabel);
  const safeCal = escapeHtml(calendarUrl);

  return `
    <div style="font-family: Arial, sans-serif; background-color: #060B13; color: #FFFFFF; padding: 28px; border-radius: 12px; max-width: 560px;">
      ${renderBrandBadge()}
      <h2 style="color: #FFFFFF; font-size: 18px; margin: 0 0 12px 0;">
        Consultation Confirmed
      </h2>
      <p style="color: #CBD5E1; font-size: 14px; line-height: 1.6; margin: 0 0 18px 0;">
        Thank you, <strong style="color: #FFFFFF;">${safeName}</strong>. Your 30-minute institutional consultation with QuantLensAI is confirmed.
      </p>
      <table style="width: 100%; border-collapse: collapse; background-color: #0F1B29; border: 1px solid #1E3A5F; border-radius: 8px; margin-bottom: 20px;">
        <tr>
          <td style="padding: 10px 14px; color: #94A3B8; font-size: 12px; border-bottom: 1px solid #1E3A5F;">Date &amp; Time</td>
          <td style="padding: 10px 14px; color: #FFFFFF; font-size: 13px; font-weight: bold; border-bottom: 1px solid #1E3A5F;">${safeSlot}</td>
        </tr>
        <tr>
          <td style="padding: 10px 14px; color: #94A3B8; font-size: 12px;">Inquiry Focus</td>
          <td style="padding: 10px 14px; color: #CBD5E1; font-size: 13px;">${safeInquiry}</td>
        </tr>
      </table>
      <p style="margin: 22px 0;">
        <a
          href="${safeCal}"
          style="background-color: #10D692; color: #060B13; text-decoration: none; font-weight: bold; padding: 12px 22px; border-radius: 8px; display: inline-block; font-size: 14px;"
        >
          Add to Google Calendar
        </a>
      </p>
      <p style="color: #94A3B8; font-size: 12px; line-height: 1.5; margin: 0;">
        If you need to reschedule or add details ahead of the briefing, simply reply to this email.
      </p>
    </div>
  `;
}

function buildAdminHtml(input: BookingEmailPayload, slotLabel: string, calendarUrl: string): string {
  const safeName = escapeHtml(input.name);
  const safeEmail = escapeHtml(input.email);
  const safeInquiry = escapeHtml(input.inquiry || 'General Consultation');
  const safeSlot = escapeHtml(slotLabel);
  const safeCal = escapeHtml(calendarUrl);

  return `
    <div style="font-family: Arial, sans-serif; background-color: #060B13; color: #FFFFFF; padding: 28px; border-radius: 12px; max-width: 560px;">
      ${renderBrandBadge()}
      <h2 style="color: #10D692; font-size: 18px; margin: 0 0 12px 0;">
        New Consultation Booking
      </h2>
      <p style="color: #CBD5E1; font-size: 14px; line-height: 1.6; margin: 0 0 18px 0;">
        A new visitor submitted a consultation booking on <strong style="color: #FFFFFF;">quantlensai.com</strong>.
      </p>
      <table style="width: 100%; border-collapse: collapse; background-color: #0F1B29; border: 1px solid #1E3A5F; border-radius: 8px; margin-bottom: 20px;">
        <tr>
          <td style="padding: 10px 14px; color: #94A3B8; font-size: 12px; border-bottom: 1px solid #1E3A5F;">Full Name</td>
          <td style="padding: 10px 14px; color: #FFFFFF; font-size: 13px; font-weight: bold; border-bottom: 1px solid #1E3A5F;">${safeName}</td>
        </tr>
        <tr>
          <td style="padding: 10px 14px; color: #94A3B8; font-size: 12px; border-bottom: 1px solid #1E3A5F;">Client Email</td>
          <td style="padding: 10px 14px; color: #10D692; font-size: 13px; border-bottom: 1px solid #1E3A5F;">${safeEmail}</td>
        </tr>
        <tr>
          <td style="padding: 10px 14px; color: #94A3B8; font-size: 12px; border-bottom: 1px solid #1E3A5F;">Date &amp; Time</td>
          <td style="padding: 10px 14px; color: #FFFFFF; font-size: 13px; font-weight: bold; border-bottom: 1px solid #1E3A5F;">${safeSlot}</td>
        </tr>
        <tr>
          <td style="padding: 10px 14px; color: #94A3B8; font-size: 12px;">Inquiry Focus</td>
          <td style="padding: 10px 14px; color: #CBD5E1; font-size: 13px;">${safeInquiry}</td>
        </tr>
      </table>
      <p style="margin: 22px 0;">
        <a
          href="${safeCal}"
          style="background-color: #10D692; color: #060B13; text-decoration: none; font-weight: bold; padding: 12px 22px; border-radius: 8px; display: inline-block; font-size: 14px;"
        >
          Open in Google Calendar
        </a>
      </p>
      <p style="color: #94A3B8; font-size: 12px; line-height: 1.5; margin: 0;">
        Reply directly to this email to message ${safeName} (${safeEmail}).
      </p>
    </div>
  `;
}

async function sendViaResend(params: {
  apiKey: string;
  from: string;
  to: string;
  replyTo: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: params.from,
      to: [params.to],
      reply_to: [params.replyTo],
      subject: params.subject,
      html: params.html,
      text: params.text,
    }),
    signal: AbortSignal.timeout(8000),
  });

  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
  if (!res.ok) {
    return {
      ok: false,
      error: `Resend HTTP ${res.status}: ${data.message || data.name || 'Request failed'}`,
    };
  }
  return { ok: true, id: data.id };
}

export async function sendBookingEmails(input: BookingEmailPayload): Promise<BookingEmailResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim() || '';
  const adminEmail = process.env.ADMIN_EMAIL?.trim() || DEFAULT_ADMIN_EMAIL;
  const fromHeader = formatFromHeader(process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM_EMAIL);

  if (!apiKey) {
    console.error('[bookingEmails] RESEND_API_KEY is not set.');
    return { clientSent: false, adminSent: false, errors: ['RESEND_API_KEY is not set'] };
  }

  const { label: slotLabel } = formatUtcSlot(input.date, input.timeSlot);
  const calendarUrl = buildGoogleCalendarUrl(input);

  const clientText = [
    `Thank you, ${input.name}.`,
    `Your 30-minute QuantLensAI consultation is confirmed for ${slotLabel}.`,
    `Inquiry Focus: ${input.inquiry || 'General Consultation'}`,
    `Add to Google Calendar: ${calendarUrl}`,
    '',
    'Reply to this email if you need to reschedule.',
  ].join('\n');

  const adminText = [
    `New consultation booking on quantlensai.com`,
    `Name: ${input.name}`,
    `Email: ${input.email}`,
    `Date & Time: ${slotLabel}`,
    `Inquiry Focus: ${input.inquiry || 'General Consultation'}`,
    `Google Calendar: ${calendarUrl}`,
  ].join('\n');

  const [clientRes, adminRes] = await Promise.allSettled([
    sendViaResend({
      apiKey,
      from: fromHeader,
      to: input.email,
      replyTo: adminEmail,
      subject: `Consultation Confirmed — QuantLensAI (${slotLabel})`,
      html: buildClientHtml(input, slotLabel, calendarUrl),
      text: clientText,
    }),
    sendViaResend({
      apiKey,
      from: fromHeader,
      to: adminEmail,
      replyTo: input.email,
      subject: `New Booking: ${input.name} (${slotLabel})`,
      html: buildAdminHtml(input, slotLabel, calendarUrl),
      text: adminText,
    }),
  ]);

  const errors: string[] = [];
  let clientSent = false;
  let clientId: string | undefined;
  let adminSent = false;
  let adminId: string | undefined;

  if (clientRes.status === 'fulfilled' && clientRes.value.ok) {
    clientSent = true;
    clientId = clientRes.value.id;
  } else {
    const errMsg =
      clientRes.status === 'fulfilled'
        ? clientRes.value.error || 'Client email failed'
        : String(clientRes.reason);
    errors.push(`Client: ${errMsg}`);
    console.error('[bookingEmails] Client email error:', errMsg);
  }

  if (adminRes.status === 'fulfilled' && adminRes.value.ok) {
    adminSent = true;
    adminId = adminRes.value.id;
  } else {
    const errMsg =
      adminRes.status === 'fulfilled'
        ? adminRes.value.error || 'Admin email failed'
        : String(adminRes.reason);
    errors.push(`Admin: ${errMsg}`);
    console.error('[bookingEmails] Admin email error:', errMsg);
  }

  return { clientSent, adminSent, clientId, adminId, errors };
}