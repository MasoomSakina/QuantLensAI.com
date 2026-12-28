import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  classifyTearsheetResponse,
  tearsheetCacheKey,
  toClientTearsheetState,
  type TearsheetState,
} from '@/lib/tearsheet';

export const runtime = 'nodejs';

// Server-side proxy for the FYP-Engine quarterly tearsheet
// (GET /tearsheet/quarterly, contract settled with Aman 28 Dec 2026).
// The engine base URL and web token live only in server env:
//   FYP_ENGINE_BASE_URL   e.g. https://engine.example.com (set later)
//   FYP_ENGINE_WEB_TOKEN  web token for the engine (set later)
// Neither is configured yet (no stable VPS endpoint chosen), so until
// Masoom/Aman set them this returns an honest not_configured state and
// the portal shows "first tearsheet after Q1 2027 / not generated yet".
// The token is never sent to the browser or logged.
//
// account_id rules (settled with Aman 28 Dec 2026): pinning to the one
// fund account is entirely server-side from the web token. This proxy
// never forwards a browser-supplied account_id (or any query string)
// to the engine, offers no account selector, and strips account_id
// from the client-facing response (admin/internal only). Cached
// tearsheets are keyed by (account_id, quarter); no env pin is needed
// or enforced here because pinning is token server-side.
const CACHE_TTL_MS = 60 * 60 * 1000;
const tearsheetCache = new Map<
  string,
  { state: TearsheetState; expiresAt: number }
>();
let latestCacheKey: string | null = null;

export async function GET(request: Request) {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json({ kind: 'unavailable' }, { status: 200 });
  }

  // Only signed-in portal users may read the tearsheet.
  const authHeader = (request.headers.get('authorization') || '').trim();
  if (!authHeader.startsWith('Bearer ')) {
    return NextResponse.json({ kind: 'unavailable' }, { status: 401 });
  }
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });
  const { data: userRes, error: authErr } = await supabase.auth.getUser(
    authHeader.slice(7).trim()
  );
  if (authErr || !userRes?.user?.id) {
    return NextResponse.json({ kind: 'unavailable' }, { status: 401 });
  }

  const baseUrl = (process.env.FYP_ENGINE_BASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const webToken = (process.env.FYP_ENGINE_WEB_TOKEN || '').trim();
  if (!baseUrl || !webToken) {
    return NextResponse.json({ kind: 'not_configured' }, { status: 200 });
  }

  // Serve the pinned fund tearsheet from cache when fresh. Entries are
  // keyed by (account_id, quarter); latestCacheKey points at the pinned
  // account's current quarter (the only one the web role can receive).
  if (latestCacheKey) {
    const cached = tearsheetCache.get(latestCacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return NextResponse.json(toClientTearsheetState(cached.state), {
        status: 200,
      });
    }
  }

  try {
    // Fixed engine path with no query string: a browser-supplied
    // account_id is never forwarded. Pinning is server-side by token.
    const res = await fetch(`${baseUrl}/tearsheet/quarterly`, {
      headers: { Authorization: `Bearer ${webToken}` },
      cache: 'no-store',
    });
    const body: unknown = await res.json().catch(() => null);
    // 503 not-generated stays distinct from no-trades; 401 (wrong/absent
    // engine token) and other failures collapse to unavailable so no
    // engine/token detail reaches the browser.
    const state = classifyTearsheetResponse(res.status, body);
    if (state.kind === 'ready' || state.kind === 'no_trades') {
      const key = tearsheetCacheKey(state.payload);
      tearsheetCache.set(key, {
        state,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
      latestCacheKey = key;
    }
    return NextResponse.json(toClientTearsheetState(state), { status: 200 });
  } catch {
    return NextResponse.json({ kind: 'unavailable' }, { status: 200 });
  }
}
