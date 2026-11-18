import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { google } from 'googleapis';
import nodemailer from 'nodemailer';

function buildIcsInvite(params: {
  uid: string;
  startIso: string;
  endIso: string;
  summary: string;
  description: string;
  organizerEmail: string;
  attendeeEmail: string;
  attendeeName: string;
}) {
  const formatIcsDate = (iso: string) =>
    iso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MarketLensAI//Institutional Briefing//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:${params.uid}@marketlensai.com`,
    `DTSTAMP:${formatIcsDate(new Date().toISOString())}`,
    `DTSTART:${formatIcsDate(params.startIso)}`,
    `DTEND:${formatIcsDate(params.endIso)}`,
    `SUMMARY:${params.summary}`,
    `DESCRIPTION:${params.description.replace(/\r?\n/g, '\\n')}`,
    `ORGANIZER;CN=MarketLensAI Desk:mailto:${params.organizerEmail}`,
    `ATTENDEE;CN=${params.attendeeName};RSVP=TRUE:mailto:${params.attendeeEmail}`,
    `ATTENDEE;CN=MarketLensAI Admin;RSVP=TRUE:mailto:${params.organizerEmail}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim();
    const inquiryFocus = String(body.inquiryFocus || '').trim();
    const appointmentDate = String(body.appointmentDate || '').trim();
    const timeSlot = String(body.timeSlot || '').trim();

    if (!fullName || !email || !inquiryFocus || !appointmentDate || !timeSlot) {
      return NextResponse.json(
        { error: 'All appointment fields are required.' },
        { status: 400 }
      );
    }

    // Compute 30-minute UTC window
    const startIso = `${appointmentDate}T${timeSlot}:00.000Z`;
    const startDateObj = new Date(startIso);
    if (Number.isNaN(startDateObj.getTime())) {
      return NextResponse.json(
        { error: 'Invalid date or time slot selected.' },
        { status: 400 }
      );
    }
    const endDateObj = new Date(startDateObj.getTime() + 30 * 60 * 1000);
    const endIso = endDateObj.toISOString();

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
      '';

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        { error: 'Supabase environment variables are missing.' },
        { status: 500 }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseKey);
    const adminEmail = process.env.ADMIN_EMAIL || 'masoomsakina88@gmail.com';
    const bookingUid = crypto.randomUUID();

    // 1. Save booking to Supabase (INSERT-only so anon RLS policy succeeds without SELECT/UPDATE)
    const { error: dbError } = await supabase
      .from('appointments')
      .insert({
        full_name: fullName,
        email,
        inquiry_focus: inquiryFocus,
        appointment_date: appointmentDate,
        time_slot: timeSlot,
        status: 'Confirmed',
      });

    if (dbError) {
      return NextResponse.json(
        { error: `Database error: ${dbError.message}` },
        { status: 500 }
      );
    }

    const eventSummary = `MarketLensAI Institutional Consultation — ${fullName}`;
    const eventDescription = [
      `Investor: ${fullName} (${email})`,
      `Scheduled Time: ${appointmentDate} at ${timeSlot} UTC (30 mins)`,
      `Inquiry Focus: ${inquiryFocus}`,
    ].join('\n');

    // 2. Schedule on Google Calendar for BOTH User & Admin
    let calendarSynced = false;

    const googleClientId = process.env.GOOGLE_CLIENT_ID;
    const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const googleRefreshToken = process.env.GOOGLE_CALENDAR_REFRESH_TOKEN;

    if (googleClientId && googleClientSecret && googleRefreshToken) {
      try {
        const oauth2Client = new google.auth.OAuth2(
          googleClientId,
          googleClientSecret
        );
        oauth2Client.setCredentials({ refresh_token: googleRefreshToken });

        const calendar = google.calendar({ version: 'v3', auth: oauth2Client });
        await calendar.events.insert({
          calendarId: 'primary',
          sendUpdates: 'all',
          requestBody: {
            summary: eventSummary,
            description: eventDescription,
            start: { dateTime: startIso, timeZone: 'UTC' },
            end: { dateTime: endIso, timeZone: 'UTC' },
            attendees: [
              { email, displayName: fullName },
              { email: adminEmail, displayName: 'MarketLensAI Admin' },
            ],
            reminders: {
              useDefault: false,
              overrides: [
                { method: 'email', minutes: 60 },
                { method: 'popup', minutes: 15 },
              ],
            },
          },
        });

        calendarSynced = true;
      } catch (calErr) {
        console.error('Google Calendar sync warning:', calErr);
      }
    }

    // 3. Send Branded Confirmation Email with .ics Calendar Attachment
    let emailSent = false;
    const icsContent = buildIcsInvite({
      uid: bookingUid,
      startIso,
      endIso,
      summary: eventSummary,
      description: eventDescription,
      organizerEmail: adminEmail,
      attendeeEmail: email,
      attendeeName: fullName,
    });

    const htmlBody = `
      <div style="font-family: Arial, sans-serif; background-color: #060B13; color: #FFFFFF; padding: 28px; border-radius: 12px; max-width: 560px;">
        <h2 style="color: #10D692; margin-top: 0;">MarketLensAI — Consultation Confirmed</h2>
        <p style="color: #CBD5E1; font-size: 14px;">Dear ${fullName},</p>
        <p style="color: #CBD5E1; font-size: 14px; line-height: 1.6;">
          Your 30-minute institutional briefing with the MarketLensAI quantitative desk has been scheduled.
        </p>
        <div style="background-color: #0F1B29; border: 1px solid #1E3A4C; border-radius: 8px; padding: 16px; margin: 18px 0; font-size: 13px;">
          <p style="margin: 6px 0;"><strong style="color: #94A3B8;">Date:</strong> ${appointmentDate}</p>
          <p style="margin: 6px 0;"><strong style="color: #94A3B8;">Time:</strong> ${timeSlot} UTC (30 Minutes)</p>
          <p style="margin: 6px 0;"><strong style="color: #94A3B8;">Inquiry Focus:</strong> ${inquiryFocus}</p>
        </div>
        <p style="color: #94A3B8; font-size: 12px;">
          A calendar invitation is attached to this email so it appears automatically on your Google Calendar.
        </p>
      </div>
    `;

    // Option A: Resend API (only if a real key is configured)
    const resendKey = process.env.RESEND_API_KEY;
    if (resendKey && resendKey !== 'your_resend_api_key') {
      try {
        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: process.env.RESEND_FROM_EMAIL || 'MarketLensAI <onboarding@resend.dev>',
            to: [email, adminEmail],
            subject: `Confirmed: MarketLensAI Consultation (${appointmentDate} at ${timeSlot} UTC)`,
            html: htmlBody,
            attachments: [
              {
                filename: 'marketlensai-consultation.ics',
                content: Buffer.from(icsContent).toString('base64'),
              },
            ],
          }),
        });
        if (resendRes.ok) emailSent = true;
      } catch (err) {
        console.error('Resend email warning:', err);
      }
    }

    // Option B: Nodemailer SMTP / Gmail
    if (!emailSent && process.env.SMTP_USER && process.env.SMTP_PASS) {
      try {
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST || 'smtp.gmail.com',
          port: Number(process.env.SMTP_PORT || 465),
          secure: true,
          auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          },
        });

        await transporter.sendMail({
          from: `"MarketLensAI" <${process.env.SMTP_USER}>`,
          to: `${email}, ${adminEmail}`,
          subject: `Confirmed: MarketLensAI Consultation (${appointmentDate} at ${timeSlot} UTC)`,
          html: htmlBody,
          icalEvent: {
            filename: 'marketlensai-consultation.ics',
            method: 'REQUEST',
            content: icsContent,
          },
        });
        emailSent = true;
      } catch (smtpErr) {
        console.error('SMTP email warning:', smtpErr);
      }
    }

    // Pre-filled Google Calendar link as instant fallback/convenience
    const compactStart = startIso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const compactEnd = endIso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const googleCalendarUrl = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(
      eventSummary
    )}&dates=${compactStart}/${compactEnd}&details=${encodeURIComponent(
      eventDescription
    )}&add=${encodeURIComponent(adminEmail)}`;

    return NextResponse.json({
      success: true,
      appointmentId: bookingUid,
      calendarSynced,
      emailSent,
      googleCalendarUrl,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}