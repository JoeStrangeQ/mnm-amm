import { NextRequest, NextResponse } from 'next/server';
import { appendFileSync } from 'fs';
import { join } from 'path';

let requestCount = 0;
let windowStart = 0;

const ERROR_LOG = join(process.cwd(), 'error-report.log');

export async function POST(req: NextRequest) {
  try {
    // Server-side rate limit: 10/min
    const now = Date.now();
    if (now - windowStart > 60_000) {
      requestCount = 0;
      windowStart = now;
    }
    if (++requestCount > 10) {
      return NextResponse.json({ ok: true, throttled: true });
    }

    const { message, stack, url, component, timestamp } = await req.json();

    // 1. Always log to console (visible in `next dev` terminal)
    const logLine = `[${timestamp || new Date().toISOString()}] ${message}${url ? ` | ${url}` : ''}${stack ? `\n${stack}` : ''}`;
    console.error(`🚨 FRONTEND ERROR:\n${logLine}\n`);

    // 2. Always append to local log file (I can read this anytime)
    try {
      appendFileSync(ERROR_LOG, logLine + '\n---\n');
    } catch {
      // log dir may not be writable in prod
    }

    // 3. Telegram (prod only, when token is set)
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (token) {
      const text = [
        '🚨 <b>Frontend Error</b>',
        '',
        `<b>Message:</b> ${escapeHtml(String(message || 'Unknown'))}`,
        url ? `<b>URL:</b> ${escapeHtml(url)}` : '',
        component ? `<b>Component:</b> <pre>${escapeHtml(component)}</pre>` : '',
        stack ? `<b>Stack:</b>\n<pre>${escapeHtml(String(stack).slice(0, 500))}</pre>` : '',
        `<b>Time:</b> ${timestamp || new Date().toISOString()}`,
      ].filter(Boolean).join('\n');

      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: 144336748,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      });
    }
  } catch (e) {
    console.error('Error report failed:', e);
  }

  return NextResponse.json({ ok: true });
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
