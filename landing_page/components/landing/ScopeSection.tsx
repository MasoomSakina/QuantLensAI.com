'use client';

import React from 'react';

type AssetType = {
  category: string;
  coverage: string;
  detail: string;
  badge: string;
  icon: React.ReactNode;
};

type OutOfScopeType = {
  label: string;
  detail: string;
};

export default function ScopeSection() {
  const supportedAssets: AssetType[] = [
    {
      category: 'Foreign Exchange',
      coverage: 'Major Currency Pairs',
      detail:
        'Evaluates institutional spot liquidity across major sovereign currencies, capturing central bank policy shifts and session-based volatility.',
      badge: 'MT5',
      icon: (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
      ),
    },
    {
      category: 'Digital Assets',
      coverage: 'High-Liquidity Crypto Instruments',
      detail:
        'Monitors structural momentum shifts across primary digital markets with strict volatility-adjusted risk gating.',
      badge: 'MT5',
      icon: (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
          />
        </svg>
      ),
    },
    {
      category: 'Commodities & Macro',
      coverage: 'Spot Metals & Macroeconomic Indicators',
      detail:
        'Integrates spot precious metals and energy benchmarks alongside macroeconomic indicators to contextualize inflation and regime transitions.',
      badge: 'FRED',
      icon: (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z"
          />
        </svg>
      ),
    },
  ];

  const outOfScopeItems: OutOfScopeType[] = [
    {
      label: 'High-Frequency Trading',
      detail:
        'The architecture does not execute trades in milliseconds or seconds; operations evaluate structured hourly/daily intervals.',
    },
    {
      label: 'Absolute Price Prediction',
      detail:
        'The engine does not guess absolute future prices; it strictly evaluates the win/loss probability of an execution within the current market regime.',
    },
    {
      label: 'Manual Trade Controls',
      detail:
        'The execution loop is fully automated; the system does not provide interactive manual order placement tools or discretionary overrides.',
    },
  ];

  return (
    <section id="scope" className="relative overflow-hidden border-b border-brand-border bg-[#050A12] py-12 sm:py-16">
      {/* Background ambient glow highlights */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div
          className="absolute -left-20 top-1/2 h-[400px] w-[500px] -translate-y-1/2 rounded-full opacity-20 blur-[130px]"
          style={{ background: 'radial-gradient(circle, #10D692 0%, #1AD1D7 50%, transparent 70%)' }}
        />
        <div
          className="absolute -right-20 top-1/2 h-[400px] w-[500px] -translate-y-1/2 rounded-full opacity-20 blur-[130px]"
          style={{ background: 'radial-gradient(circle, #E11D48 0%, #9333EA 50%, transparent 70%)' }}
        />
      </div>

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="mx-auto max-w-3xl text-center">
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-white sm:text-4xl lg:text-5xl">
            Target Universe &amp; Scope Constraints
          </h2>
        </div>

        {/* --- Main Dual Panel Architecture --- */}
        <div className="relative mt-12 grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12 lg:gap-4">
          {/* LEFT CHASSIS: Supported Universe Core */}
          <div className="relative flex h-full flex-col rounded-3xl border-2 border-brand-cyan/40 bg-gradient-to-br from-[#0A1A28]/85 to-[#050F18]/90 p-5 shadow-[0_0_35px_rgba(26,209,215,0.18)] backdrop-blur-xl lg:col-span-5">
            <div className="mb-4 flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-brand-emerald shadow-[0_0_8px_#10D692]" />
              <h3 className="text-sm font-bold tracking-tight text-white">Supported Asset Coverage</h3>
            </div>

            <div className="flex flex-1 flex-col gap-3">
              {supportedAssets.map((asset) => (
                <div
                  key={asset.category}
                  className="flex flex-1 flex-col justify-center rounded-2xl border border-slate-700/60 bg-gradient-to-r from-[#0F2236]/90 to-[#0A1624]/90 p-3.5 shadow-lg transition duration-200 hover:border-brand-cyan/50"
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-brand-cyan/30 bg-brand-cyan/10 text-brand-cyan">
                      {asset.icon}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-brand-emerald">
                          {asset.category}
                        </span>
                        <span className="rounded border border-slate-700/80 bg-slate-900/80 px-2 py-0.5 font-mono text-[9px] font-bold tracking-wider text-slate-400">
                          {asset.badge}
                        </span>
                      </div>
                      <h4 className="mt-1 text-xs font-bold leading-snug text-white">{asset.coverage}</h4>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{asset.detail}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* CENTER BRIDGE: Core Microchip Processor */}
          <div className="relative hidden flex-col items-center justify-center self-center lg:col-span-2 lg:flex">
            <div className="pointer-events-none absolute inset-x-0 h-16 w-full -translate-y-1/2 overflow-visible">
              <svg className="h-full w-full" viewBox="0 0 160 60" fill="none">
                <path d="M 0 30 L 50 30" stroke="#1AD1D7" strokeWidth="2" strokeDasharray="3 3" opacity="0.8" />
                <path d="M 110 30 L 160 30" stroke="#E11D48" strokeWidth="2" strokeDasharray="3 3" opacity="0.8" />
              </svg>
            </div>

            <div className="relative z-10 flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-brand-emerald/70 bg-[#06111D] shadow-[0_0_25px_rgba(16,214,146,0.5)]">
              <div className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-brand-emerald/40 bg-gradient-to-br from-brand-emerald/20 to-brand-cyan/20">
                <svg className="h-6 w-6 animate-pulse text-brand-emerald" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.8}
                    d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z"
                  />
                </svg>
              </div>

              <span className="absolute -top-1 left-2.5 h-1.5 w-1.5 animate-ping rounded-full bg-brand-emerald" />
              <span className="absolute -bottom-1 right-2.5 h-1.5 w-1.5 animate-ping rounded-full bg-rose-500" />
            </div>

            <span className="mt-2 text-center font-mono text-[9px] uppercase tracking-widest text-slate-500">
              Veto Bus
            </span>
          </div>

          {/* RIGHT CHASSIS: Explicit Non-Goals */}
          <div className="relative flex h-full flex-col rounded-3xl border-2 border-rose-500/50 bg-gradient-to-br from-[#220B14]/85 to-[#12050B]/90 p-5 shadow-[0_0_35px_rgba(225,29,72,0.2)] backdrop-blur-xl lg:col-span-5">
            <div className="mb-4 flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500 shadow-[0_0_8px_#F43F5E]" />
              <h3 className="text-sm font-bold tracking-tight text-white">Explicit Non-Goals (Out of Scope)</h3>
            </div>

            <div className="flex flex-1 flex-col gap-3">
              {outOfScopeItems.map((item) => (
                <div
                  key={item.label}
                  className="flex flex-1 flex-col justify-center rounded-2xl border border-rose-950/80 bg-gradient-to-r from-[#2B0E1B]/85 to-[#18070E]/85 p-3.5 shadow-lg transition duration-200 hover:border-rose-500/40"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-rose-400">
                      {item.label}
                    </span>
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-500/20 text-[10px] font-bold text-rose-400">
                      ✕
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-300">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}