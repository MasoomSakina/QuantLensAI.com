'use client';

import { useState } from 'react';

export default function AppointmentCTA() {
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Form Input States
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [inquiryFocus, setInquiryFocus] = useState('');
  const [appointmentDate, setAppointmentDate] = useState('');
  const [timeSlot, setTimeSlot] = useState('');

  // Submission & Confirmation States
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bookingResult, setBookingResult] = useState<{
    calendarSynced: boolean;
    emailSent: boolean;
    googleCalendarUrl: string;
  } | null>(null);

  const todayIso = new Date().toISOString().split('T')[0];

  const resetAndCloseModal = () => {
    if (submitting) return;
    setIsModalOpen(false);
    setFullName('');
    setEmail('');
    setInquiryFocus('');
    setAppointmentDate('');
    setTimeSlot('');
    setErrorMsg('');
    setBookingResult(null);
  };

  const handleConfirmAppointment = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg('');

    if (!fullName.trim() || !email.trim() || !inquiryFocus.trim() || !appointmentDate || !timeSlot) {
      setErrorMsg('Please complete all required fields before confirming.');
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch('/api/appointments/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          inquiryFocus: inquiryFocus.trim(),
          appointmentDate,
          timeSlot,
        }),
      });

      const rawText = await response.text();
      let data: {
        error?: string;
        calendarSynced?: boolean;
        emailSent?: boolean;
        googleCalendarUrl?: string;
      } = {};

      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(`Server returned an unexpected response (${response.status}).`);
      }

      if (!response.ok) {
        setErrorMsg(data.error || 'Unable to confirm appointment.');
        return;
      }

      setBookingResult({
        calendarSynced: Boolean(data.calendarSynced),
        emailSent: Boolean(data.emailSent),
        googleCalendarUrl: data.googleCalendarUrl || 'https://calendar.google.com',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Network error confirming appointment.';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <section id="approach" className="relative overflow-hidden border-b border-brand-border bg-[#03070E] py-12 lg:py-16">
        {/* Subtle Grid Background */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage: `linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)`,
            backgroundSize: '40px 40px',
          }}
          aria-hidden="true"
        />

        {/* Ambient Glow */}
        <div
          className="pointer-events-none absolute right-0 top-1/2 h-[500px] w-[500px] -translate-y-1/2 translate-x-1/3 rounded-full bg-brand-emerald/10 blur-[120px]"
          aria-hidden="true"
        />

        <div className="relative mx-auto max-w-[85rem] px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-8">
            {/* LEFT COLUMN: Content & CTA */}
            <div className="max-w-xl lg:col-span-5">
              <span className="text-[10px] font-bold tracking-widest uppercase text-slate-500">
                Our Approach
              </span>

              <h2 className="mt-2 text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-6xl">
                Our Trading <br />
                <span className="text-brand-emerald">Methodology</span>
              </h2>

              <p className="mt-5 text-sm leading-relaxed text-slate-300 sm:text-base">
                We employ a systematic, data-driven approach to identify and capture systematic risk premium.
                By combining robust quantitative research with rigorous risk management, we protect
                and grow investor capital.
              </p>

              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                className="group mt-8 flex items-center gap-2 rounded-lg border border-brand-emerald bg-brand-emerald/10 px-6 py-2.5 text-sm font-bold text-brand-emerald transition-all hover:bg-brand-emerald hover:text-[#060B13]"
              >
                Invest With Us
                <svg
                  className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 19L19 5M19 5v10M19 5H9" />
                </svg>
              </button>

              {/* Bottom Feature Pills */}
              <div className="mt-10 flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5 rounded-md border border-slate-700/60 bg-slate-800/30 px-3 py-1.5 text-xs font-medium text-slate-400">
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                    />
                  </svg>
                  Alpha Generation
                </div>
                <div className="flex items-center gap-1.5 rounded-md border border-slate-700/60 bg-slate-800/30 px-3 py-1.5 text-xs font-medium text-slate-400">
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                    />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  Risk Management
                </div>
                <div className="flex items-center gap-1.5 rounded-md border border-slate-700/60 bg-slate-800/30 px-3 py-1.5 text-xs font-medium text-slate-400">
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                  </svg>
                  Investor Onboarding
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: 3D Dashboard */}
            <div className="lg:col-span-7 relative z-10" style={{ perspective: '1200px' }}>
              <div
                className="relative w-full rounded-2xl border border-slate-700/50 bg-gradient-to-br from-[#0F1C2B]/95 to-[#060D15]/95 p-6 shadow-[-30px_20px_50px_rgba(0,0,0,0.5)] backdrop-blur-xl transition-transform duration-500 hover:rotate-y-[-10deg]"
                style={{
                  transform: 'rotateY(-15deg) rotateX(4deg) scale(1.05)',
                  transformStyle: 'preserve-3d',
                }}
              >
                <div className="mb-6">
                  <h3 className="text-sm font-bold text-white sm:text-base">Strategic Overview &amp; Risk Oversight</h3>
                  <p className="mt-1 text-[10px] text-slate-400 sm:text-xs">
                    A high-level view of our trading style, risk management frameworks, and portfolio operations.
                  </p>
                </div>

                <div className="relative grid grid-cols-1 gap-4 sm:grid-cols-12">
                  <div className="pointer-events-none absolute inset-0 hidden sm:block">
                    <svg className="h-full w-full" fill="none">
                      <path
                        d="M 40% 30% C 45% 30%, 55% 45%, 60% 45%"
                        stroke="#1AD1D7"
                        strokeWidth="1"
                        strokeDasharray="2 3"
                        opacity="0.4"
                      />
                      <path
                        d="M 40% 70% C 45% 70%, 55% 85%, 60% 85%"
                        stroke="#1AD1D7"
                        strokeWidth="1"
                        strokeDasharray="2 3"
                        opacity="0.4"
                      />
                    </svg>
                  </div>

                  {/* Panel 1: Trading Desk Activity */}
                  <div className="flex flex-col rounded-xl border border-slate-700/40 bg-[#060B12]/80 p-4 sm:col-span-5 relative z-10">
                    <div className="mb-4 flex items-center justify-between">
                      <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400">
                        Trading Desk Activity
                      </span>
                      <svg className="h-3 w-3 text-slate-600" fill="currentColor" viewBox="0 0 20 20">
                        <path d="M5 3a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2V5a2 2 0 00-2-2H5zM5 11a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2v-2a2 2 0 00-2-2H5zM11 5a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V5zM11 13a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
                      </svg>
                    </div>

                    <div className="flex flex-1 gap-2">
                      <div className="flex flex-col justify-between text-[7px] text-slate-600 py-1">
                        <span>12 AM</span>
                        <span>04 AM</span>
                        <span>08 AM</span>
                        <span>12 PM</span>
                        <span>04 PM</span>
                      </div>
                      <div className="grid flex-1 grid-cols-4 gap-1.5">
                        {[...Array(20)].map((_, i) => {
                          const isBrightGreen = [2, 5, 8, 14, 18, 19].includes(i);
                          const isCyan = [3, 9, 15].includes(i);
                          const isDimGreen = [0, 6, 12, 16].includes(i);

                          let bgClass = 'bg-slate-800/40';
                          if (isBrightGreen) bgClass = 'bg-brand-emerald shadow-[0_0_8px_rgba(16,214,146,0.3)]';
                          else if (isCyan) bgClass = 'bg-brand-cyan/70';
                          else if (isDimGreen) bgClass = 'bg-brand-emerald/30';

                          return <div key={i} className={`rounded-sm ${bgClass} transition-colors hover:bg-brand-emerald`} />;
                        })}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-2 text-[8px] text-slate-500">
                      <span>Available slots</span>
                      <div className="flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-brand-emerald"></span>
                        <span className="text-brand-emerald">Active</span>
                      </div>
                    </div>
                  </div>

                  {/* Panel 2 Stack */}
                  <div className="flex flex-col gap-3 sm:col-span-7 relative z-10">
                    <div className="rounded-xl border border-slate-700/40 bg-[#060B12]/80 p-4">
                      <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400">
                        RT System Performance
                      </span>
                      <div className="mt-2 h-10 w-full overflow-hidden">
                        <svg viewBox="0 0 200 40" preserveAspectRatio="none" className="h-full w-full">
                          <path
                            d="M0 35 L20 30 L40 38 L60 20 L80 25 L100 10 L120 15 L140 5 L160 20 L180 8 L200 12"
                            fill="none"
                            stroke="#1AD1D7"
                            strokeWidth="1.5"
                          />
                          <path
                            d="M0 35 L20 30 L40 38 L60 20 L80 25 L100 10 L120 15 L140 5 L160 20 L180 8 L200 12 L200 40 L0 40 Z"
                            fill="url(#chartGradient1)"
                            opacity="0.15"
                          />
                          <defs>
                            <linearGradient id="chartGradient1" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#1AD1D7" />
                              <stop offset="100%" stopColor="transparent" />
                            </linearGradient>
                          </defs>
                        </svg>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-700/40 bg-[#060B12]/80 p-3">
                      <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400">
                        02 / Risk Management
                      </span>
                      <div className="mt-2 flex items-center justify-between">
                        <div className="flex gap-2">
                          <div className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-emerald/20 text-brand-emerald">
                            <svg className="h-2.5 w-2.5" fill="currentColor" viewBox="0 0 20 20">
                              <path
                                fillRule="evenodd"
                                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                                clipRule="evenodd"
                              />
                            </svg>
                          </div>
                          <div className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-emerald/20 text-brand-emerald">
                            <svg className="h-2.5 w-2.5" fill="currentColor" viewBox="0 0 20 20">
                              <path
                                fillRule="evenodd"
                                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                                clipRule="evenodd"
                              />
                            </svg>
                          </div>
                          <div className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-emerald text-[#050B14]">
                            <svg className="h-2.5 w-2.5" fill="currentColor" viewBox="0 0 20 20">
                              <path
                                fillRule="evenodd"
                                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                                clipRule="evenodd"
                              />
                            </svg>
                          </div>
                        </div>
                        <div className="text-right leading-tight">
                          <div className="text-[8px] text-slate-300">Threshold</div>
                          <div className="text-[9px] font-bold text-brand-cyan">Max V@R</div>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-700/40 bg-[#060B12]/80 p-3">
                      <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400">
                        03 / Institutional Onboarding
                      </span>
                      <div className="mt-2 flex items-center justify-between">
                        <div className="flex -space-x-1.5">
                          <div className="h-6 w-6 rounded-full border border-slate-600 bg-slate-700"></div>
                          <div className="h-6 w-6 rounded-full border border-slate-600 bg-slate-600"></div>
                          <div className="flex h-6 w-6 items-center justify-center rounded-full border border-brand-emerald bg-brand-emerald/20 text-[8px] font-bold text-brand-emerald">
                            +2
                          </div>
                        </div>
                        <div className="flex flex-col gap-1.5 items-end">
                          <div className="h-1 w-12 rounded-full bg-slate-700"></div>
                          <div className="h-1 w-16 rounded-full bg-slate-700"></div>
                          <div className="h-1 w-8 rounded-full bg-brand-emerald/80 shadow-[0_0_5px_#10D692]"></div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Consultation Booking Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
          <div
            className="fixed inset-0 bg-[#03070E]/90 backdrop-blur-sm transition-opacity"
            onClick={resetAndCloseModal}
            aria-hidden="true"
          />

          <div className="relative w-full max-w-lg overflow-hidden rounded-xl border border-slate-700/80 bg-[#0B1522] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 bg-[#070D15] px-6 py-4">
              <h3 className="text-lg font-bold text-white">Schedule Consultation</h3>
              <button
                type="button"
                onClick={resetAndCloseModal}
                className="text-slate-400 transition hover:text-white focus:outline-none"
              >
                ✕
              </button>
            </div>

            {bookingResult ? (
              <div className="space-y-4 p-6 text-sm">
                <div className="rounded-lg border border-brand-emerald/30 bg-brand-emerald/10 p-4">
                  <div className="flex items-center gap-2 font-bold text-brand-emerald">
                    <span>✓</span>
                    <span>Appointment Saved &amp; Scheduled</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-300">
                    Thank you, <strong className="text-white">{fullName}</strong>. Your 30-minute institutional briefing
                    is confirmed for <strong className="text-white">{appointmentDate}</strong> at{' '}
                    <strong className="text-white">{timeSlot} UTC</strong>.
                  </p>
                  <ul className="mt-3 space-y-1 text-[11px] text-slate-300">
                    <li>• Saved to MarketLensAI booking ledger</li>
                    <li>
                      • {bookingResult.calendarSynced
                        ? 'Added to both your and the admin Google Calendar'
                        : 'Google Calendar invite ready below'}
                    </li>
                    <li>
                      • {bookingResult.emailSent
                        ? `Confirmation email sent to ${email}`
                        : `Confirmation prepared for ${email}`}
                    </li>
                  </ul>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <a
                    href={bookingResult.googleCalendarUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-brand-cyan/40 bg-brand-cyan/10 px-4 py-2 text-xs font-bold text-brand-cyan transition hover:bg-brand-cyan hover:text-[#060B13]"
                  >
                    Open in Google Calendar ↗
                  </a>
                  <button
                    type="button"
                    onClick={resetAndCloseModal}
                    className="rounded-lg bg-brand-emerald px-5 py-2 font-bold text-[#060B13] transition hover:bg-brand-cyan"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form className="space-y-5 p-6 text-sm" onSubmit={handleConfirmAppointment}>
                {errorMsg && (
                  <div className="rounded-md border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-300">
                    {errorMsg}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-400">Full Name</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Jane Doe"
                      className="w-full rounded-md border border-slate-700 bg-[#070D15] px-3 py-2 text-white placeholder-slate-600 focus:border-brand-emerald focus:outline-none focus:ring-1 focus:ring-brand-emerald"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-400">Institutional Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="jane@institution.com"
                      className="w-full rounded-md border border-slate-700 bg-[#070D15] px-3 py-2 text-white placeholder-slate-600 focus:border-brand-emerald focus:outline-none focus:ring-1 focus:ring-brand-emerald"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block font-medium text-slate-400">Inquiry Focus</label>
                  <textarea
                    required
                    rows={3}
                    value={inquiryFocus}
                    onChange={(e) => setInquiryFocus(e.target.value)}
                    placeholder="E.g., I'd like to review the Layer 3 XGBoost SHAP visualizations..."
                    className="w-full resize-none rounded-md border border-slate-700 bg-[#070D15] px-3 py-2 text-white placeholder-slate-600 focus:border-brand-emerald focus:outline-none focus:ring-1 focus:ring-brand-emerald"
                  />
                </div>

                <div className="grid grid-cols-1 gap-5 rounded-lg border border-slate-800 bg-[#070D15]/50 p-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-400">Select Date</label>
                    <input
                      type="date"
                      required
                      min={todayIso}
                      value={appointmentDate}
                      onChange={(e) => setAppointmentDate(e.target.value)}
                      className="w-full rounded-md border border-slate-700 bg-[#070D15] px-3 py-2 text-white focus:border-brand-emerald focus:outline-none focus:ring-1 focus:ring-brand-emerald [color-scheme:dark]"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-400">30-Min Time Slot</label>
                    <select
                      required
                      value={timeSlot}
                      onChange={(e) => setTimeSlot(e.target.value)}
                      className="w-full rounded-md border border-slate-700 bg-[#070D15] px-3 py-2 text-white focus:border-brand-emerald focus:outline-none focus:ring-1 focus:ring-brand-emerald"
                    >
                      <option value="" disabled className="text-slate-500">
                        Select slot...
                      </option>
                      <option value="09:00">09:00 AM (UTC)</option>
                      <option value="09:30">09:30 AM (UTC)</option>
                      <option value="14:00">02:00 PM (UTC)</option>
                      <option value="14:30">02:30 PM (UTC)</option>
                    </select>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={resetAndCloseModal}
                    className="rounded-lg border border-slate-700 bg-transparent px-4 py-2 font-medium text-slate-400 transition hover:bg-[#070D15] hover:text-white disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-lg bg-brand-emerald px-5 py-2 font-bold text-[#060B13] shadow-[0_0_10px_rgba(16,214,146,0.2)] transition hover:bg-brand-cyan hover:shadow-[0_0_15px_rgba(26,209,215,0.4)] disabled:opacity-50"
                  >
                    {submitting ? 'Scheduling...' : 'Confirm Appointment'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}