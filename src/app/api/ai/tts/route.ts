import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

const MIMO_BASE_URL = process.env.MIMO_BASE_URL ?? 'https://token-plan-ams.xiaomimimo.com/v1';

export async function POST(req: NextRequest): Promise<NextResponse> {
  const apiKey = process.env.MIMO_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: 'Clé API MiMo non configurée' }, { status: 500 });
  }

  let body: { text: string; voice?: string; model?: string; speed?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Body JSON invalide' }, { status: 400 });
  }

  if (!body.text?.trim()) {
    return NextResponse.json({ error: 'Champ "text" manquant' }, { status: 400 });
  }

  try {
    const res = await fetch(`${MIMO_BASE_URL}/audio/speech`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: body.model ?? 'mimo-v2.5-tts',
        input: body.text,
        voice: body.voice ?? 'alloy',
        speed: body.speed ?? 1.0,
      }),
      signal: AbortSignal.timeout(60000),
    });

    if (!res.ok) {
      const err = await res.text();
      return NextResponse.json({ error: `Erreur TTS (${res.status}): ${err}` }, { status: res.status });
    }

    const audioBuffer = await res.arrayBuffer();
    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        'Content-Type': res.headers.get('content-type') ?? 'audio/mpeg',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `Erreur TTS: ${msg}` }, { status: 502 });
  }
}
