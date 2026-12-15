import Link from 'next/link';
import Image from 'next/image';

export default function Footer() {
  return (
    <footer className="border-t border-brand-border bg-brand-background text-brand-textSecondary">
      <div className="mx-auto max-w-7xl px-6 py-16 lg:px-8">
        {/* Changed to md:grid-cols-3 since we removed the 4th column */}
        <div className="grid grid-cols-1 gap-10 md:grid-cols-3">
          
          {/* Left Column: Brand & Description */}
          <div className="md:col-span-2">
            <div className="flex items-center gap-3">
              <div className="relative h-10 w-10 overflow-hidden rounded-md">
                <Image
                  src="/ql-logo.jpeg"
                  alt="QuantLensAI Logo"
                  fill
                  className="object-cover scale-[1.15]"
                />
              </div>
              <div>
                <span className="text-xl font-bold tracking-tight text-brand-textPrimary">
                  QuantLens<span className="text-brand-emerald">AI</span>
                </span>
              </div>
            </div>
            
            <p className="mt-5 max-w-sm text-sm leading-relaxed text-brand-textSecondary">
              QuantLensAI is an Adaptive Framework that constantly evaluates market risk, giving you complete clarity behind every decision.
            </p>
          </div>

          {/* Right Column: Navigation */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-brand-cyan">Navigation</h4>
            <ul className="mt-4 space-y-3 text-sm">
              <li><a href="#risk" className="transition hover:text-brand-emerald">Risk Framework</a></li>
              <li><a href="#scope" className="transition hover:text-brand-emerald">Operational Universe</a></li>
              <li><Link href="/login" className="transition hover:text-brand-emerald">Client Portal</Link></li>
            </ul>
          </div>
        </div>

        {/* Bottom Section: Disclaimer & Copyright */}
        <div className="mt-16 border-t border-brand-border/60 pt-8 text-xs leading-relaxed text-brand-textSecondary/80">
          <p>
            <strong className="text-brand-textSecondary">Disclaimer:</strong> Trading and investing in foreign 
            exchange, digital assets, and commodities involves substantial risk of loss and is not 
            suitable for every investor. The automated models, meta-labeling filters, and risk 
            thresholds discussed herein are engineered for risk-managed execution and do not guarantee 
            against capital loss. Past backtested or live performance is not indicative of future 
            results. Content on this portal is strictly for institutional operational access and informational 
            evaluation; it does not constitute financial, investment, or tax advice.
          </p>
          
          <div className="mt-8 flex flex-col justify-between gap-4 border-t border-brand-border/60 pt-6 text-brand-textSecondary/80 sm:flex-row sm:items-center">
            <span>© 2026 QuantLensAI. All rights reserved.</span>
            <span className="font-mono text-[10px] uppercase tracking-wider">Strict UTC Execution Standards Enforced</span>
          </div>
        </div>
      </div>
    </footer>
  );
}