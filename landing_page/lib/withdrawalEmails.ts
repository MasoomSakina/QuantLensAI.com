// Withdrawal-accepted email, sent via Resend (same pattern as reportEmails.ts).
// Server-only: uses RESEND_API_KEY from the environment, never hardcoded.

export interface SendWithdrawalAcceptedEmailParams {
  to: string;
  clientName: string;
  amountUsd: number;
  requestType: 'withdraw_20' | 'withdraw_all';
  idempotencyKey?: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatFromHeader(rawFrom: string): string {
  const trimmed = rawFrom.trim();
  if (!trimmed) return 'QuantLensAI <support@quantlensai.com>';
  return trimmed.includes('<') ? trimmed : `QuantLensAI <${trimmed}>`;
}

function fmtUsd(val: number): string {
  return `$${Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export async function sendWithdrawalAcceptedEmail(
  params: SendWithdrawalAcceptedEmailParams
): Promise<{ sent: boolean; error?: string }> {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey || apiKey === 'your_resend_api_key') {
    return { sent: false, error: 'RESEND_API_KEY missing or placeholder' };
  }

  const from = formatFromHeader(process.env.RESEND_FROM_EMAIL || 'support@quantlensai.com');
  const replyTo = (process.env.ADMIN_EMAIL || 'masoomsakina88@gmail.com').trim();
  const safeName = escapeHtml(params.clientName || 'Investor');
  const amount = fmtUsd(params.amountUsd);
  const kindLabel = params.requestType === 'withdraw_20' ? '20% withdrawal' : 'full capital withdrawal';

  const html = `
    <div style="font-family: Arial, sans-serif; background-color: #060B13; color: #FFFFFF; padding: 28px; border-radius: 12px; max-width: 580px; margin: 0 auto;">
      <p style="color: #10D692; font-size: 11px; font-weight: bold; letter-spacing: 1px; margin: 0 0 8px 0;">
        QUANTLENSAI | WITHDRAWAL ACCEPTED
      </p>
      <h2 style="margin: 0 0 14px 0; font-size: 20px; color: #FFFFFF;">
        Your withdrawal is accepted
      </h2>
      <p style="color: #CBD5E1; font-size: 14px; line-height: 1.6;">
        Dear ${safeName},
      </p>
      <p style="color: #CBD5E1; font-size: 14px; line-height: 1.6;">
        Your ${kindLabel} request of <strong style="color: #FFFFFF;">${amount}</strong> is accepted.
        The withdrawal amount has been cut from your portfolio.
      </p>
      <p style="color: #CBD5E1; font-size: 14px; line-height: 1.6;">
        Within <strong style="color: #FFFFFF;">2 to 5 working business days</strong>, you will
        receive your withdrawal amount.
      </p>
      <p style="color: #CBD5E1; font-size: 14px; line-height: 1.6;">
        If you do not receive your withdrawal amount after 2 to 5 working days, please contact us.
      </p>
      <div style="margin: 22px 0;">
        <a href="https://quantlensai.com/dashboard" style="display: inline-block; background-color: #10D692; color: #060B13; font-weight: bold; font-size: 13px; text-decoration: none; padding: 11px 22px; border-radius: 8px;">
          Open Client Portal
        </a>
      </div>
    </div>
  `;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
  if (params.idempotencyKey) {
    headers['Idempotency-Key'] = params.idempotencyKey.slice(0, 256);
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        from,
        to: [params.to],
        reply_to: replyTo,
        subject: 'Your withdrawal is accepted — QuantLensAI',
        html,
        text: `Dear ${params.clientName || 'Investor'},\n\nYour ${kindLabel} request of ${amount} is accepted. The withdrawal amount has been cut from your portfolio. Within 2 to 5 working business days, you will receive your withdrawal amount. If you do not receive your withdrawal amount after 2 to 5 working days, please contact us.\n\nQuantLensAI`,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { sent: false, error: `Resend HTTP ${res.status}: ${errText.slice(0, 240)}` };
    }
    return { sent: true };
  } catch (err: unknown) {
    return { sent: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}
