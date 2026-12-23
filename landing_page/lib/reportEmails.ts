export interface SendQuarterlyReportEmailParams {
  to: string;
  clientName: string;
  quarterLabel: string;
  periodDisplay: string;
  startingCapitalUsd: number;
  endingCapitalUsd: number;
  periodProfitUsd: number;
  periodRoiPct: number;
  filename: string;
  pdfBytes: Uint8Array;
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

function fmtUsd(val: number, showSign = false): string {
  const body = `$${Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  if (val < 0) return `-${body}`;
  if (showSign && val > 0) return `+${body}`;
  return body;
}

export async function sendQuarterlyReportEmail(
  params: SendQuarterlyReportEmailParams
): Promise<{ sent: boolean; error?: string }> {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey || apiKey === 'your_resend_api_key') {
    return { sent: false, error: 'RESEND_API_KEY missing or placeholder' };
  }

  const from = formatFromHeader(process.env.RESEND_FROM_EMAIL || 'support@quantlensai.com');
  const replyTo = (process.env.ADMIN_EMAIL || 'masoomsakina88@gmail.com').trim();
  const safeName = escapeHtml(params.clientName || 'Investor');
  const safeQuarter = escapeHtml(params.quarterLabel);
  const safePeriod = escapeHtml(params.periodDisplay);
  const profitColor = params.periodProfitUsd >= 0 ? '#10D692' : '#FB7185';
  const sign = params.periodRoiPct > 0 ? '+' : '';

  const html = `
    <div style="font-family: Arial, sans-serif; background-color: #060B13; color: #FFFFFF; padding: 28px; border-radius: 12px; max-width: 580px; margin: 0 auto;">
      <p style="color: #10D692; font-size: 11px; font-weight: bold; letter-spacing: 1px; margin: 0 0 8px 0;">
        QUANTLENSAI | QUARTERLY CLIENT REPORT
      </p>
      <h2 style="margin: 0 0 14px 0; font-size: 20px; color: #FFFFFF;">
        ${safeQuarter} Tier Sheet Ready (${safePeriod})
      </h2>
      <p style="color: #CBD5E1; font-size: 14px; line-height: 1.6;">
        Dear ${safeName},
      </p>
      <p style="color: #CBD5E1; font-size: 14px; line-height: 1.6;">
        Your personalized ${safeQuarter} institutional performance tearsheet is attached to this email as a PDF and archived in your Client Portal.
      </p>
      <div style="background-color: #0F1B29; border: 1px solid #1E3A4C; border-radius: 10px; padding: 16px; margin: 20px 0;">
        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <tr>
            <td style="padding: 6px 0; color: #94A3B8;">Starting Capital</td>
            <td style="padding: 6px 0; text-align: right; color: #FFFFFF; font-family: monospace; font-weight: bold;">${fmtUsd(params.startingCapitalUsd)}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #94A3B8;">Ending Portfolio Value</td>
            <td style="padding: 6px 0; text-align: right; color: #FFFFFF; font-family: monospace; font-weight: bold;">${fmtUsd(params.endingCapitalUsd)}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #94A3B8;">${safeQuarter} Net Profit ($)</td>
            <td style="padding: 6px 0; text-align: right; color: ${profitColor}; font-family: monospace; font-weight: bold;">${fmtUsd(params.periodProfitUsd, true)}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #94A3B8;">Period ROI %</td>
            <td style="padding: 6px 0; text-align: right; color: ${profitColor}; font-family: monospace; font-weight: bold;">${sign}${params.periodRoiPct.toFixed(2)}%</td>
          </tr>
        </table>
      </div>
      <div style="margin: 22px 0;">
        <a href="https://quantlensai.com/dashboard" style="display: inline-block; background-color: #10D692; color: #060B13; font-weight: bold; font-size: 13px; text-decoration: none; padding: 11px 22px; border-radius: 8px;">
          Open Client Portal
        </a>
      </div>
      <p style="color: #64748B; font-size: 11px; margin-top: 20px;">
        Report attached: ${escapeHtml(params.filename)}
      </p>
    </div>
  `;

  const base64Pdf = Buffer.from(params.pdfBytes).toString('base64');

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
        subject: `QuantLensAI ${params.quarterLabel} Client Report - ${params.clientName}`,
        html,
        attachments: [
          {
            filename: params.filename,
            content: base64Pdf,
            contentType: 'application/pdf',
          },
        ],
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