export default function RiskPhilosophy() {
  const principles = [
    {
      title: 'Capital Preservation First',
      description:
        'Standard predictive models fail when volatility shifts abruptly. Our architecture treats risk management as the primary objective.',
      badge: 'Defensive Design',
      icon: (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
      graphic: (
        <div className="mt-5 rounded-lg border border-slate-800/80 bg-[#04080F]/90 p-2.5">
          <div className="flex h-12 items-end justify-between gap-0.5 border-b border-dashed border-brand-emerald/40 pb-1">
            <span className="w-1 h-3 rounded-t-sm bg-emerald-500/40" />
            <span className="w-1 h-5 rounded-t-sm bg-emerald-500/50" />
            <span className="w-1 h-4 rounded-t-sm bg-emerald-500/40" />
            <span className="w-1 h-7 rounded-t-sm bg-emerald-500/70" />
            <span className="w-1 h-9 rounded-t-sm bg-emerald-500/80" />
            <span className="w-1 h-6 rounded-t-sm bg-emerald-500/60" />
            <span className="w-1 h-11 rounded-t-sm bg-brand-emerald shadow-[0_0_8px_#10D692]" />
            <span className="w-1 h-7 rounded-t-sm bg-emerald-500/70" />
            <span className="w-1 h-4 rounded-t-sm bg-emerald-500/50" />
            <span className="w-1 h-5 rounded-t-sm bg-emerald-500/60" />
            <span className="w-1 h-3 rounded-t-sm bg-emerald-500/40" />
          </div>
          <div className="mt-1 flex justify-between text-[9px] font-mono text-slate-500">
            <span>HIST</span>
            <span className="text-brand-emerald">LIMIT</span>
          </div>
        </div>
      ),
    },
    {
      title: 'Calmar & Drawdown Governance',
      description:
        'Instead of vanity win-rates, the execution loop optimizes for institutional resilience, evaluating performance through peak-to-trough drawdown mitigation and risk-adjusted Calmar ratios.',
      badge: 'Risk Ratios',
      icon: (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
        </svg>
      ),
      graphic: (
        <div className="mt-5 rounded-lg border border-slate-800/80 bg-[#04080F]/90 p-2.5">
          <div className="flex justify-between text-[9px] font-mono text-slate-400">
            <span>Performance</span>
            <div className="flex gap-2 text-[8px]">
              <span className="text-brand-emerald">Reward</span>
              <span className="text-slate-500">Risk</span>
            </div>
          </div>
          <svg className="mt-1 h-11 w-full overflow-visible" viewBox="0 0 100 40" fill="none">
            <path
              d="M0 35 Q 25 32, 45 22 T 80 12 L 100 8"
              stroke="#10D692"
              strokeWidth="1.8"
              fill="none"
            />
            <path
              d="M0 35 Q 25 32, 45 22 T 80 12 L 100 8 L 100 40 L 0 40 Z"
              fill="rgba(16,214,146,0.12)"
            />
          </svg>
        </div>
      ),
    },
    {
      title: 'Dynamic Gatekeeping',
      description:
        'Trades are not executed merely because a signal forms. Our system evaluates executions against current market regimes, vetoing high risk signals.',
      badge: 'Veto Architecture',
      icon: (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
      ),
      graphic: (
        <div className="mt-5 flex h-14 items-center justify-center rounded-lg border border-slate-800/80 bg-[#04080F]/90 p-2 text-brand-emerald/70">
          <svg className="h-9 w-full" viewBox="0 0 120 50" fill="currentColor">
            <circle cx="25" cy="20" r="7" opacity="0.35" />
            <circle cx="28" cy="22" r="3" opacity="0.9" />
            <circle cx="65" cy="18" r="8" opacity="0.35" />
            <circle cx="67" cy="19" r="4" opacity="0.9" />
            <circle cx="95" cy="25" r="6" opacity="0.35" />
            <circle cx="96" cy="24" r="3" opacity="0.8" />
          </svg>
        </div>
      ),
    },
  ];

  return (
    <section id="risk" className="relative overflow-hidden border-b border-brand-border bg-[#060B13] py-14 sm:py-18">
      {/* Background Matrix/Code Glow Backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div 
          className="absolute right-1/4 top-1/2 h-[450px] w-[550px] -translate-y-1/2 rounded-full opacity-20 blur-[130px]"
          style={{ background: 'radial-gradient(circle, #10D692 0%, #1AD1D7 50%, transparent 75%)' }}
        />
      </div>

      <div className="relative mx-auto max-w-7xl px-6 lg:px-8">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-8">
          
          {/* LEFT: Institutional Section Typography */}
          <div className="lg:col-span-5">
            <span className="text-[11px] font-mono font-bold tracking-widest uppercase text-brand-cyan">
              Risk Architecture
            </span>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-white sm:text-4xl lg:text-5xl">
              Engineered for <br className="hidden sm:inline" />
              Capital Preservation
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-slate-400 sm:text-base">
              Instead of absolute price prediction, our automated system is built to protect your money through strict risk management and loss prevention.
            </p>
          </div>

          {/* RIGHT: 3-Card Deck with Halo Glow Rings */}
          <div className="relative lg:col-span-7">
            {/* Luminous Orbital Halo Behind the First Card */}
            <div className="pointer-events-none absolute -left-8 top-1/2 h-72 w-72 -translate-y-1/2 rounded-full border border-brand-emerald/40 opacity-70 shadow-[0_0_50px_rgba(16,214,146,0.3)]" />
            <div className="pointer-events-none absolute -left-4 top-1/2 h-80 w-80 -translate-y-1/2 rounded-full border border-brand-cyan/20 opacity-50" />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {principles.map((item, index) => {
                const isPrimary = index === 0;
                return (
                  <div
                    key={item.title}
                    className={`relative flex flex-col justify-between rounded-2xl p-5 backdrop-blur-xl transition duration-200 ${
                      isPrimary
                        ? 'border-2 border-brand-emerald/80 bg-gradient-to-b from-[#0B1724]/95 to-[#060D15]/95 shadow-[0_0_25px_rgba(16,214,146,0.2)]'
                        : 'border border-slate-800/80 bg-gradient-to-b from-[#0B1522]/90 to-[#060D15]/90 shadow-xl hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <div
                          className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
                            isPrimary
                              ? 'border-brand-emerald/30 bg-brand-emerald/10 text-brand-emerald'
                              : 'border-brand-cyan/30 bg-brand-cyan/10 text-brand-cyan'
                          }`}
                        >
                          {item.icon}
                        </div>
                        <span className="font-mono text-[10px] uppercase text-brand-emerald/80 border border-brand-emerald/20 px-1.5 py-0.5 rounded bg-[#060D15]">
                          {item.badge}
                        </span>
                      </div>

                      <h3 className="mt-4 text-sm font-bold text-white">{item.title}</h3>
                      <p className="mt-2 text-xs leading-relaxed text-slate-400">{item.description}</p>
                    </div>

                    <div>{item.graphic}</div>
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      </div>
    </section>
  );
}