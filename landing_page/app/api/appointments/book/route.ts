import { after, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { google } from 'googleapis';
import { sendBookingEmails } from '@/lib/bookingEmails';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim();
    const inquiryFocus = String(body.inquiryFocus || '').trim();
    const appointmentDate = String(body.appointmentDate || '').trim();
    const timeSlot = String(body.timeSlot || '').trim();
    const reason = String(body.reason || '').trim() || null;
    const portalMessage = String(body.message || '').trim() || null;

    const rawInitialAmount =
      body.initialAmount !== null &&
      body.initialAmount !== undefined &&
      body.initialAmount !== ''
        ? Number(body.initialAmount)
        : null;
    const initialAmount =
      rawInitialAmount !== null && Number.isFinite(rawInitialAmount) && rawInitialAmount > 0
        ? Math.round(rawInitialAmount * 100) / 100
        : null;

    if (!fullName || !email || !inquiryFocus || !appointmentDate || !timeSlot) {
      return NextResponse.json(
        { error: 'All appointment fields are required.' },
        { status: 400 }
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: 'Please provide a valid email address.' },
        { status: 400 }
      );
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(appointmentDate) || !/^\d{2}:\d{2}$/.test(timeSlot)) {
      return NextResponse.json(
        { error: 'Invalid date or time slot format.' },
        { status: 400 }
      );
    }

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
    const adminEmail = (process.env.ADMIN_EMAIL || 'masoomsakina88@gmail.com').trim();
    const bookingUid = crypto.randomUUID();

    // Verify optional Bearer token so user_id cannot be spoofed from request body
    let verifiedUserId: string | null = null;
    const authHeader = request.headers.get('authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) {
        const { data: authUser, error: authErr } = await supabase.auth.getUser(token);
        if (!authErr && authUser?.user?.id) {
          verifiedUserId = authUser.user.id;
        }
      }
    }

    // 1. Save booking to Supabase (INSERT-only so anon RLS succeeds without SELECT/UPDATE)
    const baseRow = {
      full_name: fullName,
      email,
      inquiry_focus: inquiryFocus,
      appointment_date: appointmentDate,
      time_slot: timeSlot,
      status: 'Confirmed',
    };

    const extendedRow = {
      ...baseRow,
      ...(verifiedUserId ? { user_id: verifiedUserId } : {}),
      ...(reason ? { reason } : {}),
      ...(portalMessage ? { message: portalMessage } : {}),
      ...(initialAmount !== null ? { initial_amount: initialAmount } : {}),
    };

    let { error: dbError } = await supabase.from('appointments').insert(extendedRow);
    if (dbError && (dbError.code === '42703' || dbError.code === 'PGRST204')) {
      console.warn('[book] Extended appointments columns unavailable; retrying base insert:', dbError.message);
      const retry = await supabase.from('appointments').insert(baseRow);
      dbError = retry.error;
    }

    if (dbError) {
      return NextResponse.json(
        { error: `Database error: ${dbError.message}` },
        { status: 500 }
      );
    }

    const eventSummary = `QuantLensAI Institutional Consultation — ${fullName}`;
    const eventDescription = [
      `Investor: ${fullName} (${email})`,
      `Scheduled Time: ${appointmentDate} at ${timeSlot} UTC (30 mins)`,
      `Inquiry Focus: ${inquiryFocus}`,
    ].join('\n');

    const compactStart = startIso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const compactEnd = endIso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const googleCalendarUrl = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(
      eventSummary
    )}&dates=${compactStart}/${compactEnd}&details=${encodeURIComponent(
      eventDescription
    )}&add=${encodeURIComponent(adminEmail)}`;

    const rawResendKey = (process.env.RESEND_API_KEY || '').trim();
    const resendConfigured = Boolean(rawResendKey && rawResendKey !== 'your_resend_api_key');

    // 2. Run Google Calendar sync + Resend client/admin emails AFTER returning the HTTP response
    after(async () => {
      const tasks: Promise<void>[] = [];

      const googleClientId = process.env.GOOGLE_CLIENT_ID;
      const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
      const googleRefreshToken = process.env.GOOGLE_CALENDAR_REFRESH_TOKEN;

      if (googleClientId && googleClientSecret && googleRefreshToken) {
        tasks.push(
          (async () => {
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
                    { email: adminEmail, displayName: 'QuantLensAI Admin' },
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
              console.log('[book] Google Calendar event created for', bookingUid);
            } catch (calErr) {
              console.error('[book] Google Calendar sync warning:', calErr);
            }
          })()
        );
      }

      if (resendConfigured) {
        tasks.push(
          (async () => {
            try {
              const result = await sendBookingEmails({
                name: fullName,
                email,
                inquiry: inquiryFocus,
                date: appointmentDate,
                timeSlot,
                calendarUrl: googleCalendarUrl,
              });
              console.log('[book] Resend email result:', bookingUid, result);
            } catch (emailErr) {
              console.error('[book] Resend email warning:', emailErr);
            }
          })()
        );
      } else {
        console.error('[book] RESEND_API_KEY missing or placeholder; emails not sent.');
      }

      await Promise.allSettled(tasks);
    });

    return NextResponse.json({
      success: true,
      appointmentId: bookingUid,
      calendarSynced: false,
      emailSent: false,
      emailQueued: resendConfigured,
      googleCalendarUrl,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}