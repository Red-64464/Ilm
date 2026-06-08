/**
 * Server-side translation functions — call AI providers directly (no client proxy).
 * Two backends:
 *   - MiMo v2.5-pro  (Xiaomi, already in plan)
 *   - Groq LLaMA 3.3 70B  (same GROQ_API_KEY as Whisper, free tier)
 */
import type { TranscriptSegment } from '@/types';

// Glossaire islamique partagé entre les deux traducteurs
const ISLAMIC_GLOSSARY = `GLOSSAIRE ISLAMIQUE — respecte ces traductions exactes :
صبر → "patience" ou "endurance spirituelle"
توكل → "tawakkul" (confiance absolue en Allah)
دعاء → "dou'a" (invocation / supplication)
تقوى → "taqwa" (piété / crainte révérencielle d'Allah)
فتنة → "fitna" (épreuve, tentation ou discorde selon contexte)
آخرة → "akhira" (vie dernière / au-delà)
دنيا → "dunya" (vie d'ici-bas)
حديث → "hadith" (parole prophétique)
سنة → "sunna" (tradition du Prophète ﷺ)
زكاة → "zakat" (aumône légale)
صلاة → "salat" (prière rituelle)
جنة → "janna" (paradis)
نار → "an-nar" (enfer) ou "feu" selon contexte
ذكر → "dhikr" (invocation / rappel d'Allah)
توبة → "tawba" (repentir sincère)
أمة → "oumma" (communauté musulmane)
رحمة → "rahma" (miséricorde divine)
بركة → "baraka" (bénédiction)
حلال → "halal" (licite)
حرام → "haram" (illicite / interdit)
شيخ → "cheikh" (érudit islamique)
عالم → "'alim" (savant islamique)
فقه → "fiqh" (jurisprudence islamique)
عقيدة → "'aqida" (dogme / croyance)`;

const TRANSLATION_SYSTEM = `Tu es un traducteur expert en contenu islamique arabe → français.

${ISLAMIC_GLOSSARY}

RÈGLES STRICTES :
- Traduis fidèlement sans résumer, inventer ou ajouter
- Préserve le ton : formel si formel, familier si familier
- Pour l'arabe dialectal (darija, égyptien, khaliji) : traduis selon le sens réel
- Si un terme islamique est intraduisible, garde la translittération entre parenthèses
- Réponds UNIQUEMENT avec du JSON valide, aucun texte autour`;

function buildTranslationPrompt(
  segments: TranscriptSegment[],
  targetLang: string,
  sourceLang?: string,
): string {
  const payload = segments.map((s, i) => ({ i, text: s.text }));
  return `Traduis en ${targetLang} chaque segment ci-dessous.
${sourceLang ? `Langue source : ${sourceLang}.` : ''}

Réponds UNIQUEMENT avec ce JSON :
{ "items": [ { "i": 0, "text": "traduction..." }, ... ] }

Segments :
${JSON.stringify(payload)}`;
}

function applyTranslations(
  original: TranscriptSegment[],
  items: Array<{ i: number; text: string }>,
): TranscriptSegment[] {
  const map = new Map(items.map((x) => [x.i, x.text]));
  return original.map((s, i) => ({ ...s, text: map.get(i) ?? s.text }));
}

function extractJson(s: string): string {
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  return start !== -1 && end > start ? s.slice(start, end + 1) : s;
}

// ─────────────────────────────────────────────────────────────────────────────
// MiMo — appel direct serveur (OpenAI-compatible)
// ─────────────────────────────────────────────────────────────────────────────
async function callMiMoDirect(
  messages: Array<{ role: string; content: string }>,
  json = true,
  maxTokens = 4096,
): Promise<string> {
  const base = process.env.MIMO_BASE_URL ?? 'https://token-plan-ams.xiaomimimo.com/v1';
  const key = process.env.MIMO_API_KEY;
  if (!key) throw new Error('MIMO_API_KEY non configurée');

  const body: Record<string, unknown> = {
    model: 'mimo-v2.5-pro',
    messages,
    temperature: 0.3,
    max_tokens: maxTokens,
  };
  if (json) body.response_format = { type: 'json_object' };

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`MiMo ${res.status}: ${t.slice(0, 200)}`);
  }
  const data = await res.json() as { choices: Array<{ message: { content: string } }> };
  return data.choices[0].message.content;
}

// ─────────────────────────────────────────────────────────────────────────────
// Groq LLaMA 3.3 70B — même clé que Whisper, free tier 100k tokens/jour
// ─────────────────────────────────────────────────────────────────────────────
async function callGroqLlm(
  messages: Array<{ role: string; content: string }>,
  maxTokens = 4096,
): Promise<string> {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY non configurée');

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      messages,
      temperature: 0.3,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Groq LLM ${res.status}: ${t.slice(0, 200)}`);
  }
  const data = await res.json() as { choices: Array<{ message: { content: string } }> };
  return data.choices[0].message.content;
}

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

const BATCH = 20; // segments par batch

function batchSegments(segments: TranscriptSegment[]): TranscriptSegment[][] {
  const out: TranscriptSegment[][] = [];
  for (let i = 0; i < segments.length; i += BATCH) out.push(segments.slice(i, i + BATCH));
  return out;
}

export async function translateWithMiMo(
  segments: TranscriptSegment[],
  targetLang = 'français',
  sourceLang?: string,
): Promise<TranscriptSegment[]> {
  if (segments.length === 0) return [];
  const msgs = [
    { role: 'system', content: TRANSLATION_SYSTEM },
    { role: 'user', content: buildTranslationPrompt(segments, targetLang, sourceLang) },
  ];
  const result: TranscriptSegment[] = [];
  for (const batch of batchSegments(segments)) {
    const msgs2 = [
      { role: 'system', content: TRANSLATION_SYSTEM },
      { role: 'user', content: buildTranslationPrompt(batch, targetLang, sourceLang) },
    ];
    void msgs;
    try {
      const raw = await callMiMoDirect(msgs2);
      const parsed = JSON.parse(extractJson(raw)) as { items?: Array<{ i: number; text: string }> };
      result.push(...applyTranslations(batch, parsed.items ?? []));
    } catch {
      result.push(...batch);
    }
  }
  return result;
}

export async function translateWithGroqLlm(
  segments: TranscriptSegment[],
  targetLang = 'français',
  sourceLang?: string,
): Promise<TranscriptSegment[]> {
  if (segments.length === 0) return [];
  const result: TranscriptSegment[] = [];
  for (const batch of batchSegments(segments)) {
    try {
      const raw = await callGroqLlm([
        { role: 'system', content: TRANSLATION_SYSTEM },
        { role: 'user', content: buildTranslationPrompt(batch, targetLang, sourceLang) },
      ]);
      const parsed = JSON.parse(extractJson(raw)) as { items?: Array<{ i: number; text: string }> };
      result.push(...applyTranslations(batch, parsed.items ?? []));
    } catch {
      result.push(...batch);
    }
  }
  return result;
}

/** Tester les deux traducteurs en parallèle — retourne les deux résultats + timing */
export async function compareTranslations(
  segments: TranscriptSegment[],
  sourceLang?: string,
): Promise<{
  mimo: { segments: TranscriptSegment[]; ms: number; error?: string };
  groq: { segments: TranscriptSegment[]; ms: number; error?: string };
}> {
  const [mimoResult, groqResult] = await Promise.allSettled([
    (async () => {
      const t0 = Date.now();
      const segs = await translateWithMiMo(segments, 'français', sourceLang);
      return { segments: segs, ms: Date.now() - t0 };
    })(),
    (async () => {
      const t0 = Date.now();
      const segs = await translateWithGroqLlm(segments, 'français', sourceLang);
      return { segments: segs, ms: Date.now() - t0 };
    })(),
  ]);

  return {
    mimo: mimoResult.status === 'fulfilled'
      ? mimoResult.value
      : { segments, ms: 0, error: (mimoResult.reason as Error).message },
    groq: groqResult.status === 'fulfilled'
      ? groqResult.value
      : { segments, ms: 0, error: (groqResult.reason as Error).message },
  };
}
