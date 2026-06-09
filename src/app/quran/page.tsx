'use client';

import { useState, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Search, BookOpen, Moon, Star, BookOpenCheck, SearchCode, Loader2, Radio } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import PageHeader from '@/components/layout/PageHeader';
import SurahCard from '@/components/quran/SurahCard';
import JuzList from '@/components/quran/JuzList';
import VoiceButton from '@/components/ui/VoiceButton';
import { voiceSearchVerses } from '@/lib/ai/mimo';

const HifzTracker = dynamic(() => import('@/components/quran/HifzTracker'), {
  ssr: false,
  loading: () => <div className="skeleton rounded-2xl mb-6" style={{ height: '8rem' }} aria-hidden="true" />,
});
import { SURAH_LIST, searchQuran } from '@/lib/api/quranApi';
import type { QuranSearchResult } from '@/lib/api/quranApi';
import { useQuranMemorization, useQuranPosition } from '@/lib/quranStorage';

const tabs = [
  { id: 'surah', label: 'Sourates', icon: <BookOpen size={14} /> },
  { id: 'juz', label: 'Juz', icon: <Moon size={14} /> },
  { id: 'hifz', label: 'Mémorisation', icon: <Star size={14} /> },
  { id: 'search', label: 'Recherche', icon: <SearchCode size={14} /> },
  { id: 'khotba', label: 'Khotba', icon: <Radio size={14} /> },
];

const LATIN_ARTICLES = new Set(['al', 'el', 'as', 'ash', 'an', 'ar', 'at', 'ad', 'az', 'adh', 'ath']);

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/['’`-]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function withoutLatinArticle(value: string): string {
  const parts = normalizeSearchText(value).split(' ').filter(Boolean);
  return LATIN_ARTICLES.has(parts[0]) ? parts.slice(1).join(' ') : parts.join(' ');
}

function withoutArabicArticle(value: string): string {
  return normalizeSearchText(value)
    .split(' ')
    .map((part) => part.startsWith('ال') ? part.slice(2) : part)
    .join(' ')
    .trim();
}

function compact(value: string): string {
  return value.replace(/\s+/g, '');
}

function fuzzyDistanceLimit(value: string): number {
  if (value.length >= 7) return 2;
  if (value.length >= 4) return 1;
  return 0;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a) return b.length;
  if (!b) return a.length;

  const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  const current = Array.from({ length: b.length + 1 }, () => 0);

  for (let i = 1; i <= a.length; i++) {
    current[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + cost,
      );
    }
    previous.splice(0, previous.length, ...current);
  }

  return previous[b.length];
}

function surahMatchesSearch(
  surah: (typeof SURAH_LIST)[number],
  rawQuery: string,
): boolean {
  const query = normalizeSearchText(rawQuery);
  if (!query) return true;

  const queryCompact = compact(query);
  const candidates = [
    String(surah.number),
    normalizeSearchText(surah.name),
    withoutLatinArticle(surah.name),
    normalizeSearchText(surah.nameAr),
    withoutArabicArticle(surah.nameAr),
  ].filter(Boolean);

  return candidates.some((candidate) => {
    const candidateCompact = compact(candidate);
    const candidateWords = candidate.split(' ').filter(Boolean);
    const fuzzyLimit = fuzzyDistanceLimit(queryCompact);
    const includesMatch = candidate.includes(query) || candidateCompact.includes(queryCompact);
    const wordMatch = query.split(' ').every((word) => candidateWords.some((candidateWord) => candidateWord.includes(word)));
    const fuzzyMatch = fuzzyLimit > 0 && candidateWords.some((candidateWord) => (
      Math.abs(candidateWord.length - queryCompact.length) <= fuzzyLimit
      && levenshtein(compact(candidateWord), queryCompact) <= fuzzyLimit
    ));

    return includesMatch || wordMatch || fuzzyMatch;
  });
}

export default function QuranPage() {
  const [activeTab, setActiveTab] = useState('surah');
  const [search, setSearch] = useState('');
  const { memorizations, updateStatus } = useQuranMemorization();
  const { position } = useQuranPosition();
  const router = useRouter();

  // Full-text search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<QuranSearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchTotal, setSearchTotal] = useState(0);
  const [voiceSearchLoading, setVoiceSearchLoading] = useState(false);

  const filtered = useMemo(() => {
    if (!search.trim()) return SURAH_LIST;
    return SURAH_LIST.filter((s) => surahMatchesSearch(s, search));
  }, [search]);

  const navigateToSurah = (n: number) => {
    router.push(`/quran/${n}`);
  };

  const handleFullTextSearch = useCallback(async () => {
    if (!searchQuery.trim()) return;
    setSearchLoading(true);
    const data = await searchQuran(searchQuery);
    setSearchResults(data.results);
    setSearchTotal(data.totalResults);
    setSearchLoading(false);
  }, [searchQuery]);

  const handleVoiceSearch = useCallback(async (blob: Blob) => {
    setVoiceSearchLoading(true);
    try {
      const { query, verses } = await voiceSearchVerses(blob);
      setSearchQuery(query);
      setSearchResults(verses.map((v) => {
        const surahInfo = SURAH_LIST[v.surah - 1];
        return {
          verseKey: `${v.surah}:${v.ayah}`,
          surah: v.surah,
          ayah: v.ayah,
          surahName: surahInfo?.name ?? `Sourate ${v.surah}`,
          surahNameAr: surahInfo?.nameAr ?? '',
          text: '',
          translation: v.reason,
          translationSource: 'Mimo IA',
          highlightedText: v.reason,
        };
      }));
      setSearchTotal(verses.length);
    } catch {
      // silently fail — user sees no results
    } finally {
      setVoiceSearchLoading(false);
    }
  }, []);

  const hasPosition = position.surahNumber >= 1 && (position.surahNumber > 1 || position.ayahNumber > 1);
  const positionSurah = SURAH_LIST[position.surahNumber - 1];

  return (
    <div className="min-h-screen pb-28 pt-4 sm:pt-6" style={{ background: 'var(--bg-base)' }}>
      {/* Decorative header */}
      <div
        className="relative overflow-hidden rounded-[2rem]"
        style={{
          background: 'linear-gradient(145deg, rgba(15,46,41,0.96) 0%, rgba(9,26,23,0.98) 58%, rgba(6,18,15,1) 100%)',
          borderBottom: '1px solid rgba(212,173,74,0.12)',
          boxShadow: '0 18px 55px rgba(0,0,0,0.22)',
        }}
      >
        <div className="absolute inset-0 opacity-[0.05]">
          <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <pattern id="islamic-grid" x="0" y="0" width="40" height="40" patternUnits="userSpaceOnUse">
                <circle cx="20" cy="20" r="1.5" fill="#d4ad4a" />
                <line x1="0" y1="20" x2="40" y2="20" stroke="#d4ad4a" strokeWidth="0.5" strokeDasharray="2,6" />
                <line x1="20" y1="0" x2="20" y2="40" stroke="#d4ad4a" strokeWidth="0.5" strokeDasharray="2,6" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#islamic-grid)" />
          </svg>
        </div>

        <div className="hidden">
        <PageHeader
          title="📖 Le Coran"
          subtitle="القرآن الكريم"
        />
        </div>

        <div className="relative z-10 px-5 py-8 text-center sm:px-8 sm:py-10">
          <p className="font-arabic text-4xl leading-[1.4] sm:text-5xl" style={{ color: '#efe9dd', direction: 'rtl' }}>
            القرآن الكريم
          </p>
          <h1 className="mt-2 text-sm font-semibold uppercase tracking-[0.22em]" style={{ color: '#d4ad4a' }}>
            Le Coran
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Lis, recherche et reprends ta récitation dans une interface plus calme.
          </p>
          <div className="mx-auto mt-6 h-px max-w-[14rem]" style={{ background: 'linear-gradient(90deg, transparent, rgba(212,173,74,0.5), transparent)' }} />
          <p className="mt-6 font-arabic text-2xl leading-[1.8]" style={{ color: '#d4ad4a', direction: 'rtl' }}>
            بِسْمِ اللهِ الرَّحْمٰنِ الرَّحِيمِ
          </p>
        </div>

        {/* Bismillah */}
        <div className="hidden">
          <p
            className="font-arabic text-xl"
            style={{ color: '#d4ad4a', direction: 'rtl', letterSpacing: '0.05em' }}
          >
            بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ
          </p>
        </div>
      </div>

      {/* Resume reading banner */}
      {hasPosition && positionSurah && (
        <div className="px-5 pt-6 sm:px-8 lg:px-10">
          <button
            onClick={() => { router.push(`/quran/${position.surahNumber}`); }}
            className="w-full flex items-center gap-4 px-4 py-4 rounded-2xl transition-colors"
            style={{
              background: 'linear-gradient(135deg, rgba(46,158,140,0.12), rgba(12,36,32,0.92))',
              border: '1px solid rgba(46,158,140,0.15)',
              boxShadow: 'var(--shadow-card)',
              cursor: 'pointer',
            }}
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: 'rgba(46,158,140,0.12)' }}>
              <BookOpenCheck size={19} style={{ color: 'var(--accent)' }} />
            </div>
            <div className="flex-1 text-left">
              <p className="text-xs font-medium" style={{ color: 'var(--accent)' }}>
                Reprendre la lecture
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {positionSurah.name} ({positionSurah.nameAr}) • Verset {position.ayahNumber}
              </p>
            </div>
            <span className="text-xs font-medium" style={{ color: 'var(--accent)' }}>→</span>
          </button>
        </div>
      )}

      {/* Tabs */}
      <div
        className="sticky top-0 z-30 px-5 py-3 sm:px-8 lg:px-10"
        style={{ background: 'rgba(6,18,15,0.95)', backdropFilter: 'blur(12px)', borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="grid grid-cols-5 gap-1 rounded-2xl p-1" style={{ background: 'var(--bg-secondary)' }}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
              setActiveTab(tab.id);
              if (tab.id !== 'search') { setSearchResults([]); setSearchTotal(0); }
            }}
              className="flex min-w-0 items-center justify-center gap-1.5 rounded-xl px-1 py-2.5 text-[11px] font-medium transition-all sm:text-xs"
              style={{
                background: activeTab === tab.id ? 'var(--bg-elevated)' : 'transparent',
                color: activeTab === tab.id ? 'var(--text-primary)' : 'var(--text-muted)',
                cursor: 'pointer',
              }}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-5 pt-5 space-y-5 sm:px-8 lg:px-10">
        {activeTab === 'surah' && (
          <>
            {/* Search */}
            <div
              className="flex items-center gap-2 px-4 py-3 rounded-2xl"
              style={{ background: 'rgba(12,36,32,0.78)', border: '1px solid var(--border-subtle)' }}
            >
              <Search size={16} style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                placeholder="Rechercher une sourate..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="flex-1 bg-transparent text-sm outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>

            {/* Surah list — minimal stagger for mobile performance */}
            <div className="space-y-3">
              {filtered.map((surah) => (
                <div key={surah.number}>
                  <SurahCard
                    number={surah.number}
                    name={surah.name}
                    nameAr={surah.nameAr}
                    ayahCount={surah.ayahCount}
                    revelationType={surah.revelationType}
                    juzStart={surah.juzStart}
                    memorization={memorizations.find((m) => m.surahNumber === surah.number)}
                    onClick={() => navigateToSurah(surah.number)}
                  />
                </div>
              ))}
              {filtered.length === 0 && (
                <div className="py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                  Aucune sourate trouvée
                </div>
              )}
            </div>
          </>
        )}

        {activeTab === 'juz' && (
          <JuzList onSurahClick={navigateToSurah} />
        )}

        {activeTab === 'hifz' && (
          <HifzTracker
            memorizations={memorizations}
            onStatusChange={updateStatus}
          />
        )}

        {activeTab === 'search' && (
          <div className="space-y-4">
            {/* Search input */}
            <div className="flex gap-2">
              <div
                className="flex-1 flex items-center gap-2 px-3 py-2.5 rounded-xl"
                style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}
              >
                <Search size={16} style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  placeholder="Rechercher dans le Coran..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleFullTextSearch()}
                  className="flex-1 bg-transparent text-sm outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
              </div>
              <VoiceButton
                onResult={handleVoiceSearch}
                disabled={voiceSearchLoading}
                size="sm"
                label="Recherche vocale"
              />
              <button
                onClick={handleFullTextSearch}
                disabled={searchLoading || !searchQuery.trim()}
                className="px-4 py-2.5 rounded-xl text-xs font-medium transition-colors flex items-center gap-1.5"
                style={{
                  background: 'rgba(212,173,74,0.12)',
                  color: '#d4ad4a',
                  cursor: 'pointer',
                  opacity: searchLoading ? 0.6 : 1,
                }}
              >
                {searchLoading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
              </button>
            </div>

            {/* Results */}
            {searchLoading && (
              <div className="flex items-center justify-center py-8 gap-3">
                <Loader2 size={20} className="animate-spin" style={{ color: '#d4ad4a' }} />
                <span className="text-sm" style={{ color: 'var(--text-muted)' }}>Recherche en cours...</span>
              </div>
            )}

            {!searchLoading && searchResults.length > 0 && (
              <>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {searchTotal} résultat{searchTotal !== 1 ? 's' : ''} trouvé{searchTotal !== 1 ? 's' : ''}
                </p>
                <div className="space-y-2">
                  {searchResults.map((r, i) => (
                    <button
                      key={i}
                      onClick={() => { router.push(`/quran/${r.surah}`); }}
                      className="w-full text-left rounded-xl p-3 transition-colors"
                      style={{
                        background: 'var(--bg-card)',
                        border: '1px solid var(--border-subtle)',
                        cursor: 'pointer',
                      }}
                    >
                      <div className="flex items-center gap-2 mb-1.5">
                        <span
                          className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold"
                          style={{ background: 'rgba(212,173,74,0.15)', color: '#d4ad4a' }}
                        >
                          {r.ayah}
                        </span>
                        <span className="text-xs font-medium" style={{ color: '#d4ad4a' }}>
                          {r.surahName} ({r.surahNameAr})
                        </span>
                      </div>
                      <p
                        className="text-xs leading-relaxed"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {r.highlightedText.replace(/<[^>]*>/g, '')}
                      </p>
                    </button>
                  ))}
                </div>
              </>
            )}

            {!searchLoading && searchQuery && searchResults.length === 0 && searchTotal === 0 && (
              <div className="py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                Aucun résultat trouvé
              </div>
            )}

            {!searchQuery && (
              <div className="py-8 text-center space-y-2">
                <SearchCode size={32} className="mx-auto" style={{ color: 'var(--text-muted)', opacity: 0.5 }} />
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                  Recherchez un mot ou un thème dans tout le Coran
                </p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'khotba' && (
          <div className="space-y-5">
            {/* Hero card */}
            <div
              className="rounded-2xl p-6 text-center space-y-4"
              style={{
                background: 'linear-gradient(135deg, rgba(46,158,140,0.12), rgba(12,36,32,0.9))',
                border: '1px solid rgba(46,158,140,0.2)',
              }}
            >
              <div className="flex justify-center">
                <div className="p-4 rounded-2xl" style={{ background: 'rgba(46,158,140,0.12)' }}>
                  <Radio size={28} style={{ color: 'var(--accent)' }} />
                </div>
              </div>
              <div>
                <h2 className="text-lg font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
                  Traducteur de Khutbah
                </h2>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Traduction <strong>en direct</strong> du sermon arabe en français.
                  L&apos;imam parle — la traduction apparaît automatiquement, phrase par phrase.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                {[
                  { label: 'Continu', desc: 'Écoute en permanence' },
                  { label: 'Temps réel', desc: 'Traduction immédiate' },
                  { label: 'Exportable', desc: 'Téléchargez le résumé' },
                ].map((f) => (
                  <div key={f.label} className="rounded-xl p-2" style={{ background: 'rgba(46,158,140,0.08)' }}>
                    <p className="text-xs font-semibold mb-0.5" style={{ color: 'var(--accent)' }}>{f.label}</p>
                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{f.desc}</p>
                  </div>
                ))}
              </div>

              <Link
                href="/sermon"
                className="flex items-center justify-center gap-2 py-3.5 px-6 rounded-xl text-sm font-semibold transition-all"
                style={{
                  background: 'linear-gradient(135deg, #1a7a6b, #12a393)',
                  color: '#fff',
                  boxShadow: '0 4px 16px rgba(46,158,140,0.3)',
                }}
              >
                <Radio size={16} />
                Ouvrir le traducteur de sermon
              </Link>
            </div>

            {/* Instructions */}
            <div className="rounded-2xl p-4 space-y-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                Comment ça marche
              </p>
              {[
                { step: '1', text: 'Ouvrez la page et appuyez sur "Démarrer la traduction"' },
                { step: '2', text: 'Approchez votre téléphone ou tablette du haut-parleur de la mosquée' },
                { step: '3', text: 'L\'arabe est reconnu automatiquement et traduit en français en direct' },
                { step: '4', text: 'Téléchargez la transcription complète à la fin du sermon' },
              ].map((item) => (
                <div key={item.step} className="flex items-start gap-3">
                  <span
                    className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
                    style={{ background: 'rgba(46,158,140,0.12)', color: 'var(--accent)' }}
                  >
                    {item.step}
                  </span>
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{item.text}</p>
                </div>
              ))}
            </div>

            <p className="text-[10px] text-center px-4" style={{ color: 'var(--text-muted)' }}>
              Utilise la reconnaissance vocale de votre navigateur (Chrome/Edge recommandé) + Mimo IA pour la traduction
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
