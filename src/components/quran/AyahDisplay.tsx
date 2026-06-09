'use client';

import { memo, useState, useRef, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Play, Pause, Bookmark, BookmarkCheck, CheckCircle2, Circle, Share2, BookOpen, Loader2, Languages, X, Sparkles, Mic2, Volume2, Square } from 'lucide-react';
import { SURAH_LIST, getVerseWords, type VerseWord } from '@/lib/api/quranApi';
import { generateTafsirFr, generateSpeech } from '@/lib/ai/mimo';
import TajwidDisplay from './TajwidDisplay';
import RecitationChecker from './RecitationChecker';

interface AyahDisplayProps {
  surah: number;
  ayah: number;
  arabic: string;
  tajwid?: string;
  transliteration: string;
  translation: string;
  sourceTafsir?: string;
  tafsirSourceLabel?: string;
  audioUrl?: string;
  isBookmarked?: boolean;
  isMemorized?: boolean;
  onBookmark?: (surah: number, ayah: number) => void;
  onMemorize?: (surah: number, ayah: number) => void;
  isPlaying?: boolean;
  playProgress?: number;
  onPlay?: (ayahNum: number) => void;
  arabicFontSize?: number;
  showTransliteration?: boolean;
  ayahRef?: (el: HTMLDivElement | null) => void;
  translationFontSize?: number;
  tajwidEnabled?: boolean;
}

function AyahDisplay({
  surah,
  ayah,
  arabic,
  tajwid = '',
  transliteration,
  translation,
  audioUrl,
  isBookmarked = false,
  isMemorized = false,
  onBookmark,
  onMemorize,
  isPlaying = false,
  playProgress,
  onPlay,
  arabicFontSize = 1.5,
  showTransliteration = true,
  ayahRef,
  translationFontSize = 0.875,
  tajwidEnabled = false,
}: AyahDisplayProps) {
  const [localPlaying, setLocalPlaying] = useState(false);
  const audioRefEl = useRef<HTMLAudioElement | null>(null);
  const [showTafsirModal, setShowTafsirModal] = useState(false);
  const [frTafsirText, setFrTafsirText] = useState<string | null>(null);
  const [tafsirLoading, setTafsirLoading] = useState(false);
  const [showWordByWordModal, setShowWordByWordModal] = useState(false);
  const [verseWords, setVerseWords] = useState<VerseWord[] | null>(null);
  const [wordsLoading, setWordsLoading] = useState(false);
  const [showRecitationChecker, setShowRecitationChecker] = useState(false);
  const [tafsirTtsPlaying, setTafsirTtsPlaying] = useState(false);
  const [tafsirTtsLoading, setTafsirTtsLoading] = useState(false);
  const tafsirAudioRef = useRef<HTMLAudioElement | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setMounted(true); }, []);

  const playing = isPlaying || localPlaying;

  // Word-by-word highlighting
  const arabicWords = arabic.split(' ');
  const activeWordIdx =
    isPlaying && playProgress !== undefined && playProgress > 0
      ? Math.min(
          Math.floor((playProgress / 100) * arabicWords.length),
          arabicWords.length - 1,
        )
      : -1;

  const handlePlay = () => {
    if (onPlay) {
      onPlay(ayah);
      return;
    }
    if (!audioUrl) return;
    if (audioRefEl.current) {
      if (localPlaying) {
        audioRefEl.current.pause();
        setLocalPlaying(false);
      } else {
        audioRefEl.current.play();
        setLocalPlaying(true);
      }
    } else {
      audioRefEl.current = new Audio(audioUrl);
      audioRefEl.current.play();
      setLocalPlaying(true);
      audioRefEl.current.onended = () => setLocalPlaying(false);
    }
  };

  const handleShare = async () => {
    const surahInfo = SURAH_LIST[surah - 1];
    const text = `${arabic}\n\n${translation}\n\n— ${surahInfo?.name || `Sourate ${surah}`}, Verset ${ayah}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `${surahInfo?.name} - Verset ${ayah}`, text });
      } catch {
        // user cancelled
      }
    } else {
      await navigator.clipboard.writeText(text);
    }
  };

  const handleTafsir = useCallback(async () => {
    setShowTafsirModal(true);
    if (frTafsirText !== null) return;
    setTafsirLoading(true);
    try {
      const text = await generateTafsirFr(surah, ayah, arabic, translation);
      setFrTafsirText(text || 'Explication non disponible pour ce verset.');
    } catch {
      setFrTafsirText('Impossible de générer l\'explication. Vérifiez votre connexion.');
    }
    setTafsirLoading(false);
  }, [frTafsirText, surah, ayah, arabic, translation]);

  const handleTafsirListen = useCallback(async () => {
    if (!frTafsirText) return;
    if (tafsirTtsPlaying) {
      tafsirAudioRef.current?.pause();
      setTafsirTtsPlaying(false);
      return;
    }
    setTafsirTtsLoading(true);
    try {
      const blob = await generateSpeech(frTafsirText, 'onyx', 1.0);
      const url = URL.createObjectURL(blob);
      if (tafsirAudioRef.current) {
        tafsirAudioRef.current.pause();
        URL.revokeObjectURL(tafsirAudioRef.current.src);
      }
      const audio = new Audio(url);
      tafsirAudioRef.current = audio;
      audio.onended = () => { setTafsirTtsPlaying(false); URL.revokeObjectURL(url); };
      audio.play();
      setTafsirTtsPlaying(true);
    } catch {
      setTafsirTtsPlaying(false);
    } finally {
      setTafsirTtsLoading(false);
    }
  }, [frTafsirText, tafsirTtsPlaying]);

  const handleWordByWord = useCallback(async () => {
    setShowWordByWordModal(true);
    if (verseWords !== null) return;
    setWordsLoading(true);
    try {
      const words = await getVerseWords(surah, ayah);
      setVerseWords(words);
    } catch {
      setVerseWords([]);
    }
    setWordsLoading(false);
  }, [verseWords, surah, ayah]);

  return (
    <motion.div
      ref={ayahRef}
      data-ayah={ayah}
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -40px 0px' }}
      transition={{ duration: 0.25 }}
      className="rounded-2xl p-4 space-y-3"
      style={{
        background: isPlaying
          ? 'linear-gradient(135deg, rgba(212,173,74,0.08) 0%, rgba(46,158,140,0.06) 100%)'
          : 'var(--bg-card)',
        border: isPlaying
          ? '1.5px solid rgba(212,173,74,0.4)'
          : '1px solid var(--border-subtle)',
        boxShadow: isPlaying ? '0 0 18px rgba(212,173,74,0.12)' : 'none',
        transition: 'background 0.3s, border 0.3s, box-shadow 0.3s',
      }}
    >
      {/* Ayah number + actions row */}
      <div className="flex items-center justify-between">
        <div
          className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
          style={{
            background: isPlaying
              ? 'linear-gradient(135deg, rgba(212,173,74,0.35), rgba(212,173,74,0.15))'
              : 'linear-gradient(135deg, rgba(212,173,74,0.2), rgba(212,173,74,0.08))',
            border: isPlaying
              ? '1.5px solid rgba(212,173,74,0.5)'
              : '1px solid rgba(212,173,74,0.25)',
            color: '#d4ad4a',
          }}
        >
          {ayah}
        </div>
        <div className="flex items-center gap-1.5">
          {audioUrl && (
            <button
              onClick={handlePlay}
              className="p-2 rounded-xl transition-colors"
              style={{
                background: playing ? 'rgba(46,158,140,0.15)' : 'var(--bg-elevated)',
                color: playing ? 'var(--accent)' : 'var(--text-muted)',
                cursor: 'pointer',
              }}
              title={playing ? 'Pause' : 'Écouter'}
            >
              <AnimatePresence mode="wait">
                <motion.span
                  key={playing ? 'pause' : 'play'}
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.8, opacity: 0 }}
                  transition={{ duration: 0.15 }}
                >
                  {playing ? <Pause size={14} /> : <Play size={14} />}
                </motion.span>
              </AnimatePresence>
            </button>
          )}
          <button
            onClick={() => onBookmark?.(surah, ayah)}
            className="p-2 rounded-xl transition-colors"
            style={{
              background: isBookmarked ? 'rgba(212,173,74,0.15)' : 'var(--bg-elevated)',
              color: isBookmarked ? '#d4ad4a' : 'var(--text-muted)',
              cursor: 'pointer',
            }}
            title={isBookmarked ? 'Retirer des favoris' : 'Ajouter aux favoris'}
          >
            {isBookmarked ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
          </button>
          <button
            onClick={() => onMemorize?.(surah, ayah)}
            className="p-2 rounded-xl transition-colors"
            style={{
              background: isMemorized ? 'rgba(58,170,96,0.15)' : 'var(--bg-elevated)',
              color: isMemorized ? '#3aaa60' : 'var(--text-muted)',
              cursor: 'pointer',
            }}
            title={isMemorized ? 'Verset mémorisé' : 'Marquer comme mémorisé'}
          >
            {isMemorized ? <CheckCircle2 size={14} /> : <Circle size={14} />}
          </button>
          <button
            onClick={handleShare}
            className="p-2 rounded-xl transition-colors"
            style={{
              background: 'var(--bg-elevated)',
              color: 'var(--text-muted)',
              cursor: 'pointer',
            }}
            title="Partager"
          >
            <Share2 size={14} />
          </button>
          <button
            onClick={handleTafsir}
            className="p-2 rounded-xl transition-colors"
            style={{
              background: showTafsirModal ? 'rgba(46,158,140,0.15)' : 'var(--bg-elevated)',
              color: showTafsirModal ? 'var(--accent)' : 'var(--text-muted)',
              cursor: 'pointer',
            }}
            title="Explication IA (français)"
          >
            <BookOpen size={14} />
          </button>
          <button
            onClick={handleWordByWord}
            className="p-2 rounded-xl transition-colors"
            style={{
              background: showWordByWordModal ? 'rgba(46,158,140,0.15)' : 'var(--bg-elevated)',
              color: showWordByWordModal ? 'var(--accent)' : 'var(--text-muted)',
              cursor: 'pointer',
            }}
            title="Mot à mot"
          >
            <Languages size={14} />
          </button>
          <button
            onClick={() => setShowRecitationChecker(true)}
            className="p-2 rounded-xl transition-colors"
            style={{
              background: 'var(--bg-elevated)',
              color: 'var(--text-muted)',
              cursor: 'pointer',
            }}
            title="Vérifier ma récitation"
          >
            <Mic2 size={14} />
          </button>
        </div>
      </div>

      {/* Arabic text — tajwid mode or word-by-word highlighting when playing */}
      {tajwidEnabled && activeWordIdx < 0 ? (
        <TajwidDisplay text={tajwid || arabic} fontSize={arabicFontSize} enabled={Boolean(tajwid)} />
      ) : (
        <p
          className="font-arabic leading-loose text-right"
          style={{
            color: 'var(--text-primary)',
            direction: 'rtl',
            lineHeight: '2.4',
            fontSize: `${arabicFontSize}rem`,
          }}
        >
          {activeWordIdx >= 0
            ? arabicWords.map((word, idx) => (
                <span
                  key={idx}
                  style={{
                    color: idx === activeWordIdx ? '#d4ad4a' : idx < activeWordIdx ? 'var(--text-muted)' : 'var(--text-primary)',
                    transition: 'color 0.2s',
                    display: 'inline-block',
                    marginRight: idx < arabicWords.length - 1 ? '0.25em' : 0,
                    background: idx === activeWordIdx ? 'rgba(212,173,74,0.12)' : 'transparent',
                    borderRadius: '4px',
                    padding: idx === activeWordIdx ? '0 2px' : '0',
                  }}
                >
                  {word}
                </span>
              ))
            : arabic}
        </p>
      )}

      {/* Transliteration */}
      {showTransliteration && transliteration && (
        <p className="text-sm italic leading-relaxed" style={{ color: 'var(--accent)' }}>
          {transliteration}
        </p>
      )}

      {/* Translation */}
      {translation && (
        <p className="leading-relaxed" style={{ color: 'var(--text-secondary)', fontSize: `${translationFontSize}rem` }}>
          {translation}
        </p>
      )}


      {/* Tafsir bottom-sheet modal */}
      {mounted && showTafsirModal && createPortal(
        <AnimatePresence>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[200] flex items-end justify-center"
            style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}
            onClick={() => setShowTafsirModal(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
              className="w-full max-w-lg rounded-t-3xl overflow-hidden"
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                borderBottom: 'none',
                maxHeight: '75dvh',
                display: 'flex',
                flexDirection: 'column',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Handle */}
              <div className="flex justify-center pt-3 pb-1 flex-shrink-0">
                <div className="w-10 h-1 rounded-full" style={{ background: 'var(--border-light)' }} />
              </div>

              {/* Header */}
              <div className="flex items-center gap-2 px-5 py-3 flex-shrink-0" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <div className="p-1.5 rounded-lg" style={{ background: 'rgba(46,158,140,0.12)' }}>
                  <Sparkles size={14} style={{ color: 'var(--accent)' }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Explication du verset
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Sourate {surah} — Verset {ayah}
                  </p>
                </div>
                <button
                  onClick={() => setShowTafsirModal(false)}
                  className="p-1.5 rounded-lg"
                  style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={14} />
                </button>
              </div>

              {/* Arabic verse */}
              <div className="px-5 py-3 flex-shrink-0" style={{ borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-elevated)' }}>
                <p
                  className="font-arabic text-right leading-loose"
                  style={{ color: 'var(--text-primary)', direction: 'rtl', fontSize: '1.1rem', lineHeight: '2' }}
                >
                  {arabic}
                </p>
                {translation && (
                  <p className="text-xs mt-1 leading-relaxed italic" style={{ color: 'var(--text-muted)' }}>
                    {translation}
                  </p>
                )}
              </div>

              {/* Content */}
              <div className="flex-1 overflow-y-auto px-5 py-4">
                {tafsirLoading ? (
                  <div className="flex flex-col items-center justify-center gap-3 py-8">
                    <div className="relative">
                      <Loader2 size={24} className="animate-spin" style={{ color: 'var(--accent)' }} />
                    </div>
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Mimo génère l'explication en français…</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)', lineHeight: '1.75' }}>
                      {frTafsirText}
                    </p>
                    <div className="flex items-center justify-between pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                      <div className="flex items-center gap-1.5">
                        <Sparkles size={10} style={{ color: 'var(--accent)' }} />
                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          Généré par Mimo IA · basé sur les tafsirs reconnus
                        </p>
                      </div>
                      {frTafsirText && (
                        <button
                          onClick={handleTafsirListen}
                          disabled={tafsirTtsLoading}
                          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer"
                          style={{
                            background: tafsirTtsPlaying ? 'rgba(46,158,140,0.15)' : 'var(--bg-elevated)',
                            color: tafsirTtsPlaying ? 'var(--accent)' : 'var(--text-muted)',
                            border: '1px solid var(--border-subtle)',
                          }}
                        >
                          {tafsirTtsLoading ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : tafsirTtsPlaying ? (
                            <Square size={11} />
                          ) : (
                            <Volume2 size={11} />
                          )}
                          {tafsirTtsPlaying ? 'Arrêter' : 'Écouter'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Safe area spacer */}
              <div className="h-safe-bottom flex-shrink-0" style={{ paddingBottom: 'env(safe-area-inset-bottom, 12px)' }} />
            </motion.div>
          </motion.div>
        </AnimatePresence>,
        document.body,
      )}

      {/* Mot à mot — bottom-sheet modal */}
      {mounted && showWordByWordModal && createPortal(
        <AnimatePresence>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[200] flex items-end justify-center"
            style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}
            onClick={() => setShowWordByWordModal(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
              className="w-full max-w-lg rounded-t-3xl overflow-hidden"
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                borderBottom: 'none',
                maxHeight: '80dvh',
                display: 'flex',
                flexDirection: 'column',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Handle */}
              <div className="flex justify-center pt-3 pb-1 flex-shrink-0">
                <div className="w-10 h-1 rounded-full" style={{ background: 'var(--border-light)' }} />
              </div>

              {/* Header */}
              <div className="flex items-center gap-2 px-5 py-3 flex-shrink-0" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <div className="p-1.5 rounded-lg" style={{ background: 'rgba(46,158,140,0.12)' }}>
                  <Languages size={14} style={{ color: 'var(--accent)' }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Mot à mot</p>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Sourate {surah} — Verset {ayah} · Source : Quran.com
                  </p>
                </div>
                <button
                  onClick={() => setShowWordByWordModal(false)}
                  className="p-1.5 rounded-lg"
                  style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={14} />
                </button>
              </div>

              {/* Arabic full verse */}
              <div className="px-5 py-3 flex-shrink-0" style={{ borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-elevated)' }}>
                <p className="font-arabic text-right leading-loose" style={{ color: 'var(--text-primary)', direction: 'rtl', fontSize: '1.1rem', lineHeight: '2' }}>
                  {arabic}
                </p>
              </div>

              {/* Content */}
              <div className="flex-1 overflow-y-auto px-4 py-4">
                {wordsLoading ? (
                  <div className="flex flex-col items-center justify-center gap-3 py-8">
                    <Loader2 size={24} className="animate-spin" style={{ color: 'var(--accent)' }} />
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Chargement depuis Quran.com…</p>
                  </div>
                ) : verseWords && verseWords.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2">
                    {verseWords.map((word, i) => (
                      <div
                        key={i}
                        className="rounded-xl p-3 flex flex-col items-center gap-1 text-center"
                        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                      >
                        <span className="font-arabic text-xl leading-loose" style={{ color: 'var(--text-primary)', direction: 'rtl' }}>
                          {word.arabic}
                        </span>
                        <span className="text-[11px] italic" style={{ color: 'var(--accent)' }}>
                          {word.transliteration}
                        </span>
                        <span className="text-[11px] font-medium leading-tight" style={{ color: 'var(--text-secondary)' }}>
                          {word.translation}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-center py-8" style={{ color: 'var(--text-muted)' }}>
                    Données mot-à-mot non disponibles pour ce verset.
                  </p>
                )}
              </div>

              <div className="flex-shrink-0" style={{ paddingBottom: 'env(safe-area-inset-bottom, 12px)' }} />
            </motion.div>
          </motion.div>
        </AnimatePresence>,
        document.body,
      )}

      {/* Récitation checker */}
      {mounted && showRecitationChecker && (
        <RecitationChecker
          surah={surah}
          ayah={ayah}
          arabic={arabic}
          surahName={SURAH_LIST[surah - 1]?.name ?? `Sourate ${surah}`}
          onClose={() => setShowRecitationChecker(false)}
        />
      )}
    </motion.div>
  );
}

export default memo(AyahDisplay);
