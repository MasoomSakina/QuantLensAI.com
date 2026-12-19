'use client';

import { useState, useEffect } from 'react';

interface EngineState {
  is_playing: boolean;
  current_index: number;
  total_days: number;
  speed_seconds: number;
  display_date: string;
  current_balance: string;
  total_trades: number;
  total_trades_available?: number;
  start_date?: string | null;
  end_date?: string | null;
  years?: string[];
  symbols?: string[];
}

export default function AdminEnginePage() {
  const [engineState, setEngineState] = useState<EngineState>({
    is_playing: false,
    current_index: 0,
    total_days: 3249,
    speed_seconds: 1.0,
    display_date: 'N/A',
    current_balance: '$100,000',
    total_trades: 0,
    total_trades_available: 0,
    start_date: null,
    end_date: null,
    years: [],
    symbols: [],
  });

  const [isDragging, setIsDragging] = useState(false);
  const [dragValue, setDragValue] = useState(0);

  // Editable Baseline Balance States
  const [isEditingBalance, setIsEditingBalance] = useState(false);
  const [customStartingBalance, setCustomStartingBalance] = useState(100000);
  const [tempBalanceInput, setTempBalanceInput] = useState('100000');

  const backendUrl =
    typeof window !== 'undefined' &&
    !['localhost', '127.0.0.1'].includes(window.location.hostname)
      ? 'https://api.quantlensai.com'
      : process.env.NEXT_PUBLIC_BACKEND_API_URL || 'http://localhost:8000';

  // 1. Polling the FastAPI Backend State
  const fetchState = async () => {
    if (typeof window !== 'undefined' && window.location.protocol === 'https:' && backendUrl.startsWith('http://')) return;
    try {
      const res = await fetch(`${backendUrl}/api/admin/state`);
      if (res.ok) {
        const data = await res.json();
        setEngineState(data);
      }
    } catch (err) {
      console.error('Backend offline', err);
    }
  };

  useEffect(() => {
    fetchState();
    const interval = setInterval(fetchState, 1500);
    return () => clearInterval(interval);
  }, [backendUrl]);

  // 2. Action Handlers
  const toggleEngine = async () => {
    await fetch(`${backendUrl}/api/admin/toggle`, { method: 'POST' });
    fetchState();
  };

  const resetEngine = async () => {
    await fetch(`${backendUrl}/api/admin/reset`, { method: 'POST' });
    fetchState();
  };

  const setSpeed = async (sec: number) => {
    await fetch(`${backendUrl}/api/admin/speed?seconds=${sec}`, { method: 'POST' });
    fetchState();
  };

  const seekTo = async (idx: number) => {
    await fetch(`${backendUrl}/api/admin/seek?day_index=${idx}`, { method: 'POST' });
    fetchState();
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    setIsDragging(true);
    setDragValue(val);
    seekTo(val);
  };

  const handleSaveBalance = () => {
    const parsed = parseFloat(tempBalanceInput);
    if (!isNaN(parsed) && parsed > 0) {
      setCustomStartingBalance(parsed);
    }
    setIsEditingBalance(false);
  };

  // Compute day_index dynamically in UTC for any year present in the active dataset
  const getDayIndexForYear = (yr: string): number => {
    if (!engineState.start_date) return 0;
    const startMs = Date.parse(`${engineState.start_date}T00:00:00Z`);
    const targetMs = Date.parse(`${yr}-01-01T00:00:00Z`);
    if (Number.isNaN(startMs) || Number.isNaN(targetMs) || targetMs <= startMs) return 0;
    const diffDays = Math.round((targetMs - startMs) / 86400000);
    return Math.min(Math.max(0, diffDays), Math.max(0, engineState.total_days - 1));
  };

  // 3. UI Derived & Scaled Values
  const currentIndex = isDragging ? dragValue : engineState.current_index;
  const maxIndex = Math.max(0, engineState.total_days - 1);
  const progressPercent =
    maxIndex > 0 ? ((currentIndex / maxIndex) * 100).toFixed(1) : '0.0';

  const parseBackendBalance = (val: string) => Number(val.replace(/[^0-9.-]+/g, ''));
  const backendRawNum = parseBackendBalance(engineState.current_balance || '$100,000');
  const scalingMultiplier = customStartingBalance / 100000;
  const displayedScaledBalance = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(backendRawNum * scalingMultiplier);

  const availableYears = engineState.years || [];
  const totalTradesDenominator =
    engineState.total_trades_available && engineState.total_trades_available > 0
      ? engineState.total_trades_available
      : engineState.total_trades;

  return (
    <div className="space-y-6">
      {/* Breadcrumb, Page Header & Live Status Badge */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="text-xs text-slate-500">Admin Console / Engine Controller</div>
          <h1 className="mt-1 text-3xl font-semibold text-[#0F766E] tracking-tight">
            Playback Engine Controller
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage the central QuantLensAI simulation clock. This dictates the state for all active client dashboards.
          </p>
        </div>
        <div
          className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold border self-start sm:self-auto ${
            engineState.is_playing
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-slate-100 text-slate-700 border-slate-300'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              engineState.is_playing ? 'bg-emerald-500 animate-ping' : 'bg-amber-500 animate-pulse'
            }`}
          />
          {engineState.is_playing ? 'ENGINE RUNNING' : 'ENGINE STOPPED'}
        </div>
      </div>

      {/* Console Container */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-8">
        {/* Live Status HUD */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
              Current Date
            </span>
            <div className="flex items-center justify-center gap-2 mt-1.5">
              <button
                type="button"
                onClick={() => seekTo(Math.max(0, currentIndex - 1))}
                className="p-1 rounded bg-white border border-slate-200 text-slate-400 hover:text-blue-600 hover:border-blue-300 transition shadow-sm"
                title="Step Backward 1 Day"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              <span className="text-base font-extrabold text-slate-900 min-w-[110px]">
                {engineState.display_date}
              </span>
              <button
                type="button"
                onClick={() => seekTo(Math.min(maxIndex, currentIndex + 1))}
                className="p-1 rounded bg-white border border-slate-200 text-slate-400 hover:text-blue-600 hover:border-blue-300 transition shadow-sm"
                title="Step Forward 1 Day"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center flex flex-col justify-center">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
              Replay Progress
            </span>
            <span className="text-base font-extrabold text-blue-600 mt-1 block">
              Day {currentIndex + 1} / {engineState.total_days}
            </span>
          </div>

          {/* EDITABLE BASELINE BALANCE */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center flex flex-col justify-center group">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
              Baseline Balance
            </span>

            {isEditingBalance ? (
              <div className="flex items-center justify-center gap-1 mt-1">
                <span className="text-slate-500 text-sm font-mono">$</span>
                <input
                  type="number"
                  value={tempBalanceInput}
                  onChange={(e) => setTempBalanceInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSaveBalance()}
                  className="w-24 rounded border border-blue-300 px-2 py-0.5 text-center text-sm font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={handleSaveBalance}
                  className="text-emerald-600 hover:text-emerald-800 transition p-1"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                  </svg>
                </button>
              </div>
            ) : (
              <div
                className="flex items-center justify-center gap-1.5 mt-1 cursor-pointer"
                onClick={() => {
                  setTempBalanceInput(String(customStartingBalance));
                  setIsEditingBalance(true);
                }}
              >
                <span className="text-base font-extrabold text-emerald-600 block font-mono transition-all duration-300">
                  {displayedScaledBalance}
                </span>
                <button
                  type="button"
                  className="text-slate-300 hover:text-blue-500 opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                  </svg>
                </button>
              </div>
            )}
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center flex flex-col justify-center">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
              Closed Trades
            </span>
            <span className="text-base font-extrabold text-amber-600 mt-1 block font-mono">
              {engineState.total_trades} / {totalTradesDenominator}
            </span>
          </div>
        </div>

        {/* Timeline Scrubber */}
        <div className="space-y-3 bg-slate-50 p-6 rounded-xl border border-slate-100 shadow-inner">
          <div className="flex justify-between text-xs font-bold text-slate-600 uppercase tracking-wider">
            <span>Master Timeline Scrubber</span>
            <span className="text-blue-600 font-mono bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
              {progressPercent}%
            </span>
          </div>
          <input
            type="range"
            min="0"
            max={maxIndex}
            value={currentIndex}
            onChange={handleSliderChange}
            onMouseUp={() => setIsDragging(false)}
            onTouchEnd={() => setIsDragging(false)}
            className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-blue-600"
          />
          <div className="flex justify-between text-[10px] text-slate-400 uppercase font-mono">
            <span>{engineState.start_date || 'Start'}</span>
            <span>Mid-Timeline</span>
            <span>{engineState.end_date || 'End'}</span>
          </div>
        </div>

        {/* Master Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={toggleEngine}
            className={`w-full py-4 px-4 rounded-xl font-bold text-sm transition shadow-sm flex items-center justify-center gap-2 text-white ${
              engineState.is_playing
                ? 'bg-amber-500 hover:bg-amber-600'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {engineState.is_playing ? (
              <>
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zM7 8a1 1 0 012 0v4a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v4a1 1 0 102 0V8a1 1 0 00-1-1z"
                    clipRule="evenodd"
                  />
                </svg>
                PAUSE REPLAY
              </>
            ) : (
              <>
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z"
                    clipRule="evenodd"
                  />
                </svg>
                START REPLAY
              </>
            )}
          </button>

          <button
            type="button"
            onClick={resetEngine}
            className="w-full py-4 px-4 rounded-xl font-bold text-sm bg-slate-100 hover:bg-slate-200 text-slate-700 transition border border-slate-200 flex items-center justify-center gap-2"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
            REWIND TO START
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 border-t border-slate-100 pt-8">
          {/* Speed Multipliers */}
          <div>
            <span className="text-xs font-bold text-slate-700 block mb-3 uppercase tracking-wider">
              Tick Frequency
            </span>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setSpeed(1.0)}
                className={`py-2 rounded-md text-[11px] font-bold border transition ${
                  engineState.speed_seconds === 1.0
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                1.0s (Normal)
              </button>
              <button
                type="button"
                onClick={() => setSpeed(0.2)}
                className={`py-2 rounded-md text-[11px] font-bold border transition ${
                  engineState.speed_seconds === 0.2
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                0.2s (Fast)
              </button>
              <button
                type="button"
                onClick={() => setSpeed(0.05)}
                className={`py-2 rounded-md text-[11px] font-bold border transition ${
                  engineState.speed_seconds === 0.05
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                0.05s (Sprint)
              </button>
            </div>
          </div>

          {/* Dynamic Year Bookmarks */}
          <div>
            <span className="text-xs font-bold text-slate-700 block mb-3 uppercase tracking-wider">
              Timeline Year Bookmarks
            </span>
            <div className="flex flex-wrap gap-2">
              {availableYears.length > 0 ? (
                <>
                  {availableYears.map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => seekTo(getDayIndexForYear(yr))}
                      className="py-1.5 px-3 rounded-md text-[11px] font-bold font-mono border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 text-slate-600 transition"
                    >
                      {yr}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => seekTo(maxIndex)}
                    className="py-1.5 px-3 rounded-md text-[11px] font-bold uppercase tracking-wider border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 transition"
                  >
                    Latest
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => seekTo(0)}
                    className="py-1.5 px-3 rounded-md text-[11px] font-bold uppercase tracking-wider border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition"
                  >
                    Start
                  </button>
                  <button
                    type="button"
                    onClick={() => seekTo(maxIndex)}
                    className="py-1.5 px-3 rounded-md text-[11px] font-bold uppercase tracking-wider border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 transition"
                  >
                    Latest
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}