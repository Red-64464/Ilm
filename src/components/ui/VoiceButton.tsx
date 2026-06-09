'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { Mic, Square, Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface VoiceButtonProps {
  onResult: (blob: Blob, durationSec: number) => void | Promise<void>;
  disabled?: boolean;
  size?: 'sm' | 'md';
  label?: string;
  className?: string;
}

export default function VoiceButton({
  onResult,
  disabled = false,
  size = 'md',
  label,
  className = '',
}: VoiceButtonProps) {
  const [state, setState] = useState<'idle' | 'recording' | 'processing'>('idle');
  const [duration, setDuration] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  const start = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const rec = new MediaRecorder(stream, { mimeType });
      recorderRef.current = rec;
      chunksRef.current = [];
      setDuration(0);

      rec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        setState('processing');
        try { await onResult(blob, duration); } finally { setState('idle'); }
      };

      rec.start(100);
      setState('recording');
      timerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
    } catch {
      alert('Impossible d\'accéder au microphone. Vérifiez les permissions.');
    }
  }, [onResult, duration]);

  const stop = useCallback(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    recorderRef.current?.stop();
    setState('recording'); // will become processing in onstop
  }, []);

  const iconSize = size === 'sm' ? 14 : 18;
  const btnSize = size === 'sm' ? 'p-2' : 'p-3';
  const isRecording = state === 'recording';
  const isProcessing = state === 'processing';

  const formatDur = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  return (
    <div className={`inline-flex items-center gap-2 ${className}`}>
      <motion.button
        type="button"
        onClick={isRecording ? stop : start}
        disabled={disabled || isProcessing}
        whileTap={{ scale: 0.92 }}
        className={`relative ${btnSize} rounded-full transition-all cursor-pointer disabled:opacity-50`}
        style={{
          background: isRecording
            ? 'rgba(239,68,68,0.15)'
            : isProcessing
            ? 'rgba(46,158,140,0.1)'
            : 'var(--bg-elevated)',
          border: isRecording
            ? '1.5px solid rgba(239,68,68,0.4)'
            : '1px solid var(--border-subtle)',
          color: isRecording ? '#ef4444' : isProcessing ? 'var(--accent)' : 'var(--text-muted)',
        }}
        title={isRecording ? 'Arrêter l\'enregistrement' : label ?? 'Enregistrer'}
      >
        {isRecording && (
          <motion.span
            className="absolute inset-0 rounded-full"
            style={{ background: 'rgba(239,68,68,0.15)' }}
            animate={{ scale: [1, 1.4, 1] }}
            transition={{ repeat: Infinity, duration: 1.5 }}
          />
        )}
        <AnimatePresence mode="wait">
          {isProcessing ? (
            <motion.span key="spin" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Loader2 size={iconSize} className="animate-spin" />
            </motion.span>
          ) : isRecording ? (
            <motion.span key="stop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Square size={iconSize} />
            </motion.span>
          ) : (
            <motion.span key="mic" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Mic size={iconSize} />
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>

      <AnimatePresence>
        {isRecording && (
          <motion.span
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -4 }}
            className="text-xs font-mono tabular-nums"
            style={{ color: '#ef4444' }}
          >
            {formatDur(duration)}
          </motion.span>
        )}
        {isProcessing && (
          <motion.span
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -4 }}
            className="text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            Traitement…
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
