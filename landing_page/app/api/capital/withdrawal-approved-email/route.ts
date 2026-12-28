import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendWithdrawalAcceptedEmail } from '@/lib/withdrawalEmails';

export const runtime = 'nodejs';

// Admin-only: after an admin approves a withdrawal in the Approval Queue
// (which cuts the amount from the investor portfolio via the approved
// capital_requests ledger row), the admin page calls this route to email
// the investor. Auth pattern follows app/api/reports/generate-quarter.
export async function POST(request: Request) {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json(
      { error: 'NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required on the server.' },
      { status: 500 }
    );
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  const authHeader = (request.headers.get('authorization') || '').trim();
  if (!authHeader.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }
  const token = authHeader.slice(7).trim();
  const { data: userRes, error: authErr } = await supabase.auth.getUser(token);
  if (authErr || !userRes?.user?.id) {
    return NextResponse.json({ error: 'Invalid authentication token.' }, { status: 401 });
  }
  const { data: adminProf } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', userRes.user.id)
    .single();
  if (adminProf?.role !== 'admin') {
    return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const requestId = String(body.requestId || '').trim();
  if (!requestId) {
    return NextResponse.json({ error: 'requestId is required.' }, { status: 400 });
  }

  // Only email for a withdrawal that is actually approved in the database,
  // and take the recipient/amount from the row, not from the request body.
  const { data: req, error: reqErr } = await supabase
    .from('capital_requests')
    .select('id, user_id, user_email, request_type, amount, settled_amount, status')
    .eq('id', requestId)
    .single();

  if (reqErr || !req) {
    return NextResponse.json({ error: 'Capital request not found.' }, { status: 404 });
  }
  if (req.request_type !== 'withdraw_20' && req.request_type !== 'withdraw_all') {
    return NextResponse.json({ error: 'Request is not a withdrawal.' }, { status: 400 });
  }
  if (req.status !== 'approved') {
    return NextResponse.json(
      { error: 'Withdrawal is not approved yet, so no email was sent.' },
      { status: 400 }
    );
  }

  const { data: investorProf } = await supabase
    .from('profiles')
    .select('name, email')
    .eq('id', req.user_id)
    .single();

  const to = (investorProf?.email || req.user_email || '').trim();
  if (!to) {
    return NextResponse.json({ error: 'Investor email not found.' }, { status: 400 });
  }

  const result = await sendWithdrawalAcceptedEmail({
    to,
    clientName: investorProf?.name || to.split('@')[0],
    amountUsd: Number(req.settled_amount ?? req.amount) || 0,
    requestType: req.request_type,
    idempotencyKey: `withdrawal-approved-${req.id}`,
  });

  if (!result.sent) {
    return NextResponse.json(
      { sent: false, error: result.error || 'Email could not be sent.' },
      { status: 502 }
    );
  }
  return NextResponse.json({ sent: true });
}
