'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { createClient } from '@/lib/supabaseClient';

export default function Navbar() {
  const [hasSession, setHasSession] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    const isTabActive = sessionStorage.getItem('ql_tab_active') === '1';

    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session && isTabActive) {
        setHasSession(true);
      } else if (data.session && !isTabActive) {
        await supabase.auth.signOut();
        setHasSession(false);
      } else {
        setHasSession(false);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const tabStillActive = sessionStorage.getItem('ql_tab_active') === '1';
      setHasSession(Boolean(session && tabStillActive));
    });

    return () => subscription.unsubscribe();
  }, []);

  return (
    <header className="sticky top-0 z-50 w-full border-b border-brand-border bg-brand-background/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
        {/* Brand Logo & Title */}
        <Link href="/" className="flex items-center gap-3 group">
          <div className="relative h-10 w-10 overflow-hidden rounded-full bg-transparent shadow-sm transition-transform group-hover:scale-105">
            <Image
              src="/ql-circle-logo.png"
              alt="QuantLensAI Logo"
              fill
              className="object-cover"
              priority
            />
          </div>
          <div className="flex flex-col">
            <span className="text-xl font-bold leading-none tracking-tight text-brand-textPrimary transition-colors group-hover:text-brand-emerald">
              QuantLens<span className="text-brand-emerald">AI</span>
            </span>
            <span className="mt-1 text-[8.5px] font-medium uppercase tracking-[0.065em] text-brand-textSecondary">
              Systematic Risk Premia
            </span>
          </div>
        </Link>

        {/* Section Links */}
        <nav className="hidden items-center gap-8 text-sm font-medium text-brand-textSecondary md:flex">
          <a href="#risk" className="transition-colors hover:text-brand-emerald">Risk Philosophy</a>
          <a href="#scope" className="transition-colors hover:text-brand-emerald">Scope &amp; Boundaries</a>
          <a href="#approach" className="transition-colors hover:text-brand-emerald">Our Approach</a>
        </nav>

        {/* Client Portal Button */}
        <div className="flex items-center gap-4">
          <Link
            href={hasSession ? '/dashboard' : '/login'}
            className="rounded-lg bg-brand-emerald px-5 py-2 text-sm font-bold tracking-wide text-[#060B13] shadow-[0_0_10px_rgba(16,214,146,0.2)] transition hover:bg-brand-cyan hover:shadow-[0_0_15px_rgba(26,209,215,0.4)]"
          >
            Client Portal
          </Link>
        </div>
      </div>
    </header>
  );
}