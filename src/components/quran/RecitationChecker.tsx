'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Mic2, CheckCircle2, AlertCircle, RotateCcw, Mic, Square, Loader2 } from 'lucide-react';
import { checkRecitationFromText, transcribeAudio, type RecitationCheckResult } from '@/lib/ai/mimo';
import { useWebSpeech } from '@/hooks/useWebSpeech';

interface RecitationCheckerProps {
  surah: number;
  ayah: number;
  arabic: string;
  surahName: string;
  onClose: () => void;
}

const STATUS_COLOR = {
  correct: '#3aaa60',
  error: '#ef4444',
  missing: '#d4ad4a',
  extra: '#60a5fa',
} as const;

export default function RecitationChecker({ surah, ayah, arabic, surahName, onClose }: RecitationCheckerProps) {
  const [mounted, setMounted] = useState(false);
  const [result, setResult] = useState<RecitationCheckResult | null>(null);
  const [error, setError] = useState('');
  const [analyzing, setAnalyzing] = useState(false);

  // Recording state (MediaRecorder — works in all browsers)
  const [recording, setRecording] = useState(false);
  const [duration, setDuration] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Live preview via Web Speech API (Chrome/Edge/Safari only — optional)
  const [liveText, setLiveText] = useState('');
  const { listening: speechListening, start: speechStart, stop: speechStop, isSupported: speechSupported } = useWebSpeech({
    lang: 'ar-SA',
    continuous: true,
    interimResults: true,
    onInterim: setLiveText,
    onFinal: (t) => setLiveText((prev) => (prev ? `${prev} ${t}` : t)),
    onError: () => {},
  });

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  const startRecording = useCallback(async () => {
    setError('');
    setLiveText('');
    chunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = rec;
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      rec.start(100);
      setRecording(true);
      setDuration(0);
      timerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
      if (speechSupported) speechStart();
    } catch {
      setError('Impossible d\'accéder au microphone. Vérifiez les permissions.');
    }
  }, [speechSupported, speechStart]);

  const stopRecording = useCallback(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    speechStop();
    setRecording(false);

    const rec = recorderRef.current;
    if (!rec) return;
    rec.onstop = async () => {
      rec.stream?.getTracks().forEach((t) => t.stop());
      const mimeType = rec.mimeType || 'audio/webm';
      const blob = new Blob(chunksRef.current, { type: mimeType });
      if (blob.size < 1000) {
        setError('Enregistrement trop court. Veuillez réciter le verset complet.');
        return;
      }
      await analyzeRecitation(blob);
    };
    rec.stop();
  }, [speechStop]); // eslint-disable-line react-hooks/exhaustive-deps

  const analyzeRecitation = async (audioBlob: Blob) => {
    setAnalyzing(true);
    setError('');
    try {
      // Step 1: ASR via Groq Whisper (works on all browsers including Firefox)
      const transcribed = await transcribeAudio(
        audioBlob,
        'ar',
        `Sourate ${surah}, Verset ${ayah}: ${arabic}`,
      );
      if (!transcribed.trim()) {
        setError('Aucun audio détecté. Parlez plus distinctement et vérifiez votre micro.');
        return;
      }
      // Step 2: Deterministic comparison + Mimo feedback
      const res = await checkRecitationFromText(transcribed, arabic, surah, ayah);
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur lors de la vérification.');
    } finally {
      setAnalyzing(false);
    }
  };

  const reset = () => {
    setResult(null);
    setError('');
    setLiveText('');
    setDuration(0);
  };

  const scoreColor = result
    ? result.score >= 80 ? '#3aaa60' : result.score >= 50 ? '#d4ad4a' : '#ef4444'
    : 'var(--accent)';

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[200] flex items-end justify-center"
        style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}
        onClick={onClose}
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
            maxHeight: '88dvh',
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
              <Mic2 size={14} style={{ color: 'var(--accent)' }} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Vérification de récitation</p>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{surahName} — Verset {ayah}</p>
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg cursor-pointer" style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
              <X size={14} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">

            {/* ─── Résultats ─── */}
            {result ? (
              <div className="space-y-4">
                {/* Score */}
                <div className="rounded-xl p-4 text-center" style={{ background: 'var(--bg-elevated)' }}>
                  <motion.div
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                    className="text-5xl font-bold mb-1"
                    style={{ color: scoreColor }}
                  >
                    {result.score}<span className="text-2xl">%</span>
                  </motion.div>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {result.score >= 80 ? '🌟 Excellente récitation !' : result.score >= 50 ? '📖 Continue à pratiquer' : '🔄 Révise et réessaie'}
                  </p>
                </div>

                {/* ─── Texte annoté inline — erreurs visibles directement sur l'arabe ─── */}
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide mb-2" style={{ color: 'var(--text-muted)' }}>
                    Analyse mot à mot
                  </p>
                  <div
                    className="rounded-xl p-4"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                  >
                    <div
                      className="flex flex-wrap gap-y-3 gap-x-2 justify-end"
                      style={{ direction: 'rtl' }}
                    >
                      {result.words.map((w, i) => (
                        <motion.div
                          key={i}
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ delay: i * 0.04 }}
                          className="flex flex-col items-center gap-0.5"
                        >
                          <span
                            className="font-arabic text-xl leading-loose px-1.5 py-0.5 rounded-lg"
                            style={{
                              color: STATUS_COLOR[w.status],
                              background: `${STATUS_COLOR[w.status]}18`,
                              border: `1.5px solid ${STATUS_COLOR[w.status]}40`,
                              textDecoration: w.status === 'error' ? 'underline wavy' : 'none',
                              textDecorationColor: STATUS_COLOR[w.status],
                            }}
                          >
                            {w.arabic}
                          </span>
                          {w.status !== 'correct' && (
                            <span
                              className="text-[9px] font-bold"
                              style={{ color: STATUS_COLOR[w.status] }}
                            >
                              {w.status === 'error' ? '✗ erreur' : w.status === 'missing' ? '? manquant' : '+'}
                            </span>
                          )}
                        </motion.div>
                      ))}
                    </div>
                  </div>

                  {/* Légende */}
                  <div className="flex items-center gap-4 mt-2 flex-wrap">
                    {([['correct', '✓ Correct'], ['error', '✗ Erreur'], ['missing', '? Manquant']] as const).map(([s, lbl]) => (
                      <span key={s} className="flex items-center gap-1.5 text-[10px]">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: STATUS_COLOR[s] }} />
                        <span style={{ color: 'var(--text-muted)' }}>{lbl}</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Feedback IA */}
                <div className="rounded-xl p-4" style={{ background: 'rgba(46,158,140,0.06)', border: '1px solid rgba(46,158,140,0.15)' }}>
                  <div className="flex items-center gap-1.5 mb-2">
                    <CheckCircle2 size={13} style={{ color: 'var(--accent)' }} />
                    <span className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>Conseil du professeur</span>
                  </div>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{result.feedback}</p>
                </div>

                {/* Ce que Mimo a entendu */}
                {result.transcribed && (
                  <div className="rounded-xl p-3" style={{ background: 'var(--bg-elevated)' }}>
                    <p className="text-[10px] font-medium mb-1.5" style={{ color: 'var(--text-muted)' }}>Ce que Groq Whisper a transcrit</p>
                    <p className="text-base font-arabic text-right leading-loose" style={{ color: 'var(--text-secondary)', direction: 'rtl' }}>
                      {result.transcribed}
                    </p>
                  </div>
                )}

                {/* Réessayer */}
                <button
                  onClick={reset}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-medium cursor-pointer transition-colors"
                  style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
                >
                  <RotateCcw size={14} /> Réessayer
                </button>
              </div>

            ) : analyzing ? (
              /* ─── Analyse en cours ─── */
              <div className="flex flex-col items-center justify-center gap-4 py-10">
                <div className="relative">
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ repeat: Infinity, duration: 1.5, ease: 'linear' }}
                    className="w-12 h-12 rounded-full border-2"
                    style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
                  />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <Mic2 size={16} style={{ color: 'var(--accent)' }} />
                  </div>
                </div>
                <div className="text-center space-y-1">
                  <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Groq Whisper analyse la récitation…</p>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Transcription puis comparaison mot à mot</p>
                </div>
              </div>

            ) : (
              /* ─── Enregistrement ─── */
              <>
                {/* Texte de référence */}
                <div className="rounded-xl p-4" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
                  <p className="text-[10px] font-semibold uppercase tracking-wide mb-2" style={{ color: 'var(--text-muted)' }}>Texte de référence</p>
                  <p className="font-arabic text-right leading-loose text-2xl" style={{ color: 'var(--text-primary)', direction: 'rtl', lineHeight: '2.4' }}>
                    {arabic}
                  </p>
                </div>

                {/* Zone enregistrement */}
                <div className="rounded-xl p-5 text-center space-y-4" style={{ background: 'rgba(46,158,140,0.06)', border: `2px dashed ${recording ? 'rgba(239,68,68,0.4)' : 'rgba(46,158,140,0.3)'}` }}>
                  <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {recording ? 'Récitation en cours…' : 'Récitez le verset ci-dessus'}
                  </p>

                  {/* Bouton mic */}
                  <div className="flex justify-center">
                    <motion.button
                      onClick={recording ? stopRecording : startRecording}
                      whileTap={{ scale: 0.9 }}
                      className="relative p-5 rounded-full cursor-pointer transition-all"
                      style={{
                        background: recording ? 'rgba(239,68,68,0.15)' : 'linear-gradient(135deg, rgba(46,158,140,0.15), rgba(46,158,140,0.08))',
                        border: recording ? '2px solid rgba(239,68,68,0.5)' : '2px solid rgba(46,158,140,0.3)',
                        color: recording ? '#ef4444' : 'var(--accent)',
                      }}
                    >
                      {recording && (
                        <motion.span
                          className="absolute inset-0 rounded-full"
                          style={{ border: '2px solid rgba(239,68,68,0.3)' }}
                          animate={{ scale: [1, 1.5, 1], opacity: [1, 0, 1] }}
                          transition={{ repeat: Infinity, duration: 1.5 }}
                        />
                      )}
                      {recording ? <Square size={22} /> : <Mic size={22} />}
                    </motion.button>
                  </div>

                  {/* Timer + live preview */}
                  {recording && (
                    <div className="space-y-2">
                      <p className="text-sm font-mono font-bold" style={{ color: '#ef4444' }}>
                        ● {fmt(duration)}
                      </p>
                      {speechSupported && speechListening && liveText && (
                        <div className="rounded-lg p-2 text-right" style={{ background: 'var(--bg-elevated)', direction: 'rtl' }}>
                          <p className="font-arabic text-sm" style={{ color: 'var(--text-secondary)' }}>{liveText}</p>
                        </div>
                      )}
                    </div>
                  )}

                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {recording
                      ? 'Appuyez sur ■ pour arrêter et analyser'
                      : 'Appuyez sur le micro · fonctionne sur tous les navigateurs'}
                  </p>
                </div>

                {/* Erreur */}
                {error && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl p-3 flex items-start gap-2"
                    style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)' }}
                  >
                    <AlertCircle size={14} style={{ color: '#ef4444', flexShrink: 0, marginTop: 2 }} />
                    <p className="text-sm" style={{ color: '#f87171' }}>{error}</p>
                  </motion.div>
                )}

                {/* Info navigateur */}
                <div className="rounded-xl p-3 flex items-start gap-2" style={{ background: 'rgba(96,165,250,0.06)', border: '1px solid rgba(96,165,250,0.15)' }}>
                  <Loader2 size={12} style={{ color: '#60a5fa', flexShrink: 0, marginTop: 2 }} />
                  <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    Fonctionne sur Chrome, Firefox, Edge et Safari.
                    {speechSupported ? ' ✓ Aperçu en direct activé.' : ''}
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="flex-shrink-0" style={{ paddingBottom: 'env(safe-area-inset-bottom, 12px)' }} />
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}
