// MiMo (Xiaomi) — seul modèle IA. mimo-v2.5 (rapide) pour les tâches simples,
// mimo-v2.5-pro (puissant) pour la génération et l'analyse complexe.
import type { QuranSearchResult, QuranSourceBundle } from '@/lib/api/quranApi';

const MIMO_FAST = 'mimo-v2.5';
const MIMO_PRO = 'mimo-v2.5-pro';

const SYSTEM_PROMPT = `Tu es un assistant pédagogique pour une application d'apprentissage islamique appelée Ilmify.

RÈGLES STRICTES :
- Tu travailles UNIQUEMENT à partir du texte fourni par l'utilisateur.
- Tu ne dois JAMAIS inventer ou ajouter des informations islamiques (hadiths, versets, avis juridiques) de ta propre connaissance.
- Si le texte fourni est insuffisant pour répondre, dis-le clairement.
- Réponds toujours en français avec des emojy.
- Quand on te demande du JSON, réponds UNIQUEMENT avec du JSON valide, sans texte autour, sans markdown.`;

interface AIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface AIChoice {
  message: { content: string };
}

const MAX_CONTENT_LENGTH = 12000;

/** Tronque intelligemment un texte long en gardant début + fin */
export function truncateContent(text: string, maxLen = MAX_CONTENT_LENGTH): string {
  if (text.length <= maxLen) return text;
  const half = Math.floor(maxLen / 2) - 30;
  return text.slice(0, half) + '\n\n[... contenu tronqué pour l\'IA ...]\n\n' + text.slice(-half);
}

/** Échantillonne un texte long en 3 sections : début, milieu, fin */
function sampleTranscript(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const third = Math.floor(maxLen / 3) - 30;
  const midPos = Math.floor(text.length / 2);
  const start = text.slice(0, third);
  const mid = text.slice(midPos - Math.floor(third / 2), midPos + Math.ceil(third / 2));
  const end = text.slice(text.length - third);
  return `${start}\n\n[... milieu de la vidéo ...]\n\n${mid}\n\n[... fin de la vidéo ...]\n\n${end}`;
}

/**
 * Extrait le premier objet/tableau JSON complet d'un texte brut.
 * Compte les brackets pour trouver la fermeture exacte,
 * ce qui évite les faux `}` / `]` dans le texte qui suit le JSON.
 */
function extractJsonBlock(text: string, open: '{' | '['): string {
  const close = open === '{' ? '}' : ']';
  const start = text.indexOf(open);
  if (start === -1) return text;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (escaped) { escaped = false; continue; }
    if (ch === '\\' && inString) { escaped = true; continue; }
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (ch === open) depth++;
    else if (ch === close) { depth--; if (depth === 0) return text.slice(start, i + 1); }
  }
  return text.slice(start);
}

function extractJsonFromText(text: string): string {
  return extractJsonBlock(text, '{');
}

function extractJsonArrayFromText(text: string): string {
  return extractJsonBlock(text, '[');
}

/** Retire un éventuel wrapper markdown ```json ... ``` autour d'une réponse. */
function stripCodeFences(text: string): string {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fence ? fence[1].trim() : text.trim();
}

/**
 * Choisit le modèle MiMo selon l'intention de l'ancien nom de modèle.
 * - Tâches simples/rapides (ranking, catégorisation) → mimo-v2.5
 * - Génération & analyse complexe (ou non précisé) → mimo-v2.5-pro
 */
function resolveMiMoModel(model?: string): string {
  if (!model) return MIMO_PRO;
  const m = model.toLowerCase();
  if (m.includes('8b') || m.includes('instant') || m.includes('flash') || m === MIMO_FAST) {
    return MIMO_FAST;
  }
  return MIMO_PRO;
}

/**
 * Appel unique vers MiMo (Xiaomi) via le proxy /api/ai/chat.
 * Seul point d'entrée IA : le 3e argument (modèle) choisit mimo-v2.5 (rapide)
 * ou mimo-v2.5-pro (puissant) via resolveMiMoModel.
 */
async function callMiMo(
  messages: AIMessage[],
  json = false,
  model?: string,
  retries = 3,
  maxTokens = 2048,
): Promise<string> {
  const mimoModel = resolveMiMoModel(model);
  let lastError: Error | null = null;
  let useJsonMode = json;

  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const body: Record<string, unknown> = {
        model: mimoModel,
        messages,
        temperature: 0.7,
        max_tokens: maxTokens,
      };
      if (useJsonMode) body.response_format = { type: 'json_object' };

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const errText = await res.text();

        if (res.status === 401 || res.status === 403) {
          throw new Error(`Erreur MiMo (${res.status}): ${errText.slice(0, 200)}`);
        }
        // Le format JSON natif a échoué → réessaie sans, on extraira nous-mêmes.
        if (res.status === 400 && useJsonMode) {
          useJsonMode = false;
          continue;
        }
        // 429 = rate limited → courte attente puis retry
        if (res.status === 429) {
          if (attempt < retries - 1) {
            await new Promise(r => setTimeout(r, 5000));
            continue;
          }
        }
        throw new Error(`Erreur MiMo (${res.status}): ${errText.slice(0, 200)}`);
      }

      const data = await res.json();
      const content = (data.choices as AIChoice[])[0].message.content;
      // En mode JSON, on nettoie un éventuel wrapper markdown ; les fonctions
      // appelantes parsent ensuite (objet via JSON.parse, tableau via extract).
      return json ? stripCodeFences(content) : content;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (lastError.message.includes('(401)') || lastError.message.includes('(403)')) {
        throw lastError;
      }
      if (attempt < retries - 1) {
        await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
  }

  throw lastError || new Error('Erreur MiMo inconnue après plusieurs tentatives');
}

// ─── 1. Auto-generate flashcards from a passage ───

export interface GeneratedFlashcard {
  front: string;
  back: string;
}

export async function generateFlashcardsFromPassage(
  title: string,
  content: string,
  bookTitle?: string,
): Promise<GeneratedFlashcard[]> {
  const prompt = `À partir du passage suivant, génère entre 3 et 5 flashcards (question/réponse) pour aider à mémoriser les points clés.

Titre du passage : ${title}
${bookTitle ? `Livre : ${bookTitle}` : ''}

Texte :
${truncateContent(content)}

Réponds en JSON avec ce format exact :
{
  "flashcards": [
    { "front": "question claire et précise", "back": "réponse concise basée uniquement sur le texte" }
  ]
}`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true,
  );
  const parsed = JSON.parse(raw);
  return (parsed.flashcards || []) as GeneratedFlashcard[];
}

// ─── 2. Generate quiz from course ───

export interface GeneratedQuizQuestion {
  type: 'mcq' | 'true-false' | 'short-answer';
  question: string;
  options?: string[];
  correctAnswer: string | number;
  explanation: string;
  optionExplanations?: string[];
}

export async function generateQuizFromCourse(
  courseTitle: string,
  blocks: { type: string; content: string }[],
): Promise<GeneratedQuizQuestion[]> {
  const textContent = blocks
    .filter((b) => b.content.trim().length > 10)
    .map((b) => `[${b.type}] ${b.content}`)
    .join('\n\n');

  if (textContent.length < 50) throw new Error('Pas assez de contenu pour générer un quiz.');

  const prompt = `À partir du contenu du cours "${courseTitle}", génère entre 5 et 8 questions de quiz variées.

Contenu du cours :
${textContent.slice(0, 4000)}

RÈGLES :
- Les questions doivent tester la compréhension du contenu fourni UNIQUEMENT.
- Varie les types : QCM, vrai/faux, réponse courte.
- Pour les QCM : 4 options, correctAnswer = index (0-3) de la bonne réponse.
- Pour les vrai/faux : correctAnswer = "true" ou "false".
- Pour les réponses courtes : correctAnswer = la réponse attendue.
- Chaque question DOIT avoir une explication basée sur le texte du cours.
- Pour les QCM, ajoute un champ "optionExplanations" : un tableau de 4 phrases courtes expliquant pourquoi chaque option est correcte ou incorrecte.

Réponds en JSON :
{
  "questions": [
    {
      "type": "mcq",
      "question": "...",
      "options": ["A", "B", "C", "D"],
      "correctAnswer": 0,
      "explanation": "...",
      "optionExplanations": ["Correct car ...", "Incorrect car ...", "Incorrect car ...", "Incorrect car ..."]
    }
  ]
}`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true,
    MIMO_FAST,
  );
  const parsed = JSON.parse(raw);
  return (parsed.questions || []) as GeneratedQuizQuestion[];
}

// ─── 3. Summarize a passage ───

export async function summarizePassage(title: string, content: string): Promise<string> {
  const prompt = `Résume ce passage en 2-3 phrases claires et concises. Ne rajoute AUCUNE information qui n'est pas dans le texte.

Titre : ${title}

Texte :
${truncateContent(content)}`;

  return callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    false,
    MIMO_FAST,
  );
}

// ─── 4. Improve a personal reflection ───

export async function improveReflection(
  passageTitle: string,
  passageContent: string,
  reflection: string,
): Promise<string> {
  const prompt = `L'utilisateur a écrit une réflexion personnelle sur un passage qu'il a lu. Améliore sa réflexion en la rendant plus claire, mieux structurée et plus approfondie, tout en restant fidèle à ses idées originales. Ne rajoute AUCUNE information religieuse qui n'est pas dans le texte ou dans sa réflexion.

Passage : ${passageTitle}
Contenu du passage : ${truncateContent(passageContent)}

Réflexion de l'utilisateur :
${reflection}

Réponds UNIQUEMENT avec la réflexion améliorée, sans introduction ni commentaire.`;

  return callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    false,
    MIMO_FAST,
  );
}

// ─── 5. Intelligent hadith search (uses HadeethEnc data) ───

export async function findBestHadithCategories(
  query: string,
  categories: { id: string; title: string }[],
): Promise<string[]> {
  const catList = categories.map((c) => `${c.id}: ${c.title}`).join('\n');
  const prompt = `L'utilisateur cherche un hadith sur le sujet suivant : "${query}"

Voici la liste des catégories disponibles (id: titre) :
${catList}

Choisis les 3 catégories les plus pertinentes pour cette recherche.
Réponds en JSON :
{ "categoryIds": ["id1", "id2", "id3"] }`;

  const raw = await callMiMo(
    [{ role: 'system', content: 'Tu es un assistant qui aide à trouver des catégories de hadiths. Réponds uniquement en JSON.' }, { role: 'user', content: prompt }],
    true,
  );
  const parsed = JSON.parse(raw);
  return (parsed.categoryIds || []) as string[];
}

export async function rankHadithResults(
  query: string,
  hadiths: { id: string; title: string; text: string }[],
): Promise<string[]> {
  if (hadiths.length === 0) return [];
  const list = hadiths.slice(0, 15).map((h) => `ID:${h.id} — ${h.title}: ${h.text.slice(0, 150)}`).join('\n');
  const prompt = `L'utilisateur cherche : "${query}"

Voici des hadiths candidats :
${list}

Classe les 5 hadiths les plus pertinents par rapport à la recherche. Réponds en JSON :
{ "rankedIds": ["id1", "id2", "id3", "id4", "id5"] }`;

  const raw = await callMiMo(
    [{ role: 'system', content: 'Tu es un assistant qui classe des hadiths par pertinence. Réponds uniquement en JSON.' }, { role: 'user', content: prompt }],
    true,
    MIMO_FAST,
  );
  const parsed = JSON.parse(raw);
  return (parsed.rankedIds || []) as string[];
}

// ─── 6. Intelligent Quran search ───

export async function findRelevantVerses(
  query: string,
): Promise<{ surah: number; ayah: number; reason: string }[]> {
  const prompt = `L'utilisateur cherche des versets du Coran sur le sujet : "${query}"

Donne les 3 à 5 versets les plus pertinents. Tu DOIS donner des références réelles et précises du Coran.
Réponds en JSON :
{
  "verses": [
    { "surah": 2, "ayah": 183, "reason": "Ce verset parle du jeûne prescrit aux croyants" }
  ]
}`;

  const raw = await callMiMo(
    [
      { role: 'system', content: 'Tu es un assistant spécialisé dans les références coraniques. Donne UNIQUEMENT des références de versets qui existent réellement dans le Coran. Réponds en JSON.' },
      { role: 'user', content: prompt },
    ],
    true,
  );
  const parsed = JSON.parse(raw);
  return (parsed.verses || []) as { surah: number; ayah: number; reason: string }[];
}

// ─── 7. Enrich passage with sources ───

export async function suggestSourcesForPassage(
  title: string,
  content: string,
): Promise<{
  hadithKeywords: string[];
  quranVerses: { surah: number; ayah: number; reason: string }[];
}> {
  const prompt = `Analyse ce passage et suggère des sources islamiques vérifiables pour l'enrichir.

Titre : ${title}
Contenu : ${content}

Réponds en JSON :
{
  "hadithKeywords": ["mot-clé 1 pour rechercher des hadiths liés", "mot-clé 2"],
  "quranVerses": [
    { "surah": 2, "ayah": 183, "reason": "Ce verset est lié au sujet car..." }
  ]
}

IMPORTANT : Pour les versets, donne UNIQUEMENT des références réelles du Coran. Pour les hadiths, donne des mots-clés de recherche, pas des hadiths inventés.`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true,
  );
  return JSON.parse(raw);
}

// ─── 8. Verify hadith ───

export async function verifyHadithText(
  hadithText: string,
  hadeethEncResults: { id: string; title: string; text: string; grade: string; attribution: string }[],
): Promise<string> {
  if (hadeethEncResults.length === 0) {
    return 'Aucune correspondance trouvée dans la base HadeethEnc. Ce hadith n\'a pas pu être vérifié. Veuillez vérifier auprès d\'un savant.';
  }

  const matches = hadeethEncResults.slice(0, 5).map(
    (h) => `- "${h.text.slice(0, 200)}" (Grade: ${h.grade}, Source: ${h.attribution})`
  ).join('\n');

  const prompt = `L'utilisateur veut vérifier ce hadith :
"${hadithText}"

Voici les hadiths les plus proches trouvés dans la base HadeethEnc (source vérifiée) :
${matches}

Compare le hadith de l'utilisateur avec les résultats. Réponds de manière concise :
1. Y a-t-il une correspondance ? (oui/non/partielle)
2. Si oui, quel est le grade officiel ?
3. Quelle est la source/attribution ?

IMPORTANT : Base-toi UNIQUEMENT sur les données HadeethEnc fournies ci-dessus. N'invente aucune information.`;

  return callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    false,
    MIMO_FAST,
  );
}
// ─── 9. Analyze YouTube video transcript ───

export interface VideoChapter {
  title: string;
  percentStart: number;
}

export interface VideoQuizQuestion {
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
}

export interface VideoAnalysis {
  summary: string;
  synthesis: string;
  keyPoints: string[];
  blocks: { type: string; content: string; metadata?: Record<string, string> }[];
  chapters: VideoChapter[];
  quizQuestions: VideoQuizQuestion[];
}

export async function generateVideoAnalysis(
  transcript: string,
  videoTitle: string,
  channelName?: string,
  onProgress?: (step: string, partial?: Partial<VideoAnalysis>) => void,
): Promise<VideoAnalysis> {
  const report = (step: string, partial?: Partial<VideoAnalysis>) => { if (onProgress) onProgress(step, partial); };

  const isLong = transcript.length > 15000;

  // MiMo gère un large contexte — on envoie beaucoup plus pour les longues vidéos
  const maxInputChars = isLong ? 40000 : 15000;
  const sampled = sampleTranscript(transcript, maxInputChars);
  const context = `Titre : ${videoTitle}${channelName ? `\nChaîne : ${channelName}` : ''}\n\nTranscription :\n${sampled}`;

  const synthTarget = isLong ? '3000-5000 mots' : '1200-1800 mots';
  const keyPointsTarget = isLong ? '15 et 25 points' : '10 et 15 points';

  // Stage 1 prompt: résumé + synthèse + points clés
  const textPrompt = `Analyse en profondeur cette vidéo et génère :
${context}

Réponds en JSON avec exactement ces 3 champs :
{
  "summary": "Résumé court de 3-5 phrases qui capture l'essentiel de la vidéo.",
  "synthesis": "Synthèse structurée (${synthTarget}) couvrant les principaux thèmes et arguments. Structure en paragraphes séparés par \\n\\n.",
  "keyPoints": ["Point essentiel 1", "Point essentiel 2", "... entre ${keyPointsTarget}"]
}`;

  // Stage 2 prompt builder — different input sizes for OpenRouter vs Groq
  const buildBlocksPrompt = (inputChars: number) => `Génère pour cette vidéo islamique une note de cours TRÈS DÉTAILLÉE et COMPLÈTE, une table des matières et un quiz.

Titre : ${videoTitle}
Transcription (extrait) :
${sampleTranscript(transcript, inputChars)}

Réponds en JSON avec exactement ces 3 champs :
{
  "blocks": [...],
  "chapters": [...],
  "quizQuestions": [...]
}

RÈGLES pour les blocs (20-35 blocs MINIMUM, sois EXHAUSTIF) :
- Types : heading1, heading2, heading3, paragraph, bullet-list, callout, reminder, source, definition, divider, verse, hadith
- Commence par heading1 avec titre principal
- Organise en PLUSIEURS sections heading2 avec des sous-sections heading3
- Chaque section doit avoir AU MINIMUM 2-3 paragraphes détaillés développant les idées
- Utilise bullet-list pour lister les points importants dans chaque section
- Utilise definition pour définir les termes islamiques clés mentionnés
- Cite les versets coraniques (verse) et hadiths mentionnés avec leurs sources complètes
- Points importants en callout (au moins 3-4 callouts)
- Ajoute des rappels (reminder) entre les sections pour les messages essentiels
- La note doit être une SYNTHÈSE COMPLÈTE : quelqu'un qui la lit doit comprendre TOUT le contenu de la vidéo sans l'avoir vue
- Développe chaque argument, chaque exemple, chaque preuve mentionnée
- Termine par un reminder récapitulatif
- Pour verse/hadith : metadata { "source": "...", "reference": "..." }

RÈGLES pour les chapitres (4-6 chapitres) :
- Identifie les grandes sections thématiques de la vidéo
- percentStart = position approximative 0-100 (0=début, 100=fin)
- Format : { "title": "Nom du chapitre", "percentStart": 0 }

RÈGLES pour le quiz (8-10 questions QCM) :
- 4 options par question, correctAnswer = index 0-3
- Basé UNIQUEMENT sur le contenu de la vidéo
- Couvre différents aspects de la vidéo (début, milieu, fin)
- Mélange de questions faciles, moyennes et difficiles
- Format : { "question": "...", "options": ["A","B","C","D"], "correctAnswer": 0, "explanation": "..." }`;

  const blocksPrompt = buildBlocksPrompt(16000);

  report('Analyse en cours...');

  // Les deux étapes en PARALLÈLE sur MiMo : résumé/synthèse + note de cours/quiz
  const stage1Messages = [{ role: 'system' as const, content: SYSTEM_PROMPT }, { role: 'user' as const, content: textPrompt }];
  const stage2Messages = [{ role: 'system' as const, content: SYSTEM_PROMPT }, { role: 'user' as const, content: blocksPrompt }];

  const results = await Promise.allSettled([
    callMiMo(stage1Messages, true, MIMO_PRO, 3, 12000),
    callMiMo(stage2Messages, true, MIMO_PRO, 3, 16000),
  ]);

  const errors: string[] = [];
  let textParsed: { summary?: string; synthesis?: string; keyPoints?: string[] } = {};
  let blocksParsed: { blocks?: { type: string; content: string; metadata?: Record<string, string> }[]; chapters?: VideoChapter[]; quizQuestions?: VideoQuizQuestion[] } = {};

  if (results[0].status === 'fulfilled') {
    try { textParsed = JSON.parse(extractJsonFromText(results[0].value)); } catch (e) { errors.push(`Étape 1 JSON: ${e}`); }
  } else {
    errors.push(`Étape 1 MiMo: ${results[0].reason}`);
  }

  if (results[1].status === 'fulfilled') {
    try { blocksParsed = JSON.parse(extractJsonFromText(results[1].value)); } catch (e) { errors.push(`Étape 2 JSON: ${e}`); }
  } else {
    errors.push(`Étape 2 MiMo: ${results[1].reason}`);
  }

  // Nouvel essai de l'étape 2 si elle est revenue vide (transcript réduit pour fiabilité)
  const hasBlocks = !!((blocksParsed.blocks && blocksParsed.blocks.length > 0) || (blocksParsed.quizQuestions && blocksParsed.quizQuestions.length > 0));
  if (!hasBlocks) {
    report('Génération des blocs (nouvel essai)...');
    const retryMessages = [{ role: 'system' as const, content: SYSTEM_PROMPT }, { role: 'user' as const, content: buildBlocksPrompt(8000) }];
    try {
      const retryRaw = await callMiMo(retryMessages, true, MIMO_PRO, 3, 12000);
      blocksParsed = JSON.parse(extractJsonFromText(retryRaw));
    } catch (e) { errors.push(`Étape 2 nouvel essai: ${e}`); }
  }

  if (errors.length > 0) {
    console.warn('[Analyse IA] Erreurs:', errors);
  }

  // Si les deux étapes échouent totalement, on lève une erreur plutôt que renvoyer du vide
  const hasText = !!(textParsed.summary || textParsed.synthesis || (textParsed.keyPoints && textParsed.keyPoints.length > 0));
  const hasBlocksFinal = !!((blocksParsed.blocks && blocksParsed.blocks.length > 0) || (blocksParsed.quizQuestions && blocksParsed.quizQuestions.length > 0));
  if (!hasText && !hasBlocksFinal) {
    throw new Error(`L'analyse IA a échoué : ${errors.join(' | ') || 'Aucune donnée retournée par MiMo'}`);
  }

  return {
    summary: textParsed.summary ?? '',
    synthesis: textParsed.synthesis ?? '',
    keyPoints: textParsed.keyPoints ?? [],
    blocks: blocksParsed.blocks ?? [],
    chapters: blocksParsed.chapters ?? [],
    quizQuestions: blocksParsed.quizQuestions ?? [],
  };
}

// ─── 10. Answer a question about a video transcript ───

export async function answerVideoQuestion(
  transcript: string,
  videoTitle: string,
  question: string,
): Promise<{ answer: string; citation: string }> {
  const isLong = transcript.length > 15000;
  const truncated = isLong ? sampleTranscript(transcript, 20000) : truncateContent(transcript, 8000);
  const prompt = `Tu analyses la transcription d'une vidéo intitulée "${videoTitle}".

Transcription :
${truncated}

Question de l'utilisateur : "${question}"

Réponds en JSON :
{
  "answer": "Réponse claire et complète basée UNIQUEMENT sur la transcription (2-5 phrases).",
  "citation": "Citation exacte tirée de la transcription qui justifie ta réponse (1-2 phrases, entre guillemets)."
}

IMPORTANT : Base-toi UNIQUEMENT sur la transcription fournie. Si la réponse n'est pas dans la transcription, indique-le clairement dans "answer" et laisse "citation" vide.`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true,
    isLong ? MIMO_PRO : MIMO_FAST,
    3,
    1200,
  );
  return JSON.parse(raw) as { answer: string; citation: string };
}

// ─── 11. Analyze article / PDF text into topic blocks ───

export async function analyzeTextContent(
  text: string,
  documentTitle: string,
  sourceContext: string,
): Promise<{ title: string; blocks: { type: string; content: string; metadata?: Record<string, string> }[] }> {
  const truncated = truncateContent(text, 8000);
  const prompt = `Transforme ce texte en une note islamique structurée sous forme de blocs.

Titre suggéré : ${documentTitle}
${sourceContext}

Texte :
${truncated}

Génère entre 8 et 15 blocs bien organisés.
Types disponibles : heading1, heading2, heading3, paragraph, bullet-list, callout, reminder, source, definition, divider, verse, hadith, quote

RÈGLES :
- Commence par heading1 (titre adapté au contenu réel)
- Organise par sections avec heading2/heading3
- Points importants en callout
- Termine par reminder avec l'essentiel
- Si le titre réel du texte est plus explicite, utilise-le pour "title"

Réponds en JSON :
{
  "title": "Titre final du topic",
  "blocks": [
    { "type": "heading1", "content": "..." },
    { "type": "paragraph", "content": "..." }
  ]
}`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true,
    MIMO_PRO,
    3,
    4000,
  );
  return JSON.parse(raw) as { title: string; blocks: { type: string; content: string; metadata?: Record<string, string> }[] };
}

export async function analyzeArticle(
  text: string,
  url: string,
  suggestedTitle?: string,
): Promise<{ title: string; blocks: { type: string; content: string; metadata?: Record<string, string> }[] }> {
  return analyzeTextContent(text, suggestedTitle || 'Article web', `URL source : ${url}`);
}

export async function analyzePdf(
  text: string,
  fileName: string,
): Promise<{ title: string; blocks: { type: string; content: string; metadata?: Record<string, string> }[] }> {
  return analyzeTextContent(text, fileName.replace(/\.pdf$/i, ''), 'Source : PDF importé');
}

// ─── 11. French Quran Tafsir (explanation) ───

/**
 * Génère une explication concise en français d'un verset coranique.
 * Utilise uniquement des informations islamiques fiables et reconnues.
 */
export async function generateTafsirFr(
  surah: number,
  ayah: number,
  arabic: string,
  translation: string,
): Promise<string> {
  const prompt = `Verset : Sourate ${surah}, Verset ${ayah}

Texte arabe : ${arabic}
Traduction française : ${translation}

Donne une explication concise et didactique de ce verset en 3 à 6 phrases. 
L'explication doit :
- Présenter le sens général du verset
- Mentionner le contexte ou l'enseignement principal
- Être accessible à un lecteur francophone non spécialiste

Réponds uniquement avec l'explication, sans titre ni introduction.`;

  return callMiMo(
    [
      {
        role: 'system',
        content:
          'Tu es un spécialiste du Coran et de son exégèse. Tu fournis des explications claires, fidèles et basées sur les tafsirs reconnus (Ibn Kathir, Al-Qurtubi, Al-Tabari). Réponds en français, de manière concise et pédagogique.',
      },
      { role: 'user', content: prompt },
    ],
    false,
    MIMO_FAST,
    2,
    600,
  );
}

// ─── Quran AI features (per-verse) ───

export interface HadithSuggestion {
  text: string;
  source: string;
  relevance: string;
}

export interface WordTranslation {
  arabic: string;
  transliteration: string;
  meaning: string;
}

export async function generateHadithSuggestions(
  surah: number,
  ayah: number,
  arabic: string,
  translation: string,
): Promise<HadithSuggestion[]> {
  const prompt = `Verset : Sourate ${surah}, Verset ${ayah}
Texte arabe : ${arabic}
Traduction : ${translation}

Trouve 2 à 4 hadiths authentiques (sahih ou hasan) en lien avec ce verset.
Réponds UNIQUEMENT en JSON valide, un tableau d'objets avec les clés : "text" (texte du hadith en français), "source" (collection et numéro, ex: Sahih Bukhari 1234), "relevance" (une phrase expliquant le lien avec le verset).`;

  const raw = await callMiMo(
    [
      { role: 'system', content: 'Tu es un spécialiste du hadith. Réponds uniquement en JSON valide (un tableau). Ne mets pas de markdown autour.' },
      { role: 'user', content: prompt },
    ],
    false,
    MIMO_FAST,
    2,
    1500,
  );
  try {
    const cleaned = stripCodeFences(raw);
    const parsed = JSON.parse(cleaned.startsWith('[') ? cleaned : extractJsonArrayFromText(cleaned));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function generateVerseConnections(
  surah: number,
  ayah: number,
  arabic: string,
  translation: string,
): Promise<{ surah: number; ayah: number; surahName: string; reason: string }[]> {
  const prompt = `Verset : Sourate ${surah}, Verset ${ayah}
Texte arabe : ${arabic}
Traduction : ${translation}

Trouve 3 à 5 versets du Coran thématiquement liés à celui-ci.
Réponds UNIQUEMENT en JSON valide, un tableau d'objets avec les clés : "surah" (numéro), "ayah" (numéro), "surahName" (nom en français), "reason" (une phrase expliquant le lien).`;

  const raw = await callMiMo(
    [
      { role: 'system', content: 'Tu es un spécialiste du Coran. Réponds uniquement en JSON valide (un tableau). Ne mets pas de markdown autour.' },
      { role: 'user', content: prompt },
    ],
    false,
    MIMO_FAST,
    2,
    1500,
  );
  try {
    const cleaned = stripCodeFences(raw);
    const parsed = JSON.parse(cleaned.startsWith('[') ? cleaned : extractJsonArrayFromText(cleaned));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function generateAsbabNuzul(
  surah: number,
  ayah: number,
  arabic: string,
  translation: string,
): Promise<string> {
  const prompt = `Verset : Sourate ${surah}, Verset ${ayah}
Texte arabe : ${arabic}
Traduction : ${translation}

Explique les circonstances de révélation (Asbab al-Nuzul) de ce verset en 3 à 6 phrases.
Si les circonstances exactes ne sont pas connues, mentionne-le et donne le contexte historique général de la sourate.
Réponds uniquement avec l'explication, sans titre ni introduction.`;

  return callMiMo(
    [
      { role: 'system', content: 'Tu es un spécialiste du Coran et des sciences coraniques. Tu fournis des informations sur les Asbab al-Nuzul basées sur les sources reconnues (Al-Wahidi, Al-Suyuti). Réponds en français.' },
      { role: 'user', content: prompt },
    ],
    false,
    MIMO_FAST,
    2,
    600,
  );
}

export async function generateWordByWord(
  surah: number,
  ayah: number,
  arabic: string,
): Promise<WordTranslation[]> {
  const prompt = `Verset : Sourate ${surah}, Verset ${ayah}
Texte arabe : ${arabic}

Donne la traduction mot à mot de ce verset.
Réponds UNIQUEMENT en JSON valide, un tableau d'objets avec les clés : "arabic" (le mot arabe), "transliteration" (translittération), "meaning" (sens en français).
L'ordre doit suivre l'ordre des mots arabes (de droite à gauche).`;

  const raw = await callMiMo(
    [
      { role: 'system', content: 'Tu es un spécialiste de la langue arabe coranique. Réponds uniquement en JSON valide (un tableau). Ne mets pas de markdown autour.' },
      { role: 'user', content: prompt },
    ],
    false,
    MIMO_FAST,
    2,
    1800,
  );
  try {
    const cleaned = stripCodeFences(raw);
    const parsed = JSON.parse(cleaned.startsWith('[') ? cleaned : extractJsonArrayFromText(cleaned));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ─── 12. Book summary from passages ───

export async function generateBookSummary(
  bookTitle: string,
  author: string,
  passages: { title: string; content: string; pageNumber?: number }[],
): Promise<string> {
  if (passages.length === 0) throw new Error('Aucun passage pour générer un résumé.');
  const passagesText = passages
    .map((p, i) => `[Passage ${i + 1}${p.pageNumber ? ` — p.${p.pageNumber}` : ''}] ${p.title}\n${p.content}`)
    .join('\n\n');

  const prompt = `À partir des passages notés par l'utilisateur pour le livre "${bookTitle}" de ${author}, génère un résumé global structuré du livre.

Passages notés :
${truncateContent(passagesText, 10000)}

Le résumé doit :
- Avoir un paragraphe d'introduction résumant le thème principal du livre
- Couvrir les idées principales de chaque passage
- Faire des liens entre les passages
- Terminer par une conclusion avec les enseignements clés
- Être rédigé en français, de manière fluide et accessible

Réponds UNIQUEMENT avec le résumé, sans titre ni introduction.`;

  const maxTokens = passagesText.length > 8000 ? 4000 : 3000;
  return callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    false, MIMO_PRO, 3, maxTokens,
  );
}

// ─── 13. AI reading plan ───

export async function generateReadingPlan(
  bookTitle: string,
  totalPages: number,
  daysAvailable: number,
  currentPage?: number,
): Promise<{ days: { day: number; fromPage: number; toPage: number; theme: string }[]; tip: string }> {
  const startPage = currentPage || 1;
  const prompt = `Génère un plan de lecture pour le livre "${bookTitle}".

Informations :
- Pages totales : ${totalPages}
- Page actuelle : ${startPage}
- Jours disponibles : ${daysAvailable}

Crée un plan de lecture jour par jour. Pour chaque jour, indique les pages à lire et un thème/objectif motivant.

Réponds en JSON :
{
  "days": [
    { "day": 1, "fromPage": ${startPage}, "toPage": 30, "theme": "Introduction et contexte" }
  ],
  "tip": "Un conseil de lecture motivant"
}`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true, MIMO_FAST, 2, 4000,
  );
  return JSON.parse(extractJsonFromText(stripCodeFences(raw)));
}

// ─── 14. AI book category detection ───

export async function detectBookCategory(
  title: string,
  author: string,
  description?: string,
): Promise<string> {
  const prompt = `Détermine la catégorie la plus appropriée pour ce livre islamique.

Titre : ${title}
Auteur : ${author}
${description ? `Description : ${description}` : ''}

Catégories disponibles : Aqida, Hadith, Sira, Fiqh, Tafsir, Adhkar, Éducation, Histoire, Spiritualité, Invocations, Biographie, Autre

Réponds en JSON :
{ "category": "nom de la catégorie" }`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true, MIMO_FAST, 2, 200,
  );
  const parsed = JSON.parse(raw);
  return parsed.category || 'Autre';
}

// ─── 15. AI book recommendations ───

export async function generateBookRecommendations(
  readBooks: { title: string; author: string; category: string; rating?: number }[],
): Promise<{ title: string; author: string; reason: string }[]> {
  if (readBooks.length === 0) throw new Error('Aucun livre lu pour générer des recommandations.');
  const booksList = readBooks
    .map((b) => `- "${b.title}" de ${b.author} (${b.category}${b.rating ? `, note: ${b.rating}/5` : ''})`)
    .join('\n');

  const prompt = `L'utilisateur a lu ces livres islamiques :
${booksList}

Recommande 5 livres islamiques qu'il pourrait aimer, en te basant sur ses goûts. Les recommandations doivent être des livres RÉELS et existants.

Réponds en JSON :
{
  "recommendations": [
    { "title": "Titre du livre", "author": "Auteur", "reason": "Courte raison de la recommandation" }
  ]
}`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true, MIMO_PRO, 2, 2000,
  );
  const parsed = JSON.parse(raw);
  return (parsed.recommendations || []) as { title: string; author: string; reason: string }[];
}

// ─── 16. Islamic verification of passage ───

export async function verifyIslamicClaim(
  passage: string,
): Promise<{ status: 'ok' | 'warning' | 'error'; issues: { text: string; severity: string; explanation: string }[] }> {
  const prompt = `Analyse ce passage et vérifie s'il contient des affirmations islamiques douteuses, incorrectes ou non sourcées.

Passage :
${truncateContent(passage, 6000)}

Vérifie :
1. Les hadiths mentionnés sont-ils authentiques et bien attribués ?
2. Les versets coraniques sont-ils correctement cités ?
3. Y a-t-il des avis juridiques non attribués à une école reconnue ?
4. Y a-t-il des croyances contraires au consensus des savants ?

Réponds en JSON :
{
  "status": "ok" ou "warning" ou "error",
  "issues": [
    { "text": "Citation problématique", "severity": "warning ou error", "explanation": "Explication du problème" }
  ]
}

Si tout est correct, retourne status "ok" avec un tableau vide.`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true, MIMO_PRO, 2, 2000,
  );
  return JSON.parse(raw);
}

// ─── 17. AI Mind Map generation ───

export interface MindMapNode {
  id: string;
  label: string;
  children: MindMapNode[];
}

export async function generateMindMap(
  topicTitle: string,
  blocks: { type: string; content: string }[],
): Promise<MindMapNode> {
  const textContent = blocks
    .filter((b) => b.content.trim().length > 5)
    .map((b) => `[${b.type}] ${b.content}`)
    .join('\n');

  const prompt = `Génère une carte mentale (mind map) structurée à partir de ce contenu.

Titre : ${topicTitle}

Contenu :
${truncateContent(textContent, 6000)}

Crée une carte mentale avec :
- Un nœud central (le sujet principal)
- 3 à 6 branches principales
- 2 à 4 sous-branches par branche

Réponds en JSON :
{
  "id": "root",
  "label": "Sujet principal",
  "children": [
    {
      "id": "1",
      "label": "Branche 1",
      "children": [
        { "id": "1-1", "label": "Sous-point", "children": [] }
      ]
    }
  ]
}`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true, MIMO_PRO, 2, 3000,
  );
  return JSON.parse(raw) as MindMapNode;
}

// ─── 18. AI course plan from transcript ───

export async function generateCoursePlan(
  transcript: string,
  sourceTitle: string,
  sourceType: 'youtube' | 'pdf',
): Promise<{ title: string; sections: { title: string; description: string; blocks: { type: string; content: string; metadata?: Record<string, string> }[] }[] }> {
  const truncated = truncateContent(transcript, 10000);
  const prompt = `À partir de cette transcription ${sourceType === 'youtube' ? 'vidéo YouTube' : 'PDF'}, génère un plan de cours structuré complet.

Source : ${sourceTitle}

Transcription :
${truncated}

Crée un plan de cours avec 4 à 8 sections. Chaque section doit être une leçon complète avec des blocs structurés.

Réponds en JSON :
{
  "title": "Titre du cours",
  "sections": [
    {
      "title": "Leçon 1 : ...",
      "description": "Description de la leçon",
      "blocks": [
        { "type": "heading1", "content": "..." },
        { "type": "paragraph", "content": "..." },
        { "type": "bullet-list", "content": "Point 1\\nPoint 2" },
        { "type": "callout", "content": "Point important" }
      ]
    }
  ]
}

Types de blocs disponibles : heading1, heading2, heading3, paragraph, bullet-list, callout, reminder, source, definition, divider, verse, hadith, quote`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true,
    MIMO_PRO,
    3, 8000,
  );
  return JSON.parse(raw);
}

// ─── 19. Video quote extraction ───

export async function extractVideoQuotes(
  transcript: string,
  videoTitle: string,
): Promise<{ quotes: { text: string; context: string; percentPosition: number }[] }> {
  const sampled = sampleTranscript(transcript, 12000);
  const prompt = `Extrais les meilleures citations de cette vidéo "${videoTitle}".

Transcription :
${sampled}

Trouve les 5 à 10 citations les plus marquantes, inspirantes ou importantes de la vidéo.

Réponds en JSON :
{
  "quotes": [
    {
      "text": "Citation exacte tirée de la transcription",
      "context": "Court contexte de la citation (1 phrase)",
      "percentPosition": 25
    }
  ]
}

percentPosition = position approximative dans la vidéo (0-100).`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true, MIMO_PRO, 2, 3000,
  );
  return JSON.parse(raw);
}

// ─── 20. Hadith explanation (like tafsir) ───

export async function explainHadith(
  hadithText: string,
  source: string,
  grade?: string,
): Promise<string> {
  const prompt = `Hadith : "${hadithText}"
Source : ${source}
${grade ? `Grade : ${grade}` : ''}

Donne une explication complète de ce hadith en français :
1. Contexte du hadith (quand/pourquoi il a été rapporté)
2. Signification détaillée
3. Enseignements pratiques pour le musulman
4. Lien avec d'autres textes islamiques (versets, autres hadiths)

Réponds uniquement avec l'explication, sans titre ni introduction. Structure en paragraphes clairs.`;

  return callMiMo(
    [
      {
        role: 'system',
        content: 'Tu es un spécialiste du hadith et de ses sciences. Tu fournis des explications claires, fidèles et basées sur les commentaires reconnus (Nawawi, Ibn Hajar, etc.). Réponds en français.',
      },
      { role: 'user', content: prompt },
    ],
    false, MIMO_PRO, 2, 2000,
  );
}

// ─── 21. Isnad (chain of transmission) explanation ───

export async function explainIsnad(
  hadithText: string,
  chain: string,
): Promise<string> {
  const prompt = `Hadith : "${hadithText}"
Chaîne de transmission (isnad) : ${chain}

Explique cette chaîne de transmission en français de manière accessible :
1. Qui sont les transmetteurs principaux ?
2. Quelle est la fiabilité de cette chaîne ?
3. Comment les savants classent-ils cette transmission ?

Réponds de manière concise et pédagogique, sans titre.`;

  return callMiMo(
    [
      {
        role: 'system',
        content: 'Tu es un spécialiste des sciences du hadith (mustalah al-hadith). Tu expliques les chaînes de transmission de manière accessible en français.',
      },
      { role: 'user', content: prompt },
    ],
    false, MIMO_FAST, 2, 1500,
  );
}

// ─── 22. Theme-based hadith search ───

export async function searchHadithByTheme(
  theme: string,
): Promise<{ keywords: string[]; suggestedCategories: string[] }> {
  const prompt = `L'utilisateur cherche des hadiths sur le thème : "${theme}"

Génère :
1. 5 mots-clés pertinents pour rechercher dans une base de hadiths
2. 3 catégories thématiques les plus pertinentes

Réponds en JSON :
{
  "keywords": ["mot1", "mot2", "mot3", "mot4", "mot5"],
  "suggestedCategories": ["catégorie1", "catégorie2", "catégorie3"]
}`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true, MIMO_FAST, 2, 2000,
  );
  return JSON.parse(extractJsonFromText(raw));
}

// ─── 23. Similar videos recommendation ───

export async function findSimilarVideos(
  currentVideo: { title: string; tags: string[]; channelName?: string },
  allVideos: { id: string; title: string; tags: string[]; channelName?: string }[],
): Promise<string[]> {
  if (allVideos.length === 0) return [];
  const videosList = allVideos.slice(0, 30).map((v) => `ID:${v.id} — "${v.title}" [${v.tags.join(', ')}]${v.channelName ? ` (${v.channelName})` : ''}`).join('\n');

  const prompt = `Vidéo actuelle : "${currentVideo.title}" [${currentVideo.tags.join(', ')}]${currentVideo.channelName ? ` (${currentVideo.channelName})` : ''}

Voici les autres vidéos de la bibliothèque :
${videosList}

Classe les 5 vidéos les plus similaires/pertinentes à la vidéo actuelle.

Réponds en JSON :
{ "similarIds": ["id1", "id2", "id3", "id4", "id5"] }`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true, MIMO_FAST, 2, 500,
  );
  const parsed = JSON.parse(raw);
  return (parsed.similarIds || []) as string[];
}

// ─── 24. Surah-level AI features ───

export type SurahQuizQuestion = {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  sourceRefs?: string[];
};

export type SurahFlashcard = {
  arabic: string;
  transliteration: string;
  meaning: string;
  context: string;
  sourceRef?: string;
};

export type HifzPlanResult = {
  totalVerses: number;
  versesPerDay: number;
  advice: string;
  weeks: { week: number; verses: string; tip: string }[];
  sources?: SourceReference[];
};

export type SourceReference = {
  label: string;
  source: string;
  detail: string;
  url?: string;
};

export type SurahSummaryResult = {
  overview: string[];
  keyPoints: string[];
  takeaways: string[];
  attention: string;
  sources: SourceReference[];
};

export type ThematicExplanationResult = {
  introduction: string;
  verses: {
    surah: number;
    ayah: number;
    surahName: string;
    arabic: string;
    translation: string;
    explanation: string;
    sourceRef: string;
  }[];
  conclusion: string;
  attention: string;
  sources: SourceReference[];
};

const ISLAMIC_SOURCE_LOCK_PROMPT = `Tu es un assistant de mise en forme pour une application islamique.

REGLES NON NEGOCIABLES :
- Tu dois utiliser UNIQUEMENT les sources fournies dans le message utilisateur.
- Tu n'as pas le droit d'ajouter un hadith, une cause de revelation, un avis juridique, une regle religieuse ou une explication absente des sources.
- Si une information n'est pas confirmee par les sources fournies, ecris exactement : "Je ne peux pas confirmer avec les sources disponibles."
- Ne presente jamais une deduction comme une certitude religieuse.
- Cite toujours les sources fournies dans le champ sources.
- Redige en francais clair, structure, sans emoji dans le contenu religieux.
- Quand un JSON est demande, reponds uniquement en JSON valide, sans markdown.`;

function buildSurahSourceText(source: QuranSourceBundle, maxChars = 10000): string {
  const verses = source.verses
    .map((v) => [
      `Reference : ${v.verseKey}`,
      `Arabe Quran.com : ${v.arabic}`,
      `Traduction ${source.translation.name} : ${v.translation}`,
      v.tafsir ? `Tafsir ${source.tafsir?.name || ''} : ${v.tafsir.slice(0, 1400)}` : 'Tafsir : non disponible pour ce verset.',
    ].join('\n'))
    .join('\n\n');

  return truncateContent(
    [
      `Sourate : ${source.surahNumber} (${source.surahName})`,
      'Source texte arabe : Quran.com Uthmani',
      `Source traduction : ${source.translation.name} (${source.translation.author})`,
      source.tafsir ? `Source tafsir : ${source.tafsir.name} (${source.tafsir.author})` : 'Source tafsir : non disponible',
      '',
      verses,
    ].join('\n'),
    maxChars,
  );
}

function buildSourceReferences(source: QuranSourceBundle): SourceReference[] {
  const refs: SourceReference[] = [
    {
      label: 'Texte arabe',
      source: 'Quran.com API',
      detail: `Sourate ${source.surahNumber}, texte uthmani`,
      url: `https://quran.com/${source.surahNumber}`,
    },
    {
      label: 'Traduction',
      source: source.translation.name,
      detail: `${source.translation.author} - Quran.com resource ${source.translation.resourceId}`,
      url: `https://api.quran.com/api/v4/quran/translations/${source.translation.resourceId}?chapter_number=${source.surahNumber}`,
    },
  ];

  if (source.tafsir) {
    refs.push({
      label: 'Tafsir',
      source: source.tafsir.name,
      detail: `${source.tafsir.author} - Quran.com resource ${source.tafsir.resourceId}`,
      url: `https://api.quran.com/api/v4/tafsirs/${source.tafsir.resourceId}/by_chapter/${source.surahNumber}`,
    });
  }

  return refs;
}

function fallbackSummary(source: QuranSourceBundle): SurahSummaryResult {
  return {
    overview: ['Je ne peux pas confirmer avec les sources disponibles.'],
    keyPoints: source.verses.slice(0, 4).map((v) => `${v.verseKey} : ${v.translation}`),
    takeaways: ['Lis le texte arabe, la traduction et le tafsir affiches dans les sources avant de tirer une conclusion.'],
    attention: 'Ce bloc est une aide de lecture. Pour une question de croyance, de jurisprudence ou de pratique, refere-toi a une personne de science qualifiee.',
    sources: buildSourceReferences(source),
  };
}

function withSourceRefs<T extends { sources?: SourceReference[] }>(result: T, source: QuranSourceBundle): T {
  return { ...result, sources: result.sources?.length ? result.sources : buildSourceReferences(source) };
}

export async function generateSurahSummary(
  source: QuranSourceBundle,
): Promise<SurahSummaryResult> {
  const prompt = `A partir du dossier de sources ci-dessous, redige un resume structure de la sourate.

IMPORTANT :
- Base-toi uniquement sur les sources fournies.
- Si le tafsir ne confirme pas une information, ne l'ajoute pas.
- Ne donne pas de contexte de revelation sauf s'il est explicitement present dans le tafsir fourni.

DOSSIER DE SOURCES :
${buildSurahSourceText(source, 12000)}

Reponds en JSON strict :
{
  "overview": ["2 a 4 paragraphes courts, bases sur les sources"],
  "keyPoints": ["4 a 7 points principaux, bases sur les sources"],
  "takeaways": ["2 a 4 enseignements prudents, bases sur les sources"],
  "attention": "phrase de prudence si necessaire",
  "sources": []
}`;

  try {
    const raw = await callMiMo(
      [{ role: 'system', content: ISLAMIC_SOURCE_LOCK_PROMPT }, { role: 'user', content: prompt }],
      true, MIMO_PRO, 2, 2200,
    );
    return withSourceRefs(JSON.parse(extractJsonFromText(raw)) as SurahSummaryResult, source);
  } catch {
    return fallbackSummary(source);
  }
}

export async function generateSurahQuiz(
  source: QuranSourceBundle,
): Promise<SurahQuizQuestion[]> {
  const prompt = `Genere 5 questions de quiz a choix multiple basees uniquement sur ce dossier de sources.

DOSSIER DE SOURCES :
${buildSurahSourceText(source, 9000)}

Regles :
- Chaque question doit etre verifiable dans les versets, la traduction ou le tafsir fournis.
- L'explication doit citer au moins une reference de verset dans sourceRefs.
- N'ajoute aucune information religieuse absente des sources.

Reponds en JSON strict :
[
  { "question": "...", "options": ["A", "B", "C", "D"], "correctIndex": 0, "explanation": "...", "sourceRefs": ["1:1"] }
]`;

  const raw = await callMiMo(
    [{ role: 'system', content: ISLAMIC_SOURCE_LOCK_PROMPT }, { role: 'user', content: prompt }],
    false, MIMO_PRO, 2, 2048,
  );
  return JSON.parse(extractJsonArrayFromText(stripCodeFences(raw)));
}

export async function generateSurahFlashcards(
  source: QuranSourceBundle,
): Promise<SurahFlashcard[]> {
  const prompt = `Genere 8 flashcards basees uniquement sur ce dossier de sources.

DOSSIER DE SOURCES :
${buildSurahSourceText(source, 9000)}

Regles :
- arabic doit venir du texte arabe fourni.
- meaning et context doivent etre verifiables dans la traduction ou le tafsir fournis.
- Si tu n'es pas certain d'une translitteration, mets une chaine vide.
- N'invente aucune signification.

Reponds en JSON strict :
[
  { "arabic": "mot arabe exact", "transliteration": "", "meaning": "sens base sur les sources", "context": "contexte base sur les sources", "sourceRef": "1:1" }
]`;

  const raw = await callMiMo(
    [{ role: 'system', content: ISLAMIC_SOURCE_LOCK_PROMPT }, { role: 'user', content: prompt }],
    false, MIMO_PRO, 2, 2048,
  );
  return JSON.parse(extractJsonArrayFromText(stripCodeFences(raw)));
}

export async function generateHifzPlan(
  surahNumber: number,
  surahName: string,
  totalVerses: number,
  weeks: number,
): Promise<HifzPlanResult> {
  const versesPerDay = Math.ceil(totalVerses / (weeks * 7));
  const prompt = `Plan hifz purement organisationnel.

Sources disponibles :
- Quran.com metadata : Sourate ${surahNumber} (${surahName}), ${totalVerses} versets.

Contraintes :
- Ne donne aucune affirmation religieuse.
- Fais seulement un planning de memorisation.
- Conseils pratiques uniquement : regularite, revision, ecoute, repetition.

JSON strict (tips max 80 caracteres chacun) :
{ "totalVerses": ${totalVerses}, "versesPerDay": ${versesPerDay}, "advice": "conseil court", "weeks": [{ "week": 1, "verses": "1-${versesPerDay * 7}", "tip": "..." }] }`;

  const raw = await callMiMo(
    [{ role: 'system', content: ISLAMIC_SOURCE_LOCK_PROMPT }, { role: 'user', content: prompt }],
    true, MIMO_FAST, 2, 4000,
  );
  const result = JSON.parse(extractJsonFromText(raw)) as HifzPlanResult;
  return {
    ...result,
    sources: [{
      label: 'Metadonnees',
      source: 'Quran.com API',
      detail: `Sourate ${surahNumber}, ${totalVerses} versets`,
      url: `https://quran.com/${surahNumber}`,
    }],
  };
}

export async function generateThematicExplanation(
  query: string,
  searchResults: QuranSearchResult[],
): Promise<ThematicExplanationResult> {
  const candidates = searchResults.slice(0, 6);
  const sourceText = candidates.map((r) => [
    `Reference : ${r.verseKey}`,
    `Sourate : ${r.surahName}`,
    `Arabe Quran.com : ${r.text}`,
    `Traduction ${r.translationSource || 'Quran.com'} : ${r.translation || 'Non disponible'}`,
  ].join('\n')).join('\n\n');

  const prompt = `L'utilisateur recherche : "${query}".

Voici les seuls resultats autorises, obtenus depuis la recherche Quran.com :
${sourceText || 'Aucun resultat Quran.com disponible.'}

Regles :
- N'utilise que ces resultats.
- Ne propose aucun autre verset.
- Explique seulement le lien visible dans le texte arabe/traduction fournis.
- Si les resultats ne suffisent pas, dis-le clairement.

Reponds en JSON strict :
{
  "introduction": "...",
  "verses": [
    { "surah": 2, "ayah": 153, "surahName": "Al-Baqarah", "arabic": "...", "translation": "...", "explanation": "...", "sourceRef": "2:153" }
  ],
  "conclusion": "...",
  "attention": "phrase de prudence",
  "sources": []
}`;

  const raw = await callMiMo(
    [{ role: 'system', content: ISLAMIC_SOURCE_LOCK_PROMPT }, { role: 'user', content: prompt }],
    true, MIMO_PRO, 2, 2048,
  );
  const parsed = JSON.parse(extractJsonFromText(raw)) as ThematicExplanationResult;
  return {
    ...parsed,
    sources: parsed.sources?.length ? parsed.sources : [{
      label: 'Recherche coranique',
      source: 'Quran.com Search API',
      detail: `Requete : ${query}`,
      url: `https://api.quran.com/api/v4/search?q=${encodeURIComponent(query)}&language=fr`,
    }],
  };
}

// ─── 25. ASR — Transcription audio (mimo-v2.5-asr) ───────────────────────────

/**
 * Transcrit un blob audio en texte via Mimo ASR.
 * language: "ar" pour le Coran/arabe, "fr" pour le français, "auto" pour détecter.
 */
export async function transcribeAudio(
  audioBlob: Blob,
  language: 'ar' | 'fr' | 'auto' = 'auto',
  prompt?: string,
): Promise<string> {
  const form = new FormData();
  const ext = audioBlob.type.includes('webm') ? 'webm' : audioBlob.type.includes('mp4') ? 'mp4' : 'mp3';
  form.set('file', audioBlob, `audio.${ext}`);
  form.set('language', language === 'auto' ? '' : language);
  if (prompt) form.set('prompt', prompt);

  const res = await fetch('/api/ai/asr', { method: 'POST', body: form });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Erreur inconnue' }));
    throw new Error(err.error ?? `ASR error ${res.status}`);
  }
  const data = await res.json();
  return (data.text as string) ?? '';
}

// ─── 26. TTS — Synthèse vocale (mimo-v2.5-tts) ───────────────────────────────

/**
 * Génère un audio MP3 à partir d'un texte.
 * Retourne un Blob audio prêt à être joué ou téléchargé.
 */
export async function generateSpeech(
  text: string,
  voice: 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer' = 'onyx',
  speed = 1.0,
): Promise<Blob> {
  const res = await fetch('/api/ai/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice, speed }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Erreur TTS' }));
    throw new Error(err.error ?? `TTS error ${res.status}`);
  }
  return res.blob();
}

// ─── 27. Omni — Analyse d'image (mimo-v2-omni) ───────────────────────────────

/**
 * Analyse une image (base64) et génère des blocs de topic structuré.
 * Utilise mimo-v2-omni via le chat completions avec vision.
 */
export async function analyzeImageToTopic(
  imageBase64: string,
  mimeType: string,
  hint: 'notes' | 'screenshot' | 'book' | 'auto' = 'auto',
): Promise<{ title: string; blocks: { type: string; content: string; metadata?: Record<string, string> }[] }> {
  const hintText = {
    notes: 'notes manuscrites prises à la main',
    screenshot: 'screenshot d\'un cours, PDF ou slide',
    book: 'page d\'un livre islamique',
    auto: 'document ou notes',
  }[hint];

  const prompt = `Tu analyses ${hintText}. Transforme tout le contenu visible en une note islamique structurée.

RÈGLES :
- Extrait TOUT le texte visible, même partiellement lisible.
- Structure en blocs clairs : heading1 (titre), heading2 (sous-titre), paragraph (texte), bullet-list (listes, points\\npoint2\\npoint3), callout (points importants), verse (verset coranique si présent), hadith (hadith si présent).
- Génère un titre pertinent.
- Réponds UNIQUEMENT en JSON valide :
{
  "title": "Titre du topic",
  "blocks": [
    { "type": "heading1", "content": "..." },
    { "type": "paragraph", "content": "..." }
  ]
}`;

  const messages = [
    {
      role: 'user' as const,
      content: [
        { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
        { type: 'text', text: prompt },
      ],
    },
  ];

  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'mimo-v2-omni', messages, temperature: 0.3, max_tokens: 3000 }),
  });

  if (!res.ok) throw new Error(`Omni error ${res.status}`);
  const data = await res.json();
  const raw = stripCodeFences((data.choices?.[0]?.message?.content as string) ?? '');
  return JSON.parse(extractJsonFromText(raw));
}

// ─── 28. Vérification de récitation coranique ─────────────────────────────────

export interface RecitationCheckResult {
  score: number;
  words: { arabic: string; status: 'correct' | 'error' | 'missing' | 'extra' }[];
  feedback: string;
  transcribed: string;
}

/**
 * Compare la récitation de l'utilisateur (audio) avec le texte arabe officiel.
 * Retourne un score + les mots annotés (correct/erreur/manquant).
 */
export async function checkRecitation(
  audioBlob: Blob,
  arabicText: string,
  surah: number,
  ayah: number,
): Promise<RecitationCheckResult> {
  // This overload kept for API compatibility, delegates to text-based version
  const transcribed = await transcribeAudio(audioBlob, 'ar', `Sourate ${surah}, Verset ${ayah}: ${arabicText}`).catch(() => '');
  if (!transcribed.trim()) {
    return {
      score: 0,
      words: arabicText.split(' ').map(w => ({ arabic: w, status: 'missing' as const })),
      feedback: 'Transcription impossible. Utilisez la reconnaissance vocale du navigateur.',
      transcribed: '',
    };
  }
  return checkRecitationFromText(transcribed, arabicText, surah, ayah);
}

// ─── Helpers : comparaison arabe déterministe (sans hallucination IA) ────────

/** Supprime tashkeel et normalise les variantes de lettres pour la comparaison. */
function normalizeAr(s: string): string {
  return s
    .replace(/[ً-ٰٟـ]/g, '') // tashkeel + tatweel
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ؤئ]/g, 'ء')
    .replace(/آ/g, 'ا') // آ
    .trim();
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length, lb = b.length;
  const row = Array.from({ length: lb + 1 }, (_, i) => i);
  for (let i = 1; i <= la; i++) {
    let prev = i;
    for (let j = 1; j <= lb; j++) {
      const curr = a[i - 1] === b[j - 1]
        ? row[j - 1]
        : 1 + Math.min(row[j - 1], row[j], prev);
      row[j - 1] = prev;
      prev = curr;
    }
    row[lb] = prev;
  }
  return row[lb];
}

/**
 * Compare deux textes arabes mot à mot de façon déterministe.
 * Retourne le statut réel de chaque mot du texte de référence.
 */
function diffArabicWords(
  reference: string,
  transcribed: string,
): { arabic: string; status: 'correct' | 'error' | 'missing' }[] {
  const refWords = reference.split(/\s+/).filter(Boolean);
  const transWords = transcribed.split(/\s+/).filter(Boolean);
  const normRef = refWords.map(normalizeAr);
  const normTrans = transWords.map(normalizeAr);
  const usedIdx = new Set<number>();

  return refWords.map((word, i) => {
    const nr = normRef[i];
    // Cherche la meilleure correspondance dans la transcription
    let bestIdx = -1;
    let bestDist = Infinity;
    normTrans.forEach((nt, j) => {
      if (usedIdx.has(j)) return;
      const d = editDistance(nr, nt);
      if (d < bestDist) { bestDist = d; bestIdx = j; }
    });
    // Tolérance proportionnelle à la longueur du mot (max 30% d'erreur)
    const threshold = Math.max(1, Math.floor(nr.length * 0.35));
    if (bestIdx >= 0 && bestDist <= threshold) {
      usedIdx.add(bestIdx);
      const s = bestDist === 0 ? 'correct' as const : 'error' as const;
      return { arabic: word, status: s };
    }
    return { arabic: word, status: 'missing' as const };
  });
}

/**
 * Compare un texte arabe transcrit avec le verset de référence.
 * La comparaison est déterministe (algorithme de diff), sans hallucination IA.
 * Seul le feedback humain est généré par Mimo.
 */
export async function checkRecitationFromText(
  transcribed: string,
  arabicText: string,
  surah: number,
  ayah: number,
): Promise<RecitationCheckResult> {
  if (!transcribed.trim()) {
    return {
      score: 0,
      words: arabicText.split(' ').map(w => ({ arabic: w, status: 'missing' as const })),
      feedback: 'Aucun texte transcrit détecté.',
      transcribed: '',
    };
  }

  // 1. Comparaison déterministe — aucune hallucination possible
  const words = diffArabicWords(arabicText, transcribed);
  const correct = words.filter(w => w.status === 'correct').length;
  const score = Math.round((correct / words.length) * 100);

  // 2. Feedback textuel uniquement par Mimo (pas le diff)
  const errorsDesc = words
    .filter(w => w.status !== 'correct')
    .map(w => `"${w.arabic}" (${w.status === 'missing' ? 'manquant' : 'erreur'})`)
    .join(', ');

  const feedbackPrompt = `L'utilisateur a récité le verset ${surah}:${ayah}.
Score obtenu : ${score}/100.
${errorsDesc ? `Problèmes détectés : ${errorsDesc}.` : 'Récitation correcte.'}
Donne un feedback court (2-3 phrases max) en français sur la récitation, avec des conseils pratiques de tajwid si nécessaire.`;

  const feedback = await callMiMo(
    [
      { role: 'system', content: 'Tu es un professeur de récitation coranique. Donne un feedback bienveillant et précis en français.' },
      { role: 'user', content: feedbackPrompt },
    ],
    false, MIMO_FAST, 1, 300,
  ).catch(() => score >= 80
    ? 'Excellente récitation, continue ainsi !'
    : 'Quelques ajustements nécessaires, concentre-toi sur les mots manquants.');

  return { score, words, feedback, transcribed };
}

// ─── 29. Traduction en direct d'un sermon (khutbah) ──────────────────────────

/**
 * Transcrit et traduit un bloc audio arabe en français en temps réel.
 * Usage : l'utilisateur appuie sur "Enregistrer", on traite par blocs.
 */
export async function transcribeAndTranslateSermon(
  audioBlob: Blob,
): Promise<{ arabic: string; french: string }> {
  // 1. Transcrire en arabe
  const arabic = await transcribeAudio(audioBlob, 'ar');
  if (!arabic.trim()) return { arabic: '', french: '' };

  // 2. Traduire en français avec contexte sermon
  const french = await callMiMo(
    [
      {
        role: 'system',
        content: 'Tu es un traducteur expert en arabe islamique. Tu traduis fidèlement des extraits de khutbah (sermon du vendredi) ou discours islamiques en arabe vers le français. Traduction naturelle et précise. Réponds uniquement avec la traduction française, sans commentaire.',
      },
      { role: 'user', content: `Traduis ce texte arabe en français :\n\n${arabic}` },
    ],
    false, MIMO_PRO, 2, 1000,
  );

  return { arabic, french };
}

/**
 * Traduit un segment de texte arabe (déjà transcrit via Web Speech API) en français.
 * Utilisé pour la traduction en direct lors d'un sermon.
 */
export async function translateArabicToFrench(arabicText: string): Promise<string> {
  if (!arabicText.trim()) return '';
  const french = await callMiMo(
    [
      {
        role: 'system',
        content: 'Tu es un traducteur expert en arabe islamique. Tu traduis fidèlement des extraits de khutbah (sermon du vendredi) ou discours islamiques en arabe vers le français. Traduction naturelle et précise. Réponds uniquement avec la traduction française, sans commentaire.',
      },
      { role: 'user', content: `Traduis ce texte arabe en français :\n\n${arabicText}` },
    ],
    false, MIMO_PRO, 2, 800,
  );
  return french;
}

// ─── 30. Dictée → Topic (refléxion vocale structurée) ─────────────────────────

/**
 * Transcrit une réflexion vocale et la structure en blocs de topic.
 */
export async function dictateToTopic(audioBlob: Blob): Promise<{
  title: string;
  blocks: { type: string; content: string }[];
}> {
  const text = await transcribeAudio(audioBlob, 'fr');
  if (!text.trim()) throw new Error('Aucun contenu vocal détecté.');

  const prompt = `L'utilisateur a dicté la réflexion suivante à voix haute. Transforme-la en une note islamique structurée propre.

Transcription :
${text}

Génère un titre et des blocs structurés. Types : heading1, heading2, paragraph, bullet-list, callout, reminder.

Réponds en JSON :
{
  "title": "Titre de la réflexion",
  "blocks": [
    { "type": "heading1", "content": "..." },
    { "type": "paragraph", "content": "..." }
  ]
}`;

  const raw = await callMiMo(
    [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
    true, MIMO_FAST, 2, 1500,
  );
  return JSON.parse(extractJsonFromText(raw));
}

// ─── 31. Recherche vocale de versets ─────────────────────────────────────────

/**
 * Transcrit une requête vocale (français) puis cherche des versets correspondants.
 */
export async function voiceSearchVerses(audioBlob: Blob): Promise<{
  query: string;
  verses: { surah: number; ayah: number; reason: string }[];
}> {
  const query = await transcribeAudio(audioBlob, 'fr');
  if (!query.trim()) throw new Error('Requête vocale non détectée.');
  const verses = await findRelevantVerses(query);
  return { query, verses };
}

// ─── 32. Transcrire un cours audio (MP3) → notes structurées ─────────────────

/**
 * Transcrit un fichier audio long (cours, podcast islamique) et génère des notes.
 * Pour les fichiers > 25MB, on tronque. L'API ASR gère la transcription.
 */
export async function transcribeAudioCourse(
  audioBlob: Blob,
  title: string,
): Promise<{ title: string; blocks: { type: string; content: string; metadata?: Record<string, string> }[] }> {
  const transcript = await transcribeAudio(audioBlob, 'auto');
  if (!transcript.trim()) throw new Error('Impossible de transcrire l\'audio.');
  return analyzeTextContent(transcript, title, 'Source : cours audio importé');
}
