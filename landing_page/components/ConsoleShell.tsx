'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabaseClient';

export interface SidebarItem {
  id: string;
  label: string;
  href?: string;
  onClick?: () => void;
  active?: boolean;
  icon: React.ReactNode;
}

interface ConsoleShellProps {
  children: React.ReactNode;
  navItems: SidebarItem[];
  bottomItems?: SidebarItem[];
  brandTitle: string;
  brandAccent?: string;
  brandSubtitle: string;
  brandBadgeText?: string;
  brandLogoSrc?: string;
  userEmail?: string;
  headerBgClass?: string;
  accentBorderClass?: string;
  roleBadge?: string;
  roleBadgeTone?: 'emerald' | 'cyan';
  viewSwitchHref?: string;
  viewSwitchLabel?: string;
  onSignOut?: () => void;
}

export default function ConsoleShell({
  children,
  navItems,
  bottomItems = [],
  brandTitle,
  brandAccent = '',
  brandSubtitle,
  brandLogoSrc = '/ql-logo.png',
  userEmail,
  headerBgClass = 'bg-[#080E1A]',
  accentBorderClass = 'border-[#10D692]',
  roleBadge,
  roleBadgeTone = 'emerald',
  viewSwitchHref,
  viewSwitchLabel,
  onSignOut,
}: ConsoleShellProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createClient();

  const handleSignOut = async () => {
    if (onSignOut) {
      onSignOut();
      return;
    }
    await supabase.auth.signOut();
    router.push('/login');
  };

  const badgeClasses =
    roleBadgeTone === 'cyan'
      ? 'border-cyan-400/35 bg-cyan-500/15 text-cyan-300'
      : 'border-[#10D692]/35 bg-[#10D692]/15 text-[#10D692]';

  const renderItem = (item: SidebarItem) => {
    const isActive =
      item.active !== undefined
        ? item.active
        : item.href
        ? pathname === item.href
        : false;

    const baseClasses = `w-full flex items-center gap-3.5 px-5 py-3 text-sm transition-all text-left ${
      isActive
        ? `bg-gradient-to-r from-white/15 to-transparent text-white font-semibold border-r-[3px] ${accentBorderClass}`
        : 'text-slate-300/80 font-medium hover:bg-white/8 hover:text-white'
    }`;

    const content = (
      <>
        <span className={`shrink-0 ${isActive ? 'text-[#10D692]' : 'text-slate-400'}`}>
          {item.icon}
        </span>
        {!isCollapsed && <span className="truncate">{item.label}</span>}
      </>
    );

    if (item.href) {
      return (
        <Link
          key={item.id}
          href={item.href}
          title={isCollapsed ? item.label : undefined}
          onClick={() => setIsMobileOpen(false)}
          className={baseClasses}
        >
          {content}
        </Link>
      );
    }

    return (
      <button
        key={item.id}
        type="button"
        title={isCollapsed ? item.label : undefined}
        onClick={() => {
          item.onClick?.();
          setIsMobileOpen(false);
        }}
        className={baseClasses}
      >
        {content}
      </button>
    );
  };

  return (
    <div className="min-h-screen flex bg-[#F3F6FA] text-slate-800 font-sans">
      {/* Mobile Backdrop */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs lg:hidden"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      {/* ========================================= */}
      {/* LEFT SIDEBAR (Obsidian Navy Institutional) */}
      {/* ========================================= */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col ${headerBgClass} text-white border-r border-[#1E3A4C]/70 transition-all duration-200 lg:sticky lg:top-0 lg:h-screen shrink-0 ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } ${isCollapsed ? 'lg:w-16' : 'w-64'}`}
      >
        {/* Top Sidebar Header */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-[#1E3A4C]/70 shrink-0">
          {!isCollapsed && (
            <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400 truncate">
              {brandSubtitle}
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="hidden lg:flex ml-auto p-1.5 rounded-md hover:bg-white/10 text-slate-400 hover:text-white transition"
            title={isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
          >
            <svg
              className={`w-4 h-4 transition-transform duration-200 ${isCollapsed ? 'rotate-180' : ''}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setIsMobileOpen(false)}
            className="lg:hidden ml-auto p-1.5 rounded-md hover:bg-white/10 text-slate-400 hover:text-white"
          >
            ✕
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 py-3 space-y-1 overflow-y-auto">
          {navItems.map(renderItem)}

          {(bottomItems.length > 0 || (viewSwitchHref && viewSwitchLabel)) && (
            <>
              <div className="my-3 mx-4 border-t border-[#1E3A4C]/70" />
              {viewSwitchHref && viewSwitchLabel && (
                <Link
                  href={viewSwitchHref}
                  title={isCollapsed ? viewSwitchLabel : undefined}
                  onClick={() => setIsMobileOpen(false)}
                  className="mx-3 flex items-center gap-3 rounded-lg border border-[#10D692]/35 bg-[#10D692]/10 px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#10D692] hover:bg-[#10D692]/20 transition"
                >
                  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                  </svg>
                  {!isCollapsed && <span className="truncate">{viewSwitchLabel}</span>}
                </Link>
              )}
              {bottomItems.map(renderItem)}
            </>
          )}
        </nav>
      </aside>

      {/* ========================================= */}
      {/* MAIN WORKSPACE: TOP BAR + PAGE CONTENT    */}
      {/* ========================================= */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header
          className={`sticky top-0 z-30 h-16 ${headerBgClass} text-white flex items-center justify-between px-4 sm:px-6 border-b border-[#1E3A4C]/70 shadow-md shrink-0`}
        >
          <div className="flex items-center gap-3.5">
            {/* Hamburger Button */}
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 1024) {
                  setIsMobileOpen(!isMobileOpen);
                } else {
                  setIsCollapsed(!isCollapsed);
                }
              }}
              className="p-1.5 rounded-md hover:bg-white/10 transition"
              aria-label="Toggle Menu"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>

            {/* Logo Emblem & Brand Title */}
            <div className="flex items-center gap-3">
              <div className="relative h-9 w-9 overflow-hidden rounded-lg border border-[#1E3A4C] bg-[#050B14] shadow-sm shrink-0">
                <Image
                  src={brandLogoSrc}
                  alt={`${brandTitle} Logo`}
                  fill
                  sizes="200px"
                  unoptimized
                  className="object-cover scale-[1.65]"
                  priority
                />
              </div>
              <span className="text-lg font-extrabold tracking-tight">
                {brandTitle}
                <span className="text-[#10D692]">{brandAccent}</span>
              </span>
              {roleBadge && (
                <span
                  className={`hidden md:inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest ${badgeClasses}`}
                >
                  {roleBadge}
                </span>
              )}
            </div>
          </div>

          {/* Right Controls: View Switcher + User Email + Sign Out */}
          <div className="flex items-center gap-3 text-xs font-semibold">
            {viewSwitchHref && viewSwitchLabel && (
              <Link
                href={viewSwitchHref}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#10D692]/45 bg-[#10D692]/15 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#10D692] hover:bg-[#10D692] hover:text-[#060B13] transition shadow-xs"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                </svg>
                <span>{viewSwitchLabel}</span>
              </Link>
            )}

            {userEmail && (
              <span className="hidden lg:inline-block rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300 font-mono text-[11px]">
                {userEmail}
              </span>
            )}

            <button
              type="button"
              onClick={handleSignOut}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] uppercase tracking-wider text-slate-200 hover:bg-rose-500/20 hover:border-rose-400/40 hover:text-rose-200 transition"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-5 sm:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}