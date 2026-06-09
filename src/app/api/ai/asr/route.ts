import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
const MIMO_BASE_URL = process.env.MIMO_BASE_URL ?? 'https://token-plan-ams.xiaomimimo.com/v1';

function audioFormat(mimeType: string): string {
  if (mimeType.includes('webm')) return 'webm';
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('mp4') || mimeType.includes('m4a') || mimeType.includes('aac')) return 'mp4';
  if (mimeType.includes('wav')) return 'wav';
  if (mimeType.includes('mpeg') || mimeType.includes('mp3')) return 'mp3';
  return 'webm';
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const groqKey = process.env.GROQ_API_KEY;
  const mimoKey = process.env.MIMO_API_KEY;

  if (!groqKey && !mimoKey) {
    return NextResponse.json({ error: 'Aucune clé API ASR configurée' }, { status: 500 });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: 'FormData invalide' }, { status: 400 });
  }

  const audio = formData.get('file') as File | null;
  if (!audio) {
    return NextResponse.json({ error: 'Champ "file" manquant' }, { status: 400 });
  }

  const language = (formData.get('language') as string | null) ?? '';
  const prompt = (formData.get('prompt') as string | null) ?? '';

  // ── Groq Whisper large-v3-turbo (principal) ──────────────────────────────
  if (groqKey) {
    try {
      const ext = audioFormat(audio.type);
      const groqForm = new FormData();
      groqForm.set('file', audio, audio.name || `audio.${ext}`);
      groqForm.set('model', 'whisper-large-v3-turbo');
      if (language) groqForm.set('language', language);
      if (prompt) groqForm.set('prompt', prompt);
      groqForm.set('response_format', 'json');

      const res = await fetch(`${GROQ_BASE_URL}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${groqKey}` },
        body: groqForm,
        signal: AbortSignal.timeout(60000),
      });

      if (res.ok) {
        const data = await res.json() as { text?: string };
        return NextResponse.json({ text: data.text ?? '' });
      }
      const errText = await res.text().catch(() => '');
      console.warn(`[ASR] Groq échoué (${res.status}): ${errText.slice(0, 120)} — bascule sur Mimo`);
    } catch (err) {
      console.warn('[ASR] Groq erreur, bascule sur Mimo:', err);
    }
  }

  // ── Mimo ASR (fallback) ───────────────────────────────────────────────────
  if (!mimoKey) {
    return NextResponse.json({ error: 'Groq ASR indisponible et Mimo non configuré' }, { status: 502 });
  }

  try {
    const arrayBuffer = await audio.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString('base64');
    const format = audioFormat(audio.type);

    const langHint = language ? `Language: ${language}.` : 'Detect the language automatically.';
    const promptText = [
      'Transcribe this audio accurately.',
      langHint,
      prompt ? `Context: ${prompt}` : '',
    ].filter(Boolean).join(' ');

    const body = {
      model: 'mimo-v2.5-asr',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: promptText },
            { type: 'input_audio', input_audio: { data: base64, format } },
          ],
        },
      ],
    };

    const res = await fetch(`${MIMO_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${mimoKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return NextResponse.json({ error: `Erreur ASR (${res.status}): ${errText.slice(0, 200)}` }, { status: res.status });
    }

    const data = await res.json() as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content ?? '';
    return NextResponse.json({ text });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `Erreur ASR: ${msg}` }, { status: 502 });
  }
}
