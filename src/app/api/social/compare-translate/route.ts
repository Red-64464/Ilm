// POST /api/social/compare-translate
// Transcrit une vidéo sociale et compare la traduction MiMo vs Groq LLaMA.
// Endpoint de test — pas exposé en prod (pas de données sauvegardées).
import { NextRequest, NextResponse } from 'next/server';
import { parseSocialUrl } from '@/lib/social/platforms';
import { resolveSocialMedia } from '@/lib/social/resolvers';
import { compareTranslations } from '@/lib/ai/translators';
import type { TranscriptSegment } from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 120;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const MAX_AUDIO = 20 * 1024 * 1024;

const ALLOWED_CDN_HOSTS = [
  'tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokcdn-eu.com',
  'muscdn.com', 'byteoversea.com', 'byteimg.com',
  'cdninstagram.com', 'fbcdn.net',
  'twimg.com', 'video.twimg.com',
  'ytimg.com', 'googlevideo.com',
  'tikwm.com',
];

function isAllowedCdnUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    return ALLOWED_CDN_HOSTS.some((h) => host === h || host.endsWith('.' + h));
  } catch {
    return false;
  }
}

// Follows redirects manually so every hop is validated against the CDN allowlist.
async function fetchCdn(
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
  maxHops = 5,
): Promise<Response> {
  let current = url;
  for (let hop = 0; hop < maxHops; hop++) {
    const res = await fetch(current, { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error('Redirection CDN sans Location header');
      const next = new URL(location, current).toString();
      if (!isAllowedCdnUrl(next)) throw new Error(`Redirection CDN non autorisée vers: ${new URL(next).hostname}`);
      current = next;
      continue;
    }
    return res;
  }
  throw new Error('Trop de redirections CDN (max 5)');
}

function referer(platform: string) {
  return platform === 'tiktok' ? 'https://www.tiktok.com/'
    : platform === 'instagram' ? 'https://www.instagram.com/'
    : 'https://www.google.com/';
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const { url } = await req.json() as { url?: string };
  if (!url) return NextResponse.json({ error: 'url manquante' }, { status: 400 });

  const parsed = parseSocialUrl(url.trim());
  if (!parsed) return NextResponse.json({ error: 'URL non reconnue' }, { status: 400 });

  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) return NextResponse.json({ error: 'GROQ_API_KEY manquante' }, { status: 500 });

  // 1. Résoudre l'URL média
  const t0 = Date.now();
  const resolved = await resolveSocialMedia(parsed.platform, parsed.canonicalUrl, parsed.externalId);
  if (!resolved?.mediaUrl) {
    return NextResponse.json({ error: 'Impossible de résoudre le média' }, { status: 502 });
  }
  if (!isAllowedCdnUrl(resolved.mediaUrl)) {
    return NextResponse.json({ error: 'URL média CDN non autorisée' }, { status: 502 });
  }

  // 2. Télécharger l'audio (max 20 MB) — fetchCdn valide chaque hop de redirection
  let audioRes: Response;
  try {
    audioRes = await fetchCdn(resolved.mediaUrl, {
      headers: { 'User-Agent': UA, Range: `bytes=0-${MAX_AUDIO - 1}`, Referer: referer(parsed.platform) },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Redirection CDN non autorisée';
    return NextResponse.json({ error: msg }, { status: 502 });
  }
  if (!audioRes.ok && audioRes.status !== 206) {
    return NextResponse.json({ error: `Téléchargement audio échoué (${audioRes.status})` }, { status: 502 });
  }
  const audioBuffer = await audioRes.arrayBuffer();

  // 3. Transcription Groq Whisper large-v3
  const ext = resolved.mediaUrl.includes('.webm') ? 'webm' : 'mp4';
  const mime = ext === 'webm' ? 'video/webm' : 'video/mp4';
  const form = new FormData();
  form.append('file', new Blob([audioBuffer], { type: mime }), `audio.${ext}`);
  form.append('model', 'whisper-large-v3');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'segment');

  const whisperRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${groqKey}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (!whisperRes.ok) {
    const t = await whisperRes.text();
    return NextResponse.json({ error: `Whisper ${whisperRes.status}: ${t.slice(0, 200)}` }, { status: 502 });
  }
  const whisperData = await whisperRes.json() as {
    text: string;
    language: string;
    segments: Array<{ start: number; end: number; text: string }>;
  };

  const transcriptMs = Date.now() - t0;
  const segments: TranscriptSegment[] = (whisperData.segments ?? []).map((s) => ({
    start: s.start,
    end: s.end,
    text: s.text.trim(),
  }));

  // 4. Traduire en parallèle (MiMo vs Groq LLaMA)
  const comparison = await compareTranslations(segments, whisperData.language);

  return NextResponse.json({
    platform: parsed.platform,
    transcriptLanguage: whisperData.language,
    transcriptMs,
    arabicText: whisperData.text.trim(),
    segments,
    translations: {
      mimo: {
        ms: comparison.mimo.ms,
        error: comparison.mimo.error,
        text: comparison.mimo.segments.map((s) => s.text).join(' '),
        segments: comparison.mimo.segments,
      },
      groq: {
        ms: comparison.groq.ms,
        error: comparison.groq.error,
        text: comparison.groq.segments.map((s) => s.text).join(' '),
        segments: comparison.groq.segments,
      },
    },
  });
}
