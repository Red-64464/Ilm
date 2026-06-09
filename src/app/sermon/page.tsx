'use client';

import { useState, useCallback, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Radio, Languages, Trash2, Download, AlertCircle, Volume2, Mic, Square, Wifi } from 'lucide-react';
import PageHeader from '@/components/layout/PageHeader';
import { translateArabicToFrench, generateSpeech, transcribeAudio } from '@/lib/ai/mimo';
import AuthGuard from '@/components/layout/AuthGuard';
import { useWebSpeech } from '@/hooks/useWebSpeech';

interface SermonSegment {
  id: string;
  arabic: string;
  french: string;
  frenchRevealed: string;
  timestamp: Date;
  state: 'translating' | 'revealing' | 'done';
}

// Fallback Firefox : MediaRecorder par tranches de 5s
function useMediaRecorderFallback(onChunk: (blob: Blob) => void) {
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const activeRef = useRef(false);

  const start = useCallback(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';
    const rec = new MediaRecorder(stream, { mimeType });
    recRef.current = rec;
    activeRef.current = true;

    const flush = () => {
      if (!activeRef.current || chunksRef.current.length === 0) return;
      const blob = new Blob(chunksRef.current, { type: mimeType });
      chunksRef.current = [];
      if (blob.size > 2000) onChunk(blob);
    };

    rec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
    rec.onstop = flush;
    rec.start(200);

    // Flush every 5s (down from 20s for better real-time feel)
    intervalRef.current = setInterval(() => {
      if (!activeRef.current) return;
      rec.stop();
      const newRec = new MediaRecorder(stream, { mimeType });
      recRef.current = newRec;
      newRec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      newRec.onstop = flush;
      setTimeout(() => {
        if (!activeRef.current) return;
        chunksRef.current = [];
        newRec.start(200);
      }, 200);
    }, 5000);
  }, [onChunk]);

  const stop = useCallback(() => {
    activeRef.current = false;
    if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
    if (recRef.current?.state !== 'inactive') recRef.current?.stop();
    recRef.current?.stream?.getTracks().forEach((t) => t.stop());
  }, []);

  return { start, stop };
}

export default function SermonPage() {
  const [segments, setSegments] = useState<SermonSegment[]>([]);
  const [error, setError] = useState('');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [liveArabic, setLiveArabic] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => { audioRef.current?.pause(); }, []);

  /**
   * Reçoit une phrase arabe finale, crée un segment immédiatement en état
   * "translating", puis révèle les mots français un à un après traduction.
   */
  const handleFinalPhrase = useCallback((arabic: string) => {
    if (!arabic.trim()) return;
    setLiveArabic('');

    const id = `seg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    setSegments((prev) => [{
      id,
      arabic,
      french: '',
      frenchRevealed: '',
      timestamp: new Date(),
      state: 'translating' as const,
    }, ...prev]);

    translateArabicToFrench(arabic)
      .then((french) => {
        // Passer en mode révélation mot à mot
        setSegments((prev) => prev.map((s) =>
          s.id === id ? { ...s, french, state: 'revealing' as const } : s,
        ));

        const words = french.split(/\s+/).filter(Boolean);
        let i = 0;
        const reveal = () => {
          if (i >= words.length) {
            setSegments((prev) => prev.map((s) =>
              s.id === id ? { ...s, frenchRevealed: french, state: 'done' as const } : s,
            ));
            return;
          }
          const partial = words.slice(0, i + 1).join(' ');
          setSegments((prev) => prev.map((s) =>
            s.id === id ? { ...s, frenchRevealed: partial } : s,
          ));
          i++;
          setTimeout(reveal, 90);
        };
        reveal();
      })
      .catch(() => {
        setSegments((prev) => prev.map((s) =>
          s.id === id
            ? { ...s, french: '(traduction indisponible)', frenchRevealed: '(traduction indisponible)', state: 'done' as const }
            : s,
        ));
      });
  }, []);

  const { listening: speechListening, start: speechStart, stop: speechStop, isSupported: speechSupported } = useWebSpeech({
    lang: 'ar-SA',
    continuous: true,
    interimResults: true,
    onInterim: setLiveArabic,
    onFinal: handleFinalPhrase,
    onError: (err) => { if (!err.includes('aborted')) setError(err); },
  });

  const handleFallbackChunk = useCallback(async (blob: Blob) => {
    try {
      const arabic = await transcribeAudio(blob, 'ar');
      if (arabic.trim()) handleFinalPhrase(arabic);
    } catch { /* ignore */ }
  }, [handleFinalPhrase]);

  const { start: fallbackStart, stop: fallbackStop } = useMediaRecorderFallback(handleFallbackChunk);
  const [fallbackActive, setFallbackActive] = useState(false);
  const listening = speechSupported ? speechListening : fallbackActive;
  const isSupported = speechSupported || (typeof window !== 'undefined' && 'MediaRecorder' in window);

  const handleToggle = async () => {
    setError('');
    if (listening) {
      if (speechSupported) {
        speechStop();
      } else {
        fallbackStop();
        setFallbackActive(false);
      }
    } else {
      if (speechSupported) {
        speechStart();
      } else {
        try {
          await fallbackStart();
          setFallbackActive(true);
        } catch {
          setError('Impossible d\'accéder au microphone. Vérifiez les permissions.');
        }
      }
    }
  };

  const handleListen = useCallback(async (seg: SermonSegment) => {
    if (playingId === seg.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    try {
      setPlayingId(seg.id);
      const blob = await generateSpeech(seg.french, 'onyx', 1.0);
      const url = URL.createObjectURL(blob);
      if (audioRef.current) { audioRef.current.pause(); URL.revokeObjectURL(audioRef.current.src); }
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => { setPlayingId(null); URL.revokeObjectURL(url); };
      audio.play();
    } catch {
      setPlayingId(null);
    }
  }, [playingId]);

  const downloadTranscript = () => {
    const text = [...segments]
      .filter((s) => s.state === 'done')
      .reverse()
      .map((s) => `[${s.timestamp.toLocaleTimeString('fr-FR')}]\n🔵 Arabe :\n${s.arabic}\n\n🟢 Français :\n${s.french}`)
      .join('\n\n─────────────────────\n\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sermon_${new Date().toISOString().split('T')[0]}.txt`;
    a.click();
  };

  // Le segment le plus récent (pour l'afficher dans la zone live)
  const activeSegment = segments[0] && segments[0].state !== 'done' ? segments[0] : null;

  return (
    <AuthGuard>
      <div className="min-h-screen pb-24">
        <PageHeader
          title="Traducteur de Sermon"
          subtitle="Khutbah arabe → traduction mot par mot en direct"
          backButton
        />

        <div className="max-w-2xl mx-auto px-4 space-y-4">

          {/* ── Zone de contrôle + live ──────────────────────────────────── */}
          <div
            className="rounded-2xl p-5 space-y-4"
            style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}
          >
            {/* Header + bouton */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Languages size={16} style={{ color: 'var(--accent)' }} />
                <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Traduction en direct</span>
                {listening && (
                  <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full" style={{ background: 'rgba(58,170,96,0.12)', color: '#3aaa60' }}>
                    <Wifi size={10} className="animate-pulse" /> En direct
                  </span>
                )}
              </div>
              <motion.button
                onClick={handleToggle}
                disabled={!isSupported}
                whileTap={{ scale: 0.93 }}
                className="relative flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-40 transition-all"
                style={{
                  background: listening
                    ? 'linear-gradient(135deg, rgba(239,68,68,0.15), rgba(239,68,68,0.08))'
                    : 'linear-gradient(135deg, #1a7a6b, #12a393)',
                  color: listening ? '#ef4444' : '#fff',
                  border: listening ? '1.5px solid rgba(239,68,68,0.3)' : 'none',
                  boxShadow: listening ? 'none' : '0 4px 16px rgba(46,158,140,0.25)',
                }}
              >
                {listening && (
                  <motion.span
                    className="absolute inset-0 rounded-xl"
                    style={{ background: 'rgba(239,68,68,0.06)' }}
                    animate={{ opacity: [0.5, 1, 0.5] }}
                    transition={{ repeat: Infinity, duration: 1.5 }}
                  />
                )}
                {listening ? <Square size={14} /> : <Mic size={14} />}
                {listening ? 'Arrêter' : 'Démarrer'}
              </motion.button>
            </div>

            {/* Zone live : arabe en direct + traduction mot à mot */}
            <AnimatePresence>
              {listening && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  className="rounded-xl overflow-hidden"
                  style={{ border: '1px solid var(--border-subtle)' }}
                >
                  {/* Arabe — s'accumule mot par mot */}
                  <div className="px-4 pt-3 pb-2.5" style={{ background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border-subtle)' }}>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                        🎤 Arabe (accumulation en direct)
                      </span>
                      {/* Indicateur de pulsation */}
                      <span className="flex gap-0.5 items-end h-3">
                        {[0, 1, 2, 3].map((i) => (
                          <motion.span
                            key={i}
                            className="w-0.5 rounded-full"
                            style={{ background: '#3aaa60' }}
                            animate={{ height: ['4px', `${8 + i * 3}px`, '4px'] }}
                            transition={{ repeat: Infinity, duration: 0.6, delay: i * 0.12, ease: 'easeInOut' }}
                          />
                        ))}
                      </span>
                    </div>
                    <p
                      className="font-arabic text-xl leading-loose text-right min-h-[3rem]"
                      style={{ color: liveArabic ? 'var(--text-primary)' : 'var(--text-muted)', direction: 'rtl', lineHeight: '2.2' }}
                    >
                      {liveArabic || 'يُستمع إلى الخطبة…'}
                    </p>
                  </div>

                  {/* Français — révélation mot par mot de la phrase courante */}
                  <div className="px-4 py-3" style={{ background: 'rgba(46,158,140,0.04)' }}>
                    <span className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                      🇫🇷 Traduction (mot par mot)
                    </span>
                    <div className="mt-2 min-h-[2rem]">
                      {activeSegment?.state === 'translating' ? (
                        <div className="flex items-center gap-2">
                          <motion.div
                            animate={{ rotate: 360 }}
                            transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
                            className="w-3.5 h-3.5 rounded-full border-2 border-t-transparent"
                            style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
                          />
                          <span className="text-sm" style={{ color: 'var(--text-muted)' }}>Traduction en cours…</span>
                        </div>
                      ) : activeSegment?.state === 'revealing' ? (
                        <p className="text-base font-medium leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                          {activeSegment.frenchRevealed}
                          <motion.span
                            animate={{ opacity: [1, 0] }}
                            transition={{ repeat: Infinity, duration: 0.45 }}
                            style={{ display: 'inline-block', width: 2, height: '0.9em', background: 'var(--accent)', verticalAlign: 'text-bottom', marginLeft: 3, borderRadius: 1 }}
                          />
                        </p>
                      ) : (
                        <p className="text-sm" style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                          Attendez que l&apos;imam parle…
                        </p>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* État vide non-actif */}
            {!listening && segments.length === 0 && (
              <p className="text-xs text-center py-1" style={{ color: 'var(--text-muted)' }}>
                {!isSupported
                  ? 'Microphone non disponible sur cet appareil'
                  : 'Appuyez sur Démarrer puis approchez du haut-parleur'}
              </p>
            )}
          </div>

          {/* ── Erreur ────────────────────────────────────────────────────── */}
          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="rounded-xl p-3 flex items-start gap-2"
                style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)' }}
              >
                <AlertCircle size={14} style={{ color: '#ef4444', flexShrink: 0, marginTop: 1 }} />
                <p className="text-sm" style={{ color: '#f87171' }}>{error}</p>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Actions ────────────────────────────────────────────────────── */}
          {segments.length > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {segments.length} phrase{segments.length > 1 ? 's' : ''}
              </span>
              <div className="flex gap-2">
                <button
                  onClick={downloadTranscript}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs cursor-pointer transition-colors"
                  style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}
                >
                  <Download size={12} /> Télécharger
                </button>
                <button
                  onClick={() => setSegments([])}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs cursor-pointer transition-colors"
                  style={{ background: 'rgba(239,68,68,0.08)', color: '#f87171', border: '1px solid rgba(239,68,68,0.15)' }}
                >
                  <Trash2 size={12} /> Effacer
                </button>
              </div>
            </div>
          )}

          {/* ── Historique des segments ──────────────────────────────────── */}
          <div className="space-y-3">
            <AnimatePresence mode="popLayout">
              {segments.map((seg) => (
                <motion.div
                  key={seg.id}
                  initial={{ opacity: 0, y: -16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                  className="rounded-2xl overflow-hidden"
                  style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}
                >
                  {/* Arabe */}
                  <div className="px-4 pt-4 pb-3" style={{ borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-elevated)' }}>
                    <p className="text-[10px] font-medium mb-1.5" style={{ color: 'var(--text-muted)' }}>
                      🔵 Arabe · {seg.timestamp.toLocaleTimeString('fr-FR')}
                    </p>
                    <p className="font-arabic text-right leading-loose text-base" style={{ color: 'var(--text-primary)', direction: 'rtl', lineHeight: '2' }}>
                      {seg.arabic}
                    </p>
                  </div>

                  {/* Français */}
                  <div className="px-4 py-3">
                    <p className="text-[10px] font-medium mb-1.5" style={{ color: 'var(--text-muted)' }}>🟢 Traduction française</p>
                    {seg.state === 'translating' ? (
                      <div className="flex items-center gap-2 py-1">
                        <motion.div
                          animate={{ rotate: 360 }}
                          transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
                          className="w-3 h-3 rounded-full border border-current border-t-transparent"
                          style={{ color: 'var(--accent)' }}
                        />
                        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Traduction en cours…</span>
                      </div>
                    ) : (
                      <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)', lineHeight: '1.7' }}>
                        {seg.frenchRevealed || <span style={{ color: 'var(--text-muted)' }}>— aucune traduction —</span>}
                        {seg.state === 'revealing' && seg.frenchRevealed !== seg.french && (
                          <motion.span
                            animate={{ opacity: [1, 0] }}
                            transition={{ repeat: Infinity, duration: 0.45 }}
                            style={{ display: 'inline-block', width: 2, height: '0.85em', background: 'var(--accent)', verticalAlign: 'text-bottom', marginLeft: 3, borderRadius: 1 }}
                          />
                        )}
                      </p>
                    )}
                  </div>

                  {/* TTS */}
                  {seg.state === 'done' && seg.french && (
                    <div className="px-4 pb-3">
                      <button
                        onClick={() => handleListen(seg)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] cursor-pointer transition-colors"
                        style={{
                          background: playingId === seg.id ? 'rgba(46,158,140,0.15)' : 'var(--bg-elevated)',
                          color: playingId === seg.id ? 'var(--accent)' : 'var(--text-muted)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <Volume2 size={11} />
                        {playingId === seg.id ? 'En cours…' : 'Écouter (TTS)'}
                      </button>
                    </div>
                  )}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>

          {/* ── État vide ──────────────────────────────────────────────────── */}
          {segments.length === 0 && !listening && (
            <div className="text-center py-12">
              <Radio size={32} className="mx-auto mb-3" style={{ color: 'var(--text-muted)', opacity: 0.4 }} />
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                Appuyez sur &ldquo;Démarrer&rdquo; puis approchez votre appareil du haut-parleur
              </p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-muted)', opacity: 0.6 }}>
                Les mots arabes s&apos;accumulent et la traduction apparaît mot par mot
              </p>
            </div>
          )}
        </div>
      </div>
    </AuthGuard>
  );
}
