'use client';

import { useState, useEffect, useRef, useCallback, useMemo, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  Settings,
  X,
  Bookmark,
  Type,
  Globe,
  Eye,
  EyeOff,
  BookOpenCheck,
  Focus,
  Sparkles,
  MessageSquare,
  BookOpen,
  GraduationCap,
  Calendar,
  Search,
  Loader2,
} from 'lucide-react';
import {
  SURAH_LIST,
  getArabicSurah,
  getTajwidSurah,
  getQuranComSurahTranslation,
  getQuranComTranslationMeta,
  getSurahTafsir,
  getTransliteration,
  getSurahAudio,
  DEFAULT_TAFSIR_RESOURCE,
  searchQuran,
} from '@/lib/api/quranApi';
import type { QuranSourceBundle } from '@/lib/api/quranApi';
import {
  generateSurahSummary,
  generateSurahQuiz,
  generateSurahFlashcards,
  generateHifzPlan,
  generateThematicExplanation,
} from '@/lib/ai/mimo';
import type {
  SurahQuizQuestion,
  SurahFlashcard,
  HifzPlanResult,
  SurahSummaryResult,
  ThematicExplanationResult,
  SourceReference,
} from '@/lib/ai/mimo';
import dynamic from 'next/dynamic';
import { useQuranBookmarks, useQuranMemorization, useQuranPosition, useQuranSettings } from '@/lib/quranStorage';
import AyahDisplay from '@/components/quran/AyahDisplay';
import ReciterSelector from '@/components/quran/ReciterSelector';
import Skeleton from '@/components/ui/Skeleton';

const QuranAudioPlayer = dynamic(() => import('@/components/quran/QuranAudioPlayer'), {
  ssr: false,
  loading: () => <div className="skeleton rounded-2xl" style={{ height: '5rem' }} aria-hidden="true" />,
});

interface SurahDetailClientProps {
  surah: string;
}

interface AyahData {
  ayah: number;
  arabic: string;
  transliteration: string;
  translation: string;
  tafsir: string;
  audioUrl: string;
  tajwid: string;
}

/** Extract the ayah number from an Arabic verse object returned by the API. */
function getAyahNumber(verse: { id?: number; verse_key?: string }, fallbackIndex: number): number {
  if (verse.verse_key) {
    const part = verse.verse_key.split(':')[1];
    if (part) return parseInt(part, 10);
  }
  return fallbackIndex + 1;
}

function SourceList({ sources }: { sources?: SourceReference[] }) {
  if (!sources?.length) return null;
  return (
    <div className="rounded-xl p-3 space-y-2" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-subtle)' }}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: 'var(--text-muted)' }}>Sources</p>
      {sources.map((source, index) => (
        <div key={`${source.label}-${index}`} className="space-y-0.5">
          <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{source.label} · {source.source}</p>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{source.detail}</p>
        </div>
      ))}
    </div>
  );
}

function AiSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h4>
      {children}
    </section>
  );
}

function AiBullets({ items }: { items?: string[] }) {
  if (!items?.length) return null;
  return (
    <ul className="space-y-2">
      {items.map((item, index) => (
        <li key={index} className="flex gap-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          <span className="mt-2 h-1.5 w-1.5 flex-shrink-0 rounded-full" style={{ background: 'var(--accent)' }} />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function AttentionBox({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <div className="rounded-xl p-3 text-xs leading-relaxed" style={{ background: 'rgba(212,173,74,0.08)', border: '1px solid rgba(212,173,74,0.16)', color: 'var(--text-secondary)' }}>
      <span className="font-semibold" style={{ color: '#d4ad4a' }}>Attention : </span>
      {text}
    </div>
  );
}

function sourcesFromBundle(bundle: QuranSourceBundle | null): SourceReference[] {
  if (!bundle) return [];
  const sources: SourceReference[] = [
    {
      label: 'Texte arabe',
      source: 'Quran.com API',
      detail: `Sourate ${bundle.surahNumber}, texte uthmani`,
      url: `https://quran.com/${bundle.surahNumber}`,
    },
    {
      label: 'Traduction',
      source: bundle.translation.name,
      detail: `${bundle.translation.author} - Quran.com resource ${bundle.translation.resourceId}`,
      url: `https://api.quran.com/api/v4/quran/translations/${bundle.translation.resourceId}?chapter_number=${bundle.surahNumber}`,
    },
  ];
  if (bundle.tafsir) {
    sources.push({
      label: 'Tafsir',
      source: bundle.tafsir.name,
      detail: `${bundle.tafsir.author} - Quran.com resource ${bundle.tafsir.resourceId}`,
      url: `https://api.quran.com/api/v4/tafsirs/${bundle.tafsir.resourceId}/by_chapter/${bundle.surahNumber}`,
    });
  }
  return sources;
}

export default function SurahDetailClient({ surah }: SurahDetailClientProps) {
  const surahNum = parseInt(surah, 10);
  const surahInfo = SURAH_LIST.find((s) => s.number === surahNum);
  const router = useRouter();

  const [ayahs, setAyahs] = useState<AyahData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [audioIndex, setAudioIndex] = useState(0);
  const [audioProgress, setAudioProgress] = useState(0);
  const [showPlayer, setShowPlayer] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);

  // New feature states
  const [focusMode, setFocusMode] = useState(false);
  const [listenOnlyMode, setListenOnlyMode] = useState(false);
  const [translationFontSize, setTranslationFontSize] = useState(0.875); // rem
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [aiLoading, setAiLoading] = useState<string | null>(null);
  const [aiSources, setAiSources] = useState<QuranSourceBundle | null>(null);
  const [surahSummary, setSurahSummary] = useState<SurahSummaryResult | null>(null);
  const [surahQuiz, setSurahQuiz] = useState<SurahQuizQuestion[] | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [surahFlashcards, setSurahFlashcards] = useState<SurahFlashcard[] | null>(null);
  const [flashcardIndex, setFlashcardIndex] = useState(0);
  const [flashcardFlipped, setFlashcardFlipped] = useState(false);
  const [hifzPlan, setHifzPlan] = useState<HifzPlanResult | null>(null);
  const [hifzWeeks] = useState(4);
  const [thematicSearch, setThematicSearch] = useState('');
  const [thematicResult, setThematicResult] = useState<ThematicExplanationResult | null>(null);
  const [tajwidEnabled, setTajwidEnabled] = useState(false);

  const { settings, updateSettings } = useQuranSettings();
  const { isBookmarked, toggleBookmark } = useQuranBookmarks();
  const { isAyahMemorized, toggleAyahMemorized } = useQuranMemorization();
  const { position, savePosition } = useQuranPosition();
  const containerRef = useRef<HTMLDivElement>(null);
  const ayahRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const visibleAyahRef = useRef(1);
  const hasScrolledToSaved = useRef(false);

  // Stable per-ayah ref callbacks — same function instance returned for the same ayahNum.
  // Prevents React.memo on AyahDisplay from busting on every parent re-render.
  const ayahRefCache = useRef<Map<number, (el: HTMLDivElement | null) => void>>(new Map());
  const getAyahRef = useCallback((ayahNum: number): (el: HTMLDivElement | null) => void => {
    let cb = ayahRefCache.current.get(ayahNum);
    if (!cb) {
      cb = (el: HTMLDivElement | null) => {
        if (el) ayahRefs.current.set(ayahNum, el);
        else ayahRefs.current.delete(ayahNum);
      };
      ayahRefCache.current.set(ayahNum, cb);
    }
    return cb;
  }, []);

  // Stable play handler — doesn't change between audio re-renders
  const handleAyahPlay = useCallback((ayahNum: number) => {
    setAudioIndex(ayahNum - 1);
    setAudioProgress(0);
    setShowPlayer(true);
  }, []);

  // Load ayah data
  useEffect(() => {
    if (!surahInfo || isNaN(surahNum)) return;
    setLoading(true);
    setError(null);
    setAiSources(null);
    setSurahSummary(null);
    setSurahQuiz(null);
    setSurahFlashcards(null);
    setThematicResult(null);

    Promise.allSettled([
      getArabicSurah(surahNum),
      getTajwidSurah(surahNum),
      getQuranComSurahTranslation(surahNum, settings.translationLang),
      getTransliteration(surahNum),
      getSurahAudio(surahNum, settings.reciterId),
      getSurahTafsir(surahNum),
    ])
      .then(([arabicRes, tajwidRes, translationsRes, transliterationsRes, audioRes, tafsirRes]) => {
        // Arabic text is mandatory — fail if unavailable
        if (arabicRes.status === 'rejected') {
          setError('Impossible de charger cette sourate. Vérifiez votre connexion.');
          return;
        }
        const arabicVerses = arabicRes.value;
        const tajwidVerses = tajwidRes.status === 'fulfilled' ? tajwidRes.value : [];
        const translations  = translationsRes.status  === 'fulfilled' ? translationsRes.value  : [];
        const transliterations = transliterationsRes.status === 'fulfilled' ? transliterationsRes.value : [];
        const audioUrls     = audioRes.status     === 'fulfilled' ? audioRes.value     : [];
        const tafsirs = tafsirRes.status === 'fulfilled' ? tafsirRes.value : [];

        const translationMeta = getQuranComTranslationMeta(settings.translationLang);
        const tafsirByVerse = new Map(tafsirs.map((t) => [t.verse_key, t.text]));
        const data: AyahData[] = arabicVerses.map((v, i) => {
          const ayahNumber = getAyahNumber(v, i);
          const verseKey = `${surahNum}:${ayahNumber}`;
          return {
            ayah: ayahNumber,
            arabic: v.text_uthmani,
            transliteration: transliterations[i]?.text ?? '',
            translation: translations[i]?.text ?? '',
            tafsir: tafsirByVerse.get(verseKey) ?? '',
            audioUrl: audioUrls[i] || '',
            tajwid: tajwidVerses[i]?.text_uthmani_tajweed ?? '',
          };
        });
        setAyahs(data);

        setAiSources({
          surahNumber: surahNum,
          surahName: surahInfo.name,
          translation: {
            resourceId: translationMeta.id,
            name: translationMeta.name,
            author: translationMeta.author,
            language: translationMeta.language,
          },
          tafsir: tafsirs.length > 0 ? {
            resourceId: DEFAULT_TAFSIR_RESOURCE.id,
            name: DEFAULT_TAFSIR_RESOURCE.name,
            author: DEFAULT_TAFSIR_RESOURCE.author,
            language: DEFAULT_TAFSIR_RESOURCE.language,
          } : undefined,
          verses: data.map((a) => {
            const verseKey = `${surahNum}:${a.ayah}`;
            return {
              verseKey,
              ayah: a.ayah,
              arabic: a.arabic,
              translation: a.translation,
              tafsir: tafsirByVerse.get(verseKey),
            };
          }),
        });
      })
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surahNum, settings.reciterId, settings.translationLang]);

  // IntersectionObserver to track visible ayah for reading position
  useEffect(() => {
    const container = containerRef.current;
    if (!container || ayahs.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const ayahNum = parseInt((entry.target as HTMLElement).dataset.ayah || '1', 10);
            if (!isNaN(ayahNum)) {
              visibleAyahRef.current = ayahNum;
            }
          }
        }
      },
      { root: container, rootMargin: '-30% 0px -60% 0px', threshold: 0.1 }
    );

    ayahRefs.current.forEach((el) => observer.observe(el));

    return () => observer.disconnect();
  }, [ayahs]);

  // Auto-scroll to the ayah being played
  useEffect(() => {
    if (!showPlayer) return;
    const ayahNum = audioIndex + 1;
    const el = ayahRefs.current.get(ayahNum);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [audioIndex, showPlayer]);

  // Save position periodically on scroll
  useEffect(() => {
    const container = containerRef.current;
    if (!container || ayahs.length === 0) return;

    let timeout: ReturnType<typeof setTimeout>;
    const handler = () => {
      setShowScrollTop(container.scrollTop > 300);
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        savePosition(surahNum, visibleAyahRef.current);
      }, 1000);
    };
    container.addEventListener('scroll', handler);
    return () => {
      container.removeEventListener('scroll', handler);
      clearTimeout(timeout);
    };
  }, [surahNum, ayahs.length, savePosition]);

  // Scroll to saved position on first load
  useEffect(() => {
    if (hasScrolledToSaved.current || ayahs.length === 0) return;
    if (position.surahNumber === surahNum && position.ayahNumber > 1) {
      const el = ayahRefs.current.get(position.ayahNumber);
      if (el) {
        setTimeout(() => {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 300);
      }
    }
    hasScrolledToSaved.current = true;
  }, [ayahs, position, surahNum]);

  // Save position on unmount
  useEffect(() => {
    return () => {
      if (surahNum && visibleAyahRef.current > 0) {
        savePosition(surahNum, visibleAyahRef.current);
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surahNum]);

  const navigateSurah = (delta: number) => {
    const next = surahNum + delta;
    if (next >= 1 && next <= 114) {
      router.push(`/quran/${next}`);
    }
  };

  const handleNextSurah = () => {
    if (surahNum < 114) {
      router.push(`/quran/${surahNum + 1}`);
    }
  };

  const scrollToTop = () => {
    containerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleResumeReading = () => {
    if (position.surahNumber !== surahNum) {
      router.push(`/quran/${position.surahNumber}`);
      return;
    }
    const el = ayahRefs.current.get(position.ayahNumber);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  // AI handlers
  const handleSurahSummary = async () => {
    if (surahSummary || !aiSources) return;
    setAiLoading('summary');
    try {
      const result = await generateSurahSummary(aiSources);
      setSurahSummary(result);
    } catch { setSurahSummary(null); }
    setAiLoading(null);
  };

  const handleSurahQuiz = async () => {
    if (surahQuiz || !aiSources) return;
    setAiLoading('quiz');
    try {
      const result = await generateSurahQuiz(aiSources);
      setSurahQuiz(result);
    } catch { setSurahQuiz([]); }
    setAiLoading(null);
  };

  const handleSurahFlashcards = async () => {
    if (surahFlashcards || !aiSources) return;
    setAiLoading('flashcards');
    try {
      const result = await generateSurahFlashcards(aiSources);
      setSurahFlashcards(result);
    } catch { setSurahFlashcards([]); }
    setAiLoading(null);
  };

  const handleHifzPlan = async () => {
    if (hifzPlan || !surahInfo) return;
    setAiLoading('hifz');
    try {
      const result = await generateHifzPlan(surahNum, surahInfo.name, surahInfo.ayahCount, hifzWeeks);
      setHifzPlan(result);
    } catch { setHifzPlan(null); }
    setAiLoading(null);
  };

  const handleThematicSearch = async () => {
    if (!thematicSearch.trim()) return;
    setAiLoading('thematic');
    try {
      const search = await searchQuran(thematicSearch, settings.translationLang);
      const result = await generateThematicExplanation(thematicSearch, search.results);
      setThematicResult(result);
    } catch { setThematicResult(null); }
    setAiLoading(null);
  };

  // Memoized to keep stable reference — prevents audio player from resetting on every re-render
  const audioUrls = useMemo(() => ayahs.map((a) => a.audioUrl), [ayahs]);
  const arabicFontPct = ((settings.arabicFontSize - 1) / 2) * 100;
  const translationFontPct = ((translationFontSize - 0.7) / 0.6) * 100;

  if (!surahInfo || isNaN(surahNum)) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg-base)' }}>
        <p style={{ color: 'var(--text-muted)' }}>Sourate introuvable.</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="min-h-screen overflow-y-auto pb-32"
      style={{ background: 'var(--bg-base)' }}
    >
      {/* Header */}
      <div
        className="sticky top-0 z-30 px-3 py-2.5 flex items-center gap-2"
        style={{
          background: 'rgba(6,18,15,0.95)',
          backdropFilter: 'blur(12px)',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <button
          onClick={() => { router.push('/quran'); }}
          className="p-2 rounded-xl flex-shrink-0"
          style={{ background: 'var(--bg-card)', color: 'var(--text-secondary)', cursor: 'pointer' }}
        >
          <ChevronLeft size={18} />
        </button>

        <div className="flex-1 min-w-0">
          <h1 className="font-semibold text-sm truncate" style={{ color: 'var(--text-primary)' }}>
            {surahInfo.name}
          </h1>
          <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
            {surahInfo.revelationType === 'Meccan' ? 'Mecquoise' : 'Médinoise'} · {surahInfo.ayahCount}v · Juz {surahInfo.juzStart}
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          <ReciterSelector
            value={settings.reciterId}
            onChange={(id) => updateSettings({ reciterId: id })}
          />
          <button
            onClick={() => setShowSettings((v) => !v)}
            className="p-2 rounded-xl"
            style={{ background: 'var(--bg-card)', color: 'var(--text-secondary)', cursor: 'pointer' }}
          >
            <Settings size={16} />
          </button>
        </div>
      </div>

      {/* Settings panel */}
      <AnimatePresence>
        {showSettings && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden px-4 pt-3"
          >
            <div
              className="rounded-2xl px-4 py-4 space-y-4"
              style={{
                background: 'rgba(8,31,27,0.96)',
                border: '1px solid rgba(255,255,255,0.08)',
                boxShadow: '0 20px 45px rgba(0,0,0,0.22)',
              }}
            >
              {/* Row 1: Quick actions */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    onClick={() => setShowPlayer((v) => !v)}
                    className="px-3 py-1.5 rounded-xl text-xs font-medium transition-colors"
                    style={{
                      background: showPlayer ? 'var(--accent)' : 'rgba(255,255,255,0.04)',
                      color: showPlayer ? '#fff' : 'var(--text-secondary)',
                      border: '1px solid rgba(255,255,255,0.08)',
                      cursor: 'pointer',
                    }}
                  >
                    Lecteur audio
                  </button>
                  <button
                    onClick={() => { router.push('/quran/bookmarks'); }}
                    className="px-3 py-1.5 rounded-xl text-xs font-medium transition-colors flex items-center gap-1.5"
                    style={{
                      background: 'rgba(255,255,255,0.04)',
                      color: 'var(--text-secondary)',
                      border: '1px solid rgba(255,255,255,0.08)',
                      cursor: 'pointer',
                    }}
                  >
                    <Bookmark size={12} />
                    Favoris
                  </button>
                </div>
                <button
                  onClick={() => setShowSettings(false)}
                  className="p-1.5 rounded-lg"
                  style={{ color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={14} />
                </button>
              </div>

              {/* Row 2: Arabic font size slider */}
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <Type size={14} style={{ color: 'var(--text-muted)' }} />
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Taille arabe</span>
                  <span className="ml-auto text-xs font-mono" style={{ color: '#d4ad4a' }}>
                    {settings.arabicFontSize.toFixed(1)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.25}
                  value={settings.arabicFontSize}
                  onChange={(e) => updateSettings({ arabicFontSize: parseFloat(e.target.value) })}
                  className="w-full h-2 rounded-full appearance-none cursor-pointer"
                  style={{
                    accentColor: '#d4ad4a',
                    background: `linear-gradient(90deg, #d4ad4a 0%, #d4ad4a ${arabicFontPct}%, rgba(255,255,255,0.1) ${arabicFontPct}%, rgba(255,255,255,0.1) 100%)`,
                  }}
                />
              </div>

              {/* Row 3: Translation language */}
              <div className="flex items-center gap-3">
                <Globe size={14} style={{ color: 'var(--text-muted)' }} />
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Traduction</span>
                <div className="flex gap-1 ml-auto">
                  {(['fr', 'en'] as const).map((lang) => (
                    <button
                      key={lang}
                      onClick={() => updateSettings({ translationLang: lang })}
                      className="px-3 py-1 rounded-lg text-xs font-medium"
                      style={{
                        background: settings.translationLang === lang ? 'var(--accent)' : 'rgba(255,255,255,0.04)',
                        color: settings.translationLang === lang ? '#fff' : 'var(--text-muted)',
                        cursor: 'pointer',
                      }}
                    >
                      {lang === 'fr' ? '🇫🇷 FR' : '🇬🇧 EN'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Row 4: Toggle transliteration */}
              <div className="flex items-center gap-3">
                {settings.showTransliteration ? <Eye size={14} style={{ color: 'var(--text-muted)' }} /> : <EyeOff size={14} style={{ color: 'var(--text-muted)' }} />}
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Translitération</span>
                <button
                  onClick={() => updateSettings({ showTransliteration: !settings.showTransliteration })}
                  className="ml-auto px-3 py-1 rounded-lg text-xs font-medium"
                  style={{
                    background: settings.showTransliteration ? 'var(--accent)' : 'rgba(255,255,255,0.04)',
                    color: settings.showTransliteration ? '#fff' : 'var(--text-muted)',
                    cursor: 'pointer',
                  }}
                >
                  {settings.showTransliteration ? 'Visible' : 'Masqué'}
                </button>
              </div>

              {/* Row 5: Translation font size */}
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <Type size={14} style={{ color: 'var(--text-muted)' }} />
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Taille traduction</span>
                  <span className="ml-auto text-xs font-mono" style={{ color: '#d4ad4a' }}>
                    {translationFontSize.toFixed(1)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1.3}
                  step={0.05}
                  value={translationFontSize}
                  onChange={(e) => setTranslationFontSize(parseFloat(e.target.value))}
                  className="w-full h-2 rounded-full appearance-none cursor-pointer"
                  style={{
                    accentColor: '#d4ad4a',
                    background: `linear-gradient(90deg, #d4ad4a 0%, #d4ad4a ${translationFontPct}%, rgba(255,255,255,0.1) ${translationFontPct}%, rgba(255,255,255,0.1) 100%)`,
                  }}
                />
              </div>

              {/* Row 6: Focus mode */}
              <div className="flex items-center gap-3">
                <Focus size={14} style={{ color: 'var(--text-muted)' }} />
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Mode focus (arabe seul)</span>
                <button
                  onClick={() => setFocusMode(v => !v)}
                  className="ml-auto px-3 py-1 rounded-lg text-xs font-medium"
                  style={{
                    background: focusMode ? 'rgba(212,173,74,0.2)' : 'rgba(255,255,255,0.04)',
                    color: focusMode ? '#d4ad4a' : 'var(--text-muted)',
                    cursor: 'pointer',
                  }}
                >
                  {focusMode ? 'Actif' : 'Désactivé'}
                </button>
              </div>

              {/* Row 6b: Tajwid mode */}
              <div className="flex items-center gap-3">
                <span className="text-sm" style={{ color: 'var(--text-muted)' }}>🎨</span>
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Mode tajwid (couleurs)</span>
                <button
                  onClick={() => setTajwidEnabled(v => !v)}
                  className="ml-auto px-3 py-1 rounded-lg text-xs font-medium"
                  style={{
                    background: tajwidEnabled ? 'rgba(46,158,140,0.2)' : 'rgba(255,255,255,0.04)',
                    color: tajwidEnabled ? 'var(--accent)' : 'var(--text-muted)',
                    cursor: 'pointer',
                  }}
                >
                  {tajwidEnabled ? 'Actif' : 'Désactivé'}
                </button>
              </div>

              {/* Row 7: AI features button */}
              <button
                onClick={() => { setShowAiPanel(v => !v); setShowSettings(false); }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors"
                style={{
                  background: 'linear-gradient(135deg, rgba(212,173,74,0.1), rgba(46,158,140,0.08))',
                  color: '#d4ad4a',
                  border: '1px solid rgba(212,173,74,0.15)',
                  cursor: 'pointer',
                }}
              >
                <Sparkles size={14} />
                Outils IA (résumé, quiz, flashcards, hifz...)
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Resume reading banner */}
      {!loading && position.surahNumber === surahNum && position.ayahNumber > 1 && (
        <div className="px-4 pt-3">
          <button
            onClick={handleResumeReading}
            className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium transition-colors"
            style={{
              background: 'rgba(46,158,140,0.1)',
              color: 'var(--accent)',
              border: '1px solid rgba(46,158,140,0.2)',
              cursor: 'pointer',
            }}
          >
            <BookOpenCheck size={14} />
            Reprendre la lecture au verset {position.ayahNumber}
          </button>
        </div>
      )}

      {/* Surah intro */}
      <section className="px-4 pt-5 sm:pt-6">
        <div
          className="rounded-2xl px-5 py-5 sm:px-6"
          style={{
            background: 'rgba(12,36,32,0.72)',
            border: '1px solid rgba(255,255,255,0.07)',
            boxShadow: '0 18px 42px rgba(0,0,0,0.18)',
          }}
        >
          <div className="flex items-start justify-between gap-5">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-[0.18em]" style={{ color: 'var(--accent)' }}>
                Sourate {surahNum}
              </p>
              <h2 className="mt-2 text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>
                {surahInfo.name}
              </h2>
              <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
                {surahInfo.revelationType === 'Meccan' ? 'Mecquoise' : 'Médinoise'} • {surahInfo.ayahCount} versets • Juz {surahInfo.juzStart}
              </p>
            </div>

            <p
              className="font-arabic text-3xl sm:text-4xl font-bold text-right shrink-0"
              style={{ color: 'var(--text-primary)', direction: 'rtl', lineHeight: '1.4' }}
            >
              {surahInfo.nameAr}
            </p>
          </div>

        </div>
      </section>

      {/* Listen-only mode overlay */}
      <AnimatePresence>
        {listenOnlyMode && showPlayer && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center"
            style={{ background: '#000' }}
          >
            <div className="text-center space-y-6 px-6 w-full max-w-md">
              <p className="text-xs" style={{ color: 'rgba(212,173,74,0.5)' }}>
                {surahInfo.name} ({surahInfo.nameAr})
              </p>
              <div className="w-20 h-20 rounded-full flex items-center justify-center mx-auto" style={{ background: 'rgba(212,173,74,0.1)', border: '2px solid rgba(212,173,74,0.3)' }}>
                <span className="text-2xl font-bold" style={{ color: '#d4ad4a' }}>{audioIndex + 1}</span>
              </div>
              <p className="font-arabic text-xl leading-relaxed" style={{ color: 'rgba(255,255,255,0.9)', direction: 'rtl' }}>
                {ayahs[audioIndex]?.arabic || ''}
              </p>
              <div className="pt-4">
                <QuranAudioPlayer
                  audioUrls={audioUrls}
                  currentIndex={audioIndex}
                  onIndexChange={(idx) => { setAudioIndex(idx); setAudioProgress(0); }}
                  onProgress={setAudioProgress}
                  surahNumber={surahNum}
                  onNextSurah={handleNextSurah}
                  onListenOnlyToggle={(v) => setListenOnlyMode(v)}
                  isListenOnly={listenOnlyMode}
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Audio player (sticky) */}
      <AnimatePresence>
        {showPlayer && audioUrls.length > 0 && !listenOnlyMode && (
          <div className="px-4 pt-4 sticky top-[52px] z-20">
            <QuranAudioPlayer
              audioUrls={audioUrls}
              currentIndex={audioIndex}
              onIndexChange={(idx) => { setAudioIndex(idx); setAudioProgress(0); }}
              onProgress={setAudioProgress}
              surahNumber={surahNum}
              onNextSurah={handleNextSurah}
              onListenOnlyToggle={(v) => setListenOnlyMode(v)}
              isListenOnly={listenOnlyMode}
            />
          </div>
        )}
      </AnimatePresence>

      {/* AI Panel */}
      <AnimatePresence>
        {showAiPanel && !loading && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="px-4 pt-4 space-y-3">
              {/* AI Panel Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles size={14} style={{ color: '#d4ad4a' }} />
                  <span className="text-xs font-medium" style={{ color: '#d4ad4a' }}>Outils IA</span>
                </div>
                <button onClick={() => setShowAiPanel(false)} className="p-1" style={{ color: 'var(--text-muted)', cursor: 'pointer' }}>
                  <X size={14} />
                </button>
              </div>

              {/* AI Action buttons */}
              <div className="grid grid-cols-2 gap-2">
                {[
                  { key: 'summary', icon: <MessageSquare size={14} />, label: 'Résumé', handler: handleSurahSummary },
                  { key: 'quiz', icon: <GraduationCap size={14} />, label: 'Quiz', handler: handleSurahQuiz },
                  { key: 'flashcards', icon: <BookOpen size={14} />, label: 'Flashcards', handler: handleSurahFlashcards },
                  { key: 'hifz', icon: <Calendar size={14} />, label: 'Plan Hifz', handler: handleHifzPlan },
                ].map(({ key, icon, label, handler }) => (
                  <button
                    key={key}
                    onClick={handler}
                    disabled={aiLoading === key}
                    className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors"
                    style={{
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      opacity: aiLoading === key ? 0.6 : 1,
                    }}
                  >
                    {aiLoading === key ? <Loader2 size={14} className="animate-spin" /> : icon}
                    {label}
                  </button>
                ))}
              </div>

              {/* Thematic search */}
              <div className="flex gap-2">
                <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
                  <Search size={12} style={{ color: 'var(--text-muted)' }} />
                  <input
                    type="text"
                    placeholder="Que dit le Coran sur... (ex: patience)"
                    value={thematicSearch}
                    onChange={(e) => setThematicSearch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleThematicSearch()}
                    className="flex-1 bg-transparent text-xs outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                </div>
                <button
                  onClick={handleThematicSearch}
                  disabled={aiLoading === 'thematic' || !thematicSearch.trim()}
                  className="px-3 py-2 rounded-xl text-xs"
                  style={{ background: 'rgba(212,173,74,0.12)', color: '#d4ad4a', cursor: 'pointer' }}
                >
                  {aiLoading === 'thematic' ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
                </button>
              </div>

              {/* Summary result */}
              {surahSummary && (
                <div className="rounded-2xl p-4 space-y-4" style={{ background: 'rgba(46,158,140,0.06)', border: '1px solid rgba(46,158,140,0.18)', borderLeft: '3px solid var(--accent)' }}>
                  <div className="flex items-center gap-1.5 mb-2">
                    <MessageSquare size={12} style={{ color: 'var(--accent)' }} />
                    <span className="text-xs font-medium" style={{ color: 'var(--accent)' }}>Résumé de la sourate</span>
                  </div>
                  <AiSection title="Vue generale">
                    <div className="space-y-2">
                      {surahSummary.overview.map((paragraph, index) => (
                        <p key={index} className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{paragraph}</p>
                      ))}
                    </div>
                  </AiSection>
                  <AiSection title="Points cles">
                    <AiBullets items={surahSummary.keyPoints} />
                  </AiSection>
                  <AiSection title="A retenir">
                    <AiBullets items={surahSummary.takeaways} />
                  </AiSection>
                  <AttentionBox text={surahSummary.attention} />
                  <SourceList sources={sourcesFromBundle(aiSources)} />
                </div>
              )}

              {/* Quiz result */}
              {surahQuiz && surahQuiz.length > 0 && (
                <div className="rounded-xl p-3 space-y-3" style={{ background: 'rgba(212,173,74,0.04)', border: '1px solid rgba(212,173,74,0.1)' }}>
                  <div className="flex items-center gap-1.5">
                    <GraduationCap size={12} style={{ color: '#d4ad4a' }} />
                    <span className="text-xs font-medium" style={{ color: '#d4ad4a' }}>Quiz - {surahInfo.name}</span>
                  </div>
                  {surahQuiz.map((q, qi) => (
                    <div key={qi} className="space-y-1.5">
                      <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{qi + 1}. {q.question}</p>
                      <div className="space-y-1">
                        {q.options.map((opt, oi) => {
                          const answered = quizAnswers[qi] !== undefined;
                          const isCorrect = oi === q.correctIndex;
                          const isSelected = quizAnswers[qi] === oi;
                          return (
                            <button
                              key={oi}
                              onClick={() => { if (!answered) setQuizAnswers(prev => ({ ...prev, [qi]: oi })); }}
                              className="w-full text-left px-3 py-1.5 rounded-lg text-[11px] transition-colors"
                              style={{
                                background: answered
                                  ? isCorrect ? 'rgba(58,170,96,0.15)' : isSelected ? 'rgba(220,38,38,0.12)' : 'var(--bg-elevated)'
                                  : 'var(--bg-elevated)',
                                color: answered
                                  ? isCorrect ? '#3aaa60' : isSelected ? '#dc2626' : 'var(--text-muted)'
                                  : 'var(--text-secondary)',
                                border: `1px solid ${answered && isCorrect ? 'rgba(58,170,96,0.3)' : 'var(--border-subtle)'}`,
                                cursor: answered ? 'default' : 'pointer',
                              }}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                      {quizAnswers[qi] !== undefined && (
                        <div className="pl-2 space-y-1">
                          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>{q.explanation}</p>
                          {q.sourceRefs?.length ? (
                            <p className="text-[10px]" style={{ color: '#d4ad4a' }}>Source : {q.sourceRefs.join(', ')}</p>
                          ) : null}
                        </div>
                      )}
                    </div>
                  ))}
                  <SourceList sources={sourcesFromBundle(aiSources)} />
                </div>
              )}

              {/* Flashcards result */}
              {surahFlashcards && surahFlashcards.length > 0 && (
                <div className="rounded-xl p-3" style={{ background: 'rgba(46,158,140,0.04)', border: '1px solid rgba(46,158,140,0.1)' }}>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5">
                      <BookOpen size={12} style={{ color: 'var(--accent)' }} />
                      <span className="text-xs font-medium" style={{ color: 'var(--accent)' }}>Flashcard {flashcardIndex + 1}/{surahFlashcards.length}</span>
                    </div>
                    <div className="flex gap-1">
                      <button onClick={() => { setFlashcardIndex(Math.max(0, flashcardIndex - 1)); setFlashcardFlipped(false); }} className="px-2 py-1 rounded text-[10px]" style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)', cursor: 'pointer' }}>←</button>
                      <button onClick={() => { setFlashcardIndex(Math.min(surahFlashcards.length - 1, flashcardIndex + 1)); setFlashcardFlipped(false); }} className="px-2 py-1 rounded text-[10px]" style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)', cursor: 'pointer' }}>→</button>
                    </div>
                  </div>
                  <button
                    onClick={() => setFlashcardFlipped(v => !v)}
                    className="w-full text-center py-4 rounded-xl transition-all"
                    style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', cursor: 'pointer' }}
                  >
                    {!flashcardFlipped ? (
                      <>
                        <p className="font-arabic text-xl" style={{ color: '#d4ad4a', direction: 'rtl' }}>{surahFlashcards[flashcardIndex]?.arabic}</p>
                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>Tap pour voir la signification</p>
                      </>
                    ) : (
                      <>
                        <p className="text-xs italic" style={{ color: 'var(--accent)' }}>{surahFlashcards[flashcardIndex]?.transliteration}</p>
                        <p className="text-sm font-medium mt-1" style={{ color: 'var(--text-primary)' }}>{surahFlashcards[flashcardIndex]?.meaning}</p>
                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>{surahFlashcards[flashcardIndex]?.context}</p>
                        {surahFlashcards[flashcardIndex]?.sourceRef && (
                          <p className="text-[10px] mt-2" style={{ color: '#d4ad4a' }}>Source : {surahFlashcards[flashcardIndex]?.sourceRef}</p>
                        )}
                      </>
                    )}
                  </button>
                  <div className="mt-3">
                    <SourceList sources={sourcesFromBundle(aiSources)} />
                  </div>
                </div>
              )}

              {/* Hifz plan result */}
              {hifzPlan && (
                <div className="rounded-xl p-3 space-y-2" style={{ background: 'rgba(212,173,74,0.04)', border: '1px solid rgba(212,173,74,0.1)' }}>
                  <div className="flex items-center gap-1.5">
                    <Calendar size={12} style={{ color: '#d4ad4a' }} />
                    <span className="text-xs font-medium" style={{ color: '#d4ad4a' }}>Plan de mémorisation</span>
                  </div>
                  <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {hifzPlan.totalVerses} versets · ~{hifzPlan.versesPerDay} versets/jour
                  </p>
                  <p className="text-[11px] italic" style={{ color: 'var(--text-muted)' }}>{hifzPlan.advice}</p>
                  {hifzPlan.weeks.map((week, wi) => (
                    <div key={wi} className="pl-2">
                      <p className="text-[10px] font-medium" style={{ color: '#d4ad4a' }}>Semaine {week.week}</p>
                      <div className="flex gap-2 text-[10px] py-0.5">
                        <span style={{ color: 'var(--text-muted)' }}>{week.verses}</span>
                      </div>
                      <p className="text-[10px] italic" style={{ color: 'var(--text-muted)' }}>{week.tip}</p>
                    </div>
                  ))}
                  <SourceList sources={hifzPlan.sources} />
                </div>
              )}

              {/* Thematic search result */}
              {thematicResult && (
                <div className="rounded-xl p-3 space-y-2" style={{ background: 'rgba(46,158,140,0.04)', border: '1px solid rgba(46,158,140,0.1)' }}>
                  <div className="flex items-center gap-1.5">
                    <Search size={12} style={{ color: 'var(--accent)' }} />
                    <span className="text-xs font-medium" style={{ color: 'var(--accent)' }}>Recherche thématique</span>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{thematicResult.introduction}</p>
                  {thematicResult.verses.map((v, i) => (
                    <button
                      key={i}
                      onClick={() => router.push(`/quran/${v.surah}`)}
                      className="w-full text-left rounded-lg p-2 transition-colors"
                      style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', cursor: 'pointer' }}
                    >
                      <span className="text-[10px] font-medium" style={{ color: '#d4ad4a' }}>{v.surahName} {v.surah}:{v.ayah}</span>
                      {v.arabic && (
                        <p className="font-arabic text-lg mt-2 text-right" style={{ color: 'var(--text-primary)', direction: 'rtl', lineHeight: 1.8 }}>{v.arabic}</p>
                      )}
                      {v.translation && (
                        <p className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>{v.translation}</p>
                      )}
                      <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>{v.explanation}</p>
                      <p className="text-[10px] mt-1" style={{ color: '#d4ad4a' }}>Source : {v.sourceRef}</p>
                    </button>
                  ))}
                  <p className="text-xs italic" style={{ color: 'var(--text-muted)' }}>{thematicResult.conclusion}</p>
                  <AttentionBox text={thematicResult.attention} />
                  <SourceList sources={thematicResult.sources} />
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Ayahs */}
      <div className="px-4 pt-4 space-y-3">
        {loading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="rounded-2xl p-4 space-y-3"
              style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}
            >
              <Skeleton variant="text" width="30%" />
              <Skeleton variant="text" width="100%" height="2rem" />
              <Skeleton variant="text" width="80%" />
              <Skeleton variant="text" width="90%" />
            </div>
          ))
        ) : error ? (
          <div
            className="rounded-2xl p-6 text-center"
            style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}
          >
            <p style={{ color: 'var(--text-muted)' }}>{error}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-3 px-4 py-2 rounded-xl text-sm"
              style={{ background: 'var(--accent)', color: '#fff', cursor: 'pointer' }}
            >
              Réessayer
            </button>
          </div>
        ) : (
          ayahs.map((ayahData) => (
            <AyahDisplay
              key={ayahData.ayah}
              surah={surahNum}
              ayah={ayahData.ayah}
              arabic={ayahData.arabic}
              tajwid={ayahData.tajwid}
              transliteration={focusMode ? '' : ayahData.transliteration}
              translation={focusMode ? '' : ayahData.translation}
              sourceTafsir={ayahData.tafsir}
              tafsirSourceLabel={`${DEFAULT_TAFSIR_RESOURCE.name} - ${DEFAULT_TAFSIR_RESOURCE.author} (Quran.com)`}
              audioUrl={ayahData.audioUrl}
              isBookmarked={isBookmarked(surahNum, ayahData.ayah)}
              isMemorized={isAyahMemorized(surahNum, ayahData.ayah)}
              onBookmark={toggleBookmark}
              onMemorize={toggleAyahMemorized}
              isPlaying={showPlayer && audioIndex === ayahData.ayah - 1}
              playProgress={showPlayer && audioIndex === ayahData.ayah - 1 ? audioProgress : undefined}
              onPlay={handleAyahPlay}
              arabicFontSize={settings.arabicFontSize}
              showTransliteration={!focusMode && settings.showTransliteration}
              ayahRef={getAyahRef(ayahData.ayah)}
              translationFontSize={translationFontSize}
              tajwidEnabled={tajwidEnabled}
            />
          ))
        )}
      </div>

      {/* Navigation */}
      <div className="px-4 pt-6 flex items-center justify-between gap-3">
        <button
          onClick={() => navigateSurah(-1)}
          disabled={surahNum <= 1}
          className="flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium disabled:opacity-40"
          style={{ background: 'var(--bg-card)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)', cursor: 'pointer' }}
        >
          <ChevronLeft size={16} />
          Précédent
        </button>

        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
          {surahNum} / 114
        </span>

        <button
          onClick={() => navigateSurah(1)}
          disabled={surahNum >= 114}
          className="flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium disabled:opacity-40"
          style={{ background: 'var(--bg-card)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)', cursor: 'pointer' }}
        >
          Suivant
          <ChevronRight size={16} />
        </button>
      </div>

      {/* Scroll to top FAB */}
      <AnimatePresence>
        {showScrollTop && (
          <motion.button
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            onClick={scrollToTop}
            className="fixed bottom-24 right-4 w-10 h-10 rounded-full flex items-center justify-center z-40"
            style={{
              background: 'linear-gradient(135deg, #d4ad4a, #c49a3d)',
              color: '#06120f',
              boxShadow: '0 4px 12px rgba(212,173,74,0.3)',
              cursor: 'pointer',
            }}
          >
            <ArrowUp size={18} />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
