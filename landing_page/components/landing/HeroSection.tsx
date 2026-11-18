import Link from 'next/link';

export default function HeroSection() {
  return (
    <section className="relative overflow-hidden border-b border-brand-border bg-brand-background py-10 sm:py-14">
      {/* --- Ambient Aurora Glow Background --- */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {/* Deep Cyan / Indigo Ambient Glow (Left Side) */}
        <div 
          className="absolute -left-32 top-1/4 h-[550px] w-[550px] rounded-full opacity-35 blur-[130px]"
          style={{
            background: 'radial-gradient(circle, #1AD1D7 0%, #1e40af 60%, transparent 80%)',
          }} 
        />
        
        {/* Electric Emerald Aurora Flare (Right Side) */}
        <div 
          className="absolute -right-28 top-0 h-[650px] w-[650px] rounded-full opacity-45 blur-[140px]"
          style={{
            background: 'radial-gradient(ellipse at center, #10D692 0%, #059669 45%, transparent 75%)',
          }} 
        />

        {/* Subtle Center Depth Lift */}
        <div 
          className="absolute left-1/2 top-1/3 -translate-x-1/2 h-[350px] w-[700px] rounded-full opacity-20 blur-[150px]"
          style={{
            background: 'radial-gradient(circle, #1AD1D7 0%, transparent 70%)',
          }} 
        />
      </div>

      {/* --- Foreground Content --- */}
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Widened container so text and elements fill left and right space */}
        <div className="mx-auto max-w-5xl text-center">
          
          <h1 className="mt-8 text-4xl font-extrabold tracking-tight text-brand-textPrimary sm:text-6xl lg:text-7xl">
            Adaptive Capital Preservation <br className="hidden sm:inline" />
            & <span className="text-brand-emerald">Risk Mitigation</span>
          </h1>

          <p className="mx-auto mt-4 max-w-4xl text-base leading-relaxed text-brand-textSecondary sm:text-lg sm:leading-8">
            At MarketLensAI, our adaptive framework continuously evaluates real-time market risk to protect your capital and ensure complete operational transparency.
          </p>

          {/* Centered Single Button Container */}
          <div className="mt-8 flex items-center justify-center">
            <Link
              href="/login"
              className="rounded-lg bg-brand-emerald px-6 py-3 text-sm font-bold text-[#060B13] shadow-[0_0_20px_rgba(16,214,146,0.35)] transition hover:bg-brand-cyan hover:shadow-[0_0_25px_rgba(26,209,215,0.45)]"
            >
              Access Client Portal
            </Link>
          </div>

          {/* --- Technical Feature Pill Cards --- */}
          <div className="mt-10 flex flex-wrap items-center justify-center gap-4 border-t border-brand-border/60 pt-6">
            
            {/* 1. 15+ Instruments Card */}
            <div className="flex items-center gap-3 rounded-2xl border border-slate-800/90 bg-[#08121d]/90 px-4 py-2.5 shadow-lg shadow-black/50 backdrop-blur-md transition-all duration-200 hover:border-brand-emerald/40">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-brand-emerald/20 bg-brand-emerald/10 text-brand-emerald">
                {/* Globe Icon */}
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <div className="flex flex-col text-left leading-tight">
                <span className="font-mono text-base font-bold tracking-tight text-brand-emerald">15+ Assets</span>
                <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Global Markets</span>
              </div>
              <div className="ml-2 flex flex-col gap-[3px]">
                {/* 3 small overlapping lines indicating multiple instruments */}
                <div className="h-[2px] w-8 rounded-full bg-brand-emerald/80" />
                <div className="h-[2px] w-6 rounded-full bg-brand-emerald/50" />
                <div className="h-[2px] w-7 rounded-full bg-brand-emerald/30" />
              </div>
            </div>

            {/* 2. Multiple Time Frame Card */}
            <div className="flex items-center gap-3 rounded-2xl border border-slate-800/90 bg-[#08121d]/90 px-4 py-2.5 shadow-lg shadow-black/50 backdrop-blur-md transition-all duration-200 hover:border-brand-emerald/40">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-brand-emerald/20 bg-brand-emerald/10 text-brand-emerald">
                {/* Clock Icon */}
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <div className="flex flex-col text-left leading-tight">
                <span className="font-mono text-base font-bold tracking-tight text-brand-emerald">Multi-Timeframe</span>
                <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Adaptive Analysis</span>
              </div>
              <div className="ml-2 flex items-end gap-[2px]">
                {/* Stepped bars representing different timeframes (e.g., 1H, 4H, 1D) */}
                <div className="h-3 w-2 rounded-sm bg-brand-cyan/40" />
                <div className="h-4 w-2 rounded-sm bg-brand-emerald/60" />
                <div className="h-6 w-2 rounded-sm bg-brand-emerald" />
              </div>
            </div>

            {/* 3. Automated Execution Card */}
            <div className="flex items-center gap-3 rounded-2xl border border-slate-800/90 bg-[#08121d]/90 px-4 py-2.5 shadow-lg shadow-black/50 backdrop-blur-md transition-all duration-200 hover:border-brand-emerald/40">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-brand-emerald/20 bg-brand-emerald/10 text-brand-emerald">
                {/* Lightning Bolt Icon */}
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
              </div>
              <div className="flex flex-col text-left leading-tight">
                <span className="font-mono text-base font-bold tracking-tight text-brand-emerald">100% Automated</span>
                <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Execution Engine</span>
              </div>
              <div className="ml-2.5 flex items-center gap-1.5">
                {/* Automated pulse dots */}
                <div className="h-1.5 w-1.5 rounded-full bg-brand-emerald/40 animate-ping" />
                <div className="h-1.5 w-1.5 rounded-full bg-brand-emerald/80" />
                <div className="h-1.5 w-1.5 rounded-full bg-brand-emerald" />
              </div>
            </div>

          </div>

        </div>
      </div>
    </section>
  );
}