'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabaseClient';

export type ClientType = 'viewer' | 'investor';

interface AppointmentRow {
  id: string;
  user_id?: string | null;
  full_name: string;
  email: string;
  inquiry_focus: string;
  appointment_date: string;
  time_slot: string;
  status: string;
  reason?: string | null;
  message?: string | null;
  initial_amount?: number | string | null;
  created_at?: string;
}

interface AppointmentTabProps {
  userId: string;
  userEmail: string;
  userName?: string;
  clientType: ClientType;
  initialCapital: number;
  replayDate: string | null;
  strategyBalance: number;
  basePrincipal: number;
  latestTradeNum: number;
  onCapitalRequestSubmitted?: () => void;
}

const TIME_SLOTS = [
  { value: '09:00', label: '09:00 AM UTC' },
  { value: '09:30', label: '09:30 AM UTC' },
  { value: '10:00', label: '10:00 AM UTC' },
  { value: '10:30', label: '10:30 AM UTC' },
  { value: '11:00', label: '11:00 AM UTC' },
  { value: '11:30', label: '11:30 AM UTC' },
  { value: '12:00', label: '12:00 PM UTC' },
  { value: '13:00', label: '01:00 PM UTC' },
  { value: '14:00', label: '02:00 PM UTC' },
  { value: '15:00', label: '03:00 PM UTC' },
  { value: '16:00', label: '04:00 PM UTC' },
  { value: '17:00', label: '05:00 PM UTC' },
];

const VIEWER_REASONS = [
  'Start Investing ($100,000 Initial Capital)',
  'Investment Strategy Guidance',
  'Platform & Risk Walkthrough',
  'Account Support',
];

const INVESTOR_REASONS = [
  'Investment Strategy Guidance',
  'Withdraw & Invest Queries',
  'Account Support',
  'Portfolio Review',
];

const DEFAULT_INITIAL_AMOUNT = 100000;
const MAX_MESSAGE_LEN = 500;

function formatCurrency(val: number, decimals = 0): string {
  return `$${Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function getTomorrowIsoUTC(): string {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

function getTodayIsoUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatDisplayDate(iso: string): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatSlotLabel(slot24: string): string {
  const found = TIME_SLOTS.find((s) => s.value === slot24);
  if (found) return found.label;
  const m = slot24.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return `${slot24} UTC`;
  let h = Number(m[1]);
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${String(h).padStart(2, '0')}:${m[2]} ${suffix} UTC`;
}

function buildCalendarLink(dateIso: string, slot24: string, name: string, details: string): string {
  const start = new Date(`${dateIso}T${slot24}:00.000Z`);
  if (Number.isNaN(start.getTime())) return 'https://calendar.google.com/calendar';
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const compact = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `QuantLensAI Consultation — ${name}`,
    dates: `${compact(start)}/${compact(end)}`,
    details,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export default function AppointmentTab({
  userId,
  userEmail,
  userName,
  clientType,
  initialCapital,
  replayDate,
  strategyBalance,
  basePrincipal,
  latestTradeNum,
  onCapitalRequestSubmitted,
}: AppointmentTabProps) {
  const supabase = useMemo(() => createClient(), []);
  const isInvestor = clientType === 'investor';
  const reasons = isInvestor ? INVESTOR_REASONS : VIEWER_REASONS;
  const displayName = userName?.trim() || userEmail.split('@')[0] || 'Client';

  const [appointmentDate, setAppointmentDate] = useState<string>(getTomorrowIsoUTC);
  const [timeSlot, setTimeSlot] = useState<string>('10:00');
  const [reason, setReason] = useState<string>(reasons[0]);
  const [initialAmountInput, setInitialAmountInput] = useState<string>(String(DEFAULT_INITIAL_AMOUNT));
  const [submitInvestmentRequest, setSubmitInvestmentRequest] = useState<boolean>(false);
  const [message, setMessage] = useState<string>('');

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const [upcoming, setUpcoming] = useState<AppointmentRow | null>(null);
  const [loadingUpcoming, setLoadingUpcoming] = useState<boolean>(true);
  const [latestCalendarUrl, setLatestCalendarUrl] = useState<string | null>(null);

  const [editingReschedule, setEditingReschedule] = useState<boolean>(false);
  const [rescheduleDate, setRescheduleDate] = useState<string>('');
  const [rescheduleSlot, setRescheduleSlot] = useState<string>('10:00');
  const [confirmCancel, setConfirmCancel] = useState<boolean>(false);
  const [updatingBooking, setUpdatingBooking] = useState<boolean>(false);

  useEffect(() => {
    setReason((prev) => (reasons.includes(prev) ? prev : reasons[0]));
    if (isInvestor) {
      setSubmitInvestmentRequest(false);
    }
  }, [isInvestor, reasons]);

  const fetchUpcomingAppointment = useCallback(
    async (opts?: { keepOptimisticOnError?: boolean }) => {
      if (!userEmail) {
        setLoadingUpcoming(false);
        return;
      }
      if (!opts?.keepOptimisticOnError) setLoadingUpcoming(true);
      try {
        const todayIso = getTodayIsoUTC();
        const { data, error } = await supabase
          .from('appointments')
          .select('*')
          .neq('status', 'Cancelled')
          .gte('appointment_date', todayIso)
          .order('appointment_date', { ascending: true })
          .order('time_slot', { ascending: true })
          .limit(50);

        if (error) {
          if (!opts?.keepOptimisticOnError) setUpcoming(null);
          return;
        }

        const normalizedEmail = userEmail.trim().toLowerCase();
        const mine =
          ((data || []) as AppointmentRow[]).find(
            (r) =>
              (Boolean(userId) && r.user_id === userId) ||
              (r.email || '').trim().toLowerCase() === normalizedEmail
          ) || null;

        if (mine) {
          setUpcoming(mine);
          setRescheduleDate(mine.appointment_date);
          setRescheduleSlot(mine.time_slot);
        } else if (!opts?.keepOptimisticOnError) {
          setUpcoming(null);
        }
      } finally {
        setLoadingUpcoming(false);
      }
    },
    [supabase, userEmail, userId]
  );

  useEffect(() => {
    fetchUpcomingAppointment();
  }, [fetchUpcomingAppointment]);

  const handleBookAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);

    const trimmedMsg = message.trim();
    if (!appointmentDate || !timeSlot || !reason) {
      setNotice({ kind: 'error', text: 'Please select a date, time, and reason for your appointment.' });
      return;
    }
    if (!trimmedMsg) {
      setNotice({ kind: 'error', text: 'Please enter a brief message explaining why you want to book an appointment.' });
      return;
    }

    const parsedAmount = Number(initialAmountInput.replace(/[^0-9.]/g, ''));
    if (!isInvestor && (!Number.isFinite(parsedAmount) || parsedAmount <= 0)) {
      setNotice({ kind: 'error', text: 'Please enter a valid initial investment amount (e.g., 100000).' });
      return;
    }

    const inquiryFocus = isInvestor
      ? `${reason} — ${trimmedMsg}`
      : `${reason} | Initial Allocation: ${formatCurrency(parsedAmount, 2)} — ${trimmedMsg}`;

    setSubmitting(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (session?.access_token) {
        headers.Authorization = `Bearer ${session.access_token}`;
      }

      const res = await fetch('/api/appointments/book', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fullName: displayName,
          email: session?.user?.email || userEmail,
          inquiryFocus,
          appointmentDate,
          timeSlot,
          reason,
          message: trimmedMsg,
          initialAmount: !isInvestor ? Math.round(parsedAmount * 100) / 100 : null,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        googleCalendarUrl?: string;
      };

      if (!res.ok) {
        setNotice({ kind: 'error', text: payload.error || 'Could not schedule your appointment.' });
        return;
      }

      let depositQueued = false;
      let depositWarning = '';
      if (!isInvestor && submitInvestmentRequest && userId) {
        const authEmail = session?.user?.email?.trim() || userEmail;
        const safeBase = basePrincipal > 0 ? basePrincipal : DEFAULT_INITIAL_AMOUNT;
        const unitPrice = strategyBalance > 0 ? strategyBalance / safeBase : 1;

        const { error: reqErr } = await supabase.from('capital_requests').insert({
          user_id: session?.user?.id || userId,
          user_email: authEmail,
          request_type: 'deposit',
          amount: Math.round(parsedAmount * 100) / 100,
          replay_date: replayDate || appointmentDate,
          unit_price: Number(unitPrice.toFixed(8)),
          after_trade_num: latestTradeNum,
          status: 'pending',
          is_initial: true,
        });

        if (!reqErr) {
          depositQueued = true;
          onCapitalRequestSubmitted?.();
        } else {
          depositWarning = ` (Appointment booked, but initial investment request failed: ${reqErr.message})`;
        }
      }

      if (payload.googleCalendarUrl) {
        setLatestCalendarUrl(payload.googleCalendarUrl);
      }

      setUpcoming({
        id: 'optimistic',
        user_id: userId,
        full_name: displayName,
        email: session?.user?.email || userEmail,
        inquiry_focus: inquiryFocus,
        appointment_date: appointmentDate,
        time_slot: timeSlot,
        status: 'Confirmed',
        reason,
        message: trimmedMsg,
        initial_amount: !isInvestor ? Math.round(parsedAmount * 100) / 100 : null,
      });
      setRescheduleDate(appointmentDate);
      setRescheduleSlot(timeSlot);
      setEditingReschedule(false);
      setConfirmCancel(false);
      setMessage('');

      setNotice({
        kind: depositWarning ? 'error' : 'success',
        text: depositQueued
          ? `Appointment confirmed for ${formatDisplayDate(appointmentDate)} at ${formatSlotLabel(timeSlot)}, and your ${formatCurrency(parsedAmount, 2)} initial investment request was sent to the Admin Approval Queue.`
          : `Appointment confirmed for ${formatDisplayDate(appointmentDate)} at ${formatSlotLabel(timeSlot)}. A confirmation email has been queued.${depositWarning}`,
      });

      await fetchUpcomingAppointment({ keepOptimisticOnError: true });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveReschedule = async () => {
    if (!upcoming || upcoming.id === 'optimistic' || !rescheduleDate || !rescheduleSlot) return;
    setUpdatingBooking(true);
    setNotice(null);
    try {
      const { error } = await supabase
        .from('appointments')
        .update({
          appointment_date: rescheduleDate,
          time_slot: rescheduleSlot,
          status: 'Rescheduled',
          updated_at: new Date().toISOString(),
        })
        .eq('id', upcoming.id);

      if (error) {
        setNotice({ kind: 'error', text: `Failed to reschedule: ${error.message}` });
        return;
      }

      setUpcoming({
        ...upcoming,
        appointment_date: rescheduleDate,
        time_slot: rescheduleSlot,
        status: 'Rescheduled',
      });
      setLatestCalendarUrl(null);
      setEditingReschedule(false);
      setNotice({
        kind: 'success',
        text: `Appointment rescheduled to ${formatDisplayDate(rescheduleDate)} at ${formatSlotLabel(rescheduleSlot)}.`,
      });
    } finally {
      setUpdatingBooking(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!upcoming || upcoming.id === 'optimistic') return;
    setUpdatingBooking(true);
    setNotice(null);
    try {
      const { error } = await supabase
        .from('appointments')
        .update({
          status: 'Cancelled',
          updated_at: new Date().toISOString(),
        })
        .eq('id', upcoming.id);

      if (error) {
        setNotice({ kind: 'error', text: `Failed to cancel appointment: ${error.message}` });
        return;
      }

      setUpcoming(null);
      setLatestCalendarUrl(null);
      setConfirmCancel(false);
      setEditingReschedule(false);
      setNotice({ kind: 'success', text: 'Your upcoming appointment has been cancelled.' });
    } finally {
      setUpdatingBooking(false);
    }
  };

  const isOptimistic = upcoming?.id === 'optimistic';
  const activeCalendarHref = upcoming
    ? latestCalendarUrl ||
      buildCalendarLink(upcoming.appointment_date, upcoming.time_slot, upcoming.full_name, upcoming.inquiry_focus)
    : '#';

  const displayedInitialAmount = isInvestor
    ? initialCapital > 0
      ? initialCapital
      : DEFAULT_INITIAL_AMOUNT
    : DEFAULT_INITIAL_AMOUNT;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-5 py-4 shadow-sm">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-slate-900 text-[#10D692] flex items-center justify-center shrink-0">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">
              Book a meeting with our team and get expert guidance on your investment journey.
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Account Status:{' '}
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ml-1 ${
                  isInvestor
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {isInvestor ? 'Active Investor' : 'Viewer — Fund Preview'}
              </span>
            </p>
          </div>
        </div>
        <div className="self-start sm:self-auto text-right">
          <p className="text-sm italic font-semibold text-amber-700">Your Goals, Our Guidance</p>
        </div>
      </div>

      {/* Status Notice */}
      {notice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs font-medium border ${
            notice.kind === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-bold opacity-70 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {/* Top Two Highlight Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-amber-50/70 rounded-xl border border-amber-200 p-5 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-amber-100 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <p className="text-xs font-bold text-slate-600">
              {isInvestor ? 'Your Initial Investment' : 'Initial Investment Amount'}
            </p>
            <p className="text-2xl font-extrabold font-mono text-slate-900 mt-0.5">
              {formatCurrency(displayedInitialAmount, isInvestor ? 2 : 0)}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              {isInvestor
                ? 'Active capital invested in QuantLensAI'
                : 'Standard initial allocation to invest in our capital'}
            </p>
          </div>
        </div>

        <div className="bg-amber-50/70 rounded-xl border border-amber-200 p-5 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-slate-900 text-amber-300 flex items-center justify-center shrink-0">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <p className="text-xs font-bold text-slate-600">Minimum Principal Lock Period</p>
            <p className="text-2xl font-extrabold text-slate-900 mt-0.5">12 Months</p>
            <p className="text-xs text-slate-500 mt-0.5">
              Your investment is locked for 12 months before 20% or full withdrawal
            </p>
          </div>
        </div>
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Book Your Appointment Card */}
        <form
          onSubmit={handleBookAppointment}
          className="lg:col-span-7 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
        >
          <div className="bg-[#080E1A] px-6 py-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-amber-400/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </span>
              <h2 className="text-sm font-bold text-white">Book Your Appointment</h2>
            </div>
            <span className="text-[11px] italic text-slate-300 hidden sm:inline">
              Let&apos;s discuss your investment goals
            </span>
          </div>

          <div className="p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="ql-appt-date" className="block text-xs font-bold text-slate-700 mb-1.5">
                  Select Date
                </label>
                <input
                  id="ql-appt-date"
                  type="date"
                  min={getTodayIsoUTC()}
                  value={appointmentDate}
                  onChange={(e) => setAppointmentDate(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                />
              </div>

              <div>
                <label htmlFor="ql-appt-time" className="block text-xs font-bold text-slate-700 mb-1.5">
                  Select Time (UTC)
                </label>
                <select
                  id="ql-appt-time"
                  value={timeSlot}
                  onChange={(e) => setTimeSlot(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                >
                  {TIME_SLOTS.map((slot) => (
                    <option key={slot.value} value={slot.value}>
                      {slot.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="ql-appt-reason" className="block text-xs font-bold text-slate-700 mb-1.5">
                Reason for Appointment
              </label>
              <select
                id="ql-appt-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
              >
                {reasons.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            {!isInvestor && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 space-y-2.5">
                <label htmlFor="ql-init-amount" className="block text-xs font-bold text-slate-800">
                  Initial Investment Amount (USD)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-mono text-sm font-bold">
                    $
                  </span>
                  <input
                    id="ql-init-amount"
                    type="number"
                    min="1"
                    step="any"
                    value={initialAmountInput}
                    onChange={(e) => setInitialAmountInput(e.target.value)}
                    placeholder="100000"
                    className="w-full pl-8 pr-3 py-2.5 rounded-lg border border-amber-300 bg-white text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  />
                </div>
                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={submitInvestmentRequest}
                    onChange={(e) => setSubmitInvestmentRequest(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                  />
                  <span>
                    Also submit this initial investment request to the <strong>Admin Approval Queue</strong> so my personal Investor dashboard activates once approved.
                  </span>
                </label>
              </div>
            )}

            <div>
              <label htmlFor="ql-appt-message" className="block text-xs font-bold text-slate-700 mb-1.5">
                Your Message
              </label>
              <div className="relative">
                <textarea
                  id="ql-appt-message"
                  rows={4}
                  maxLength={MAX_MESSAGE_LEN}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Tell us why you want to book an appointment..."
                  required
                  className="w-full px-3.5 py-2.5 pb-6 rounded-lg border border-slate-300 text-sm text-slate-900 resize-none focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                />
                <span className="absolute right-3 bottom-2 text-[11px] font-mono text-slate-400">
                  {message.length}/{MAX_MESSAGE_LEN}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-5 rounded-xl bg-amber-400 hover:bg-amber-500 disabled:opacity-60 text-slate-900 text-sm font-extrabold shadow-sm transition flex items-center justify-center gap-2"
            >
              {submitting ? 'Booking Appointment...' : 'Book Appointment →'}
            </button>
          </div>
        </form>

        {/* Right Column: Why Book + Green Your Next Appointment Card */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <span className="w-6 h-6 rounded-md bg-amber-100 text-amber-600 flex items-center justify-center text-xs font-extrabold">
                ★
              </span>
              Why Book an Appointment?
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 space-y-1.5">
                <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                  </svg>
                </div>
                <p className="text-xs font-bold text-slate-900">Investment Strategy Guidance</p>
                <p className="text-[11px] text-slate-500">Plan your smart investment strategy</p>
              </div>

              <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 space-y-1.5">
                <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2z" />
                  </svg>
                </div>
                <p className="text-xs font-bold text-slate-900">Withdraw &amp; Invest Queries</p>
                <p className="text-[11px] text-slate-500">Get help with deposits and withdrawals</p>
              </div>

              <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 space-y-1.5">
                <div className="w-9 h-9 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 5.636l-3.536 3.536m0 5.656l3.536 3.536M9.172 9.172L5.636 5.636m3.536 9.192l-3.536 3.536M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-5 0a4 4 0 11-8 0 4 4 0 018 0z" />
                  </svg>
                </div>
                <p className="text-xs font-bold text-slate-900">Account Support</p>
                <p className="text-[11px] text-slate-500">Resolve any account related issues</p>
              </div>

              <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 space-y-1.5">
                <div className="w-9 h-9 rounded-lg bg-slate-200 text-slate-700 flex items-center justify-center">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <p className="text-xs font-bold text-slate-900">Portfolio Review</p>
                <p className="text-[11px] text-slate-500">Review your performance and reports</p>
              </div>
            </div>
          </div>

          {loadingUpcoming ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-400 text-center">
              Checking upcoming appointments...
            </div>
          ) : upcoming ? (
            <div className="rounded-xl border-2 border-emerald-200 bg-emerald-50/90 p-5 shadow-sm space-y-3.5">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                </span>
                <h3 className="text-sm font-extrabold text-emerald-950">Your Next Appointment</h3>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 bg-white/80 border border-emerald-200/80 rounded-lg px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-slate-800">
                  <span className="font-mono">{formatDisplayDate(upcoming.appointment_date)}</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-mono">{formatSlotLabel(upcoming.time_slot)}</span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-600 text-white">
                  Upcoming
                </span>
              </div>

              {editingReschedule ? (
                <div className="bg-white rounded-lg border border-emerald-200 p-3 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="date"
                      min={getTodayIsoUTC()}
                      value={rescheduleDate}
                      onChange={(e) => setRescheduleDate(e.target.value)}
                      className="px-2.5 py-1.5 rounded-md border border-slate-300 text-xs"
                    />
                    <select
                      value={rescheduleSlot}
                      onChange={(e) => setRescheduleSlot(e.target.value)}
                      className="px-2.5 py-1.5 rounded-md border border-slate-300 text-xs bg-white"
                    >
                      {TIME_SLOTS.map((slot) => (
                        <option key={slot.value} value={slot.value}>
                          {slot.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={updatingBooking}
                      onClick={handleSaveReschedule}
                      className="px-3 py-1 rounded-md text-xs font-bold bg-[#0F766E] text-white hover:bg-[#0D655E] disabled:opacity-50"
                    >
                      {updatingBooking ? 'Saving...' : 'Save Time'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingReschedule(false)}
                      className="px-2.5 py-1 rounded-md text-xs font-semibold border border-slate-300 bg-white text-slate-600"
                    >
                      Back
                    </button>
                  </div>
                </div>
              ) : confirmCancel ? (
                <div className="bg-white rounded-lg border border-rose-200 px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="text-rose-700 font-semibold">Cancel this meeting?</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={updatingBooking}
                      onClick={handleConfirmCancel}
                      className="px-2.5 py-1 rounded-md text-xs font-bold bg-rose-600 text-white disabled:opacity-50"
                    >
                      {updatingBooking ? 'Canceling...' : 'Yes, Cancel'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmCancel(false)}
                      className="px-2.5 py-1 rounded-md text-xs font-semibold border border-slate-300 text-slate-600"
                    >
                      Keep
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-4 pt-1 text-xs font-bold">
                  <button
                    type="button"
                    disabled={isOptimistic}
                    onClick={() => setEditingReschedule(true)}
                    className="text-[#0284C7] hover:underline disabled:opacity-40"
                  >
                    Reschedule
                  </button>
                  <span className="text-emerald-300">|</span>
                  <button
                    type="button"
                    disabled={isOptimistic}
                    onClick={() => setConfirmCancel(true)}
                    className="text-rose-600 hover:underline disabled:opacity-40"
                  >
                    Cancel
                  </button>
                  <span className="text-emerald-300">|</span>
                  <a
                    href={activeCalendarHref}
                    target="_blank"
                    rel="noreferrer"
                    className="text-emerald-700 hover:underline"
                  >
                    Google Calendar ↗
                  </a>
                </div>
              )}
              {isOptimistic && (
                <p className="text-[11px] text-center text-emerald-700">
                  Booking saved. Refreshing record for Reschedule/Cancel (requires the appointments RLS migration).
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-emerald-300 bg-emerald-50/40 p-5 text-center space-y-1">
              <p className="text-xs font-bold text-emerald-900">No Upcoming Appointment</p>
              <p className="text-[11px] text-emerald-700">
                Once you submit the form on the left, your confirmed meeting details will appear here in green.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Disclaimer Bar */}
      <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-5 py-3 flex items-center gap-2.5 text-xs text-slate-700">
        <span className="w-5 h-5 rounded-full bg-slate-900 text-white flex items-center justify-center shrink-0 text-[11px] font-bold">
          i
        </span>
        <span>
          <strong className="text-slate-900">Disclaimer:</strong> Terms, conditions, risks and limitations will be discussed privately in meeting.
        </span>
      </div>
    </div>
  );
}