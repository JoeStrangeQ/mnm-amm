import { NextRequest, NextResponse } from 'next/server';

// Proxy CoinGecko requests through our API to avoid CORS/geo issues
const BASE_URL = 'https://api.coingecko.com/api/v3';

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const coinId = searchParams.get('coinId') || 'solana';
  const vsCurrency = searchParams.get('vsCurrency') || 'usd';
  const from = searchParams.get('from');
  const to = searchParams.get('to');

  if (!from || !to) {
    return NextResponse.json({ error: 'Missing from/to params' }, { status: 400 });
  }

  const url = `${BASE_URL}/coins/${coinId}/market_chart/range?vs_currency=${vsCurrency}&from=${from}&to=${to}&precision=full`;

  try {
    const res = await fetch(url, {
      headers: { 'Accept': 'application/json' },
      next: { revalidate: 300 }, // cache for 5 min
    });

    if (res.status === 429) {
      return NextResponse.json(
        { error: 'Rate limited — try again in 60s' },
        { status: 429 }
      );
    }

    if (!res.ok) {
      const text = await res.text();
      return NextResponse.json(
        { error: `CoinGecko error (${res.status}): ${text.slice(0, 200)}` },
        { status: res.status }
      );
    }

    const data = await res.json();
    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || 'Failed to fetch from CoinGecko' },
      { status: 500 }
    );
  }
}
