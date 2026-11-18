import { NextResponse } from 'next/server';
import { Resend } from 'resend';

export async function POST(request: Request) {
  try {
    const { email, fullName } = await request.json();

    if (!email) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    }

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey || apiKey === 'your_resend_api_key') {
      console.log('[DEV MODE] Welcome email triggered for: ' + (fullName || 'User') + ' <' + email + '>');
      return NextResponse.json({ success: true, mode: 'mock' });
    }

    const resend = new Resend(apiKey);
    const displayName = fullName || 'Investor';

    await resend.emails.send({
      from: 'MarketLensAI <onboarding@resend.dev>',
      to: email,
      subject: 'Welcome to MarketLensAI | Quantitative Client Portal Access',
      html: `
        <div style="background-color: #060B13; color: #FFFFFF; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 40px; border-radius: 8px; max-width: 600px; margin: auto; border: 1px solid #1E3A4C;">
          <h2 style="color: #10D692; margin-top: 0;">MarketLensAI Access Granted</h2>
          <p style="font-size: 15px; color: #94A3B8;">Hello <strong>${displayName}</strong>,</p>
          <p style="font-size: 14px; line-height: 1.6; color: #E2E8F0;">
            Your institutional portal credentials have been successfully authenticated. You now have real-time visibility into active capital governance, rolling FIFO execution ledgers, and dynamic drawdown stress metrics.
          </p>
          <div style="margin: 30px 0; padding: 20px; background-color: #0F1B29; border-radius: 6px; border: 1px solid #1E3A4C;">
            <p style="margin: 0; font-size: 12px; color: #1AD1D7; font-family: monospace; text-transform: uppercase;">Portal Security Notice</p>
            <p style="margin: 5px 0 0 0; font-size: 13px; color: #94A3B8;">Account authenticated with strict UTC audit logging and isolated session parameters.</p>
          </div>
          <p style="font-size: 12px; color: #64748B; border-top: 1px solid #1E3A4C; padding-top: 20px;">
            &copy; 2026 MarketLensAI Research Team. All rights reserved.
          </p>
        </div>
      `,
    });

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}