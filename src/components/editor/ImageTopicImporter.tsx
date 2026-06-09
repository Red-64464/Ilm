'use client';

import { useState, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Camera, Upload, X, Loader2, FileText, AlertCircle, CheckCircle2 } from 'lucide-react';
import { analyzeImageToTopic } from '@/lib/ai/mimo';

interface ImageTopicImporterProps {
  onImport: (title: string, blocks: { type: string; content: string; metadata?: Record<string, string> }[]) => void | Promise<void>;
  onClose: () => void;
}

const MAX_SIZE_MB = 10;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export default function ImageTopicImporter({ onImport, onClose }: ImageTopicImporterProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState('image/jpeg');
  const [base64, setBase64] = useState('');
  const [hint, setHint] = useState<'notes' | 'screenshot' | 'book' | 'auto'>('auto');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropRef = useRef<HTMLDivElement>(null);

  const processFile = useCallback((file: File) => {
    if (!ACCEPTED.includes(file.type)) {
      setError('Format non supporté. Utilisez JPG, PNG ou WebP.');
      return;
    }
    if (file.size > MAX_SIZE_MB * 1024 * 1024) {
      setError(`Image trop grande (max ${MAX_SIZE_MB}MB).`);
      return;
    }
    setError('');
    setMimeType(file.type);
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      // result is data:mime;base64,<data>
      const b64 = result.split(',')[1] ?? '';
      setBase64(b64);
      setPreview(result);
    };
    reader.readAsDataURL(file);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) processFile(file);
  }, [processFile]);

  const handleAnalyze = async () => {
    if (!base64) return;
    setLoading(true);
    setError('');
    try {
      const result = await analyzeImageToTopic(base64, mimeType, hint);
      setDone(true);
      await onImport(result.title, result.blocks);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur d\'analyse de l\'image.');
    } finally {
      setLoading(false);
    }
  };

  const hintOptions: { value: typeof hint; label: string; emoji: string }[] = [
    { value: 'auto', label: 'Automatique', emoji: '🔍' },
    { value: 'notes', label: 'Notes manuscrites', emoji: '✏️' },
    { value: 'screenshot', label: 'Screenshot / PDF', emoji: '📄' },
    { value: 'book', label: 'Page de livre', emoji: '📖' },
  ];

  return (
    <div className="space-y-4">
      {/* Zone de dépôt */}
      {!preview && (
        <div
          ref={dropRef}
          onDrop={handleDrop}
          onDragOver={(e) => e.preventDefault()}
          onClick={() => inputRef.current?.click()}
          className="rounded-2xl p-8 text-center cursor-pointer transition-all"
          style={{
            background: 'rgba(46,158,140,0.04)',
            border: '2px dashed rgba(46,158,140,0.3)',
          }}
        >
          <Camera size={32} className="mx-auto mb-3" style={{ color: 'var(--accent)', opacity: 0.7 }} />
          <p className="text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
            Glissez une image ou cliquez pour sélectionner
          </p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            JPG · PNG · WebP · max {MAX_SIZE_MB}MB
          </p>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED.join(',')}
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) processFile(f); }}
            capture="environment"
          />
        </div>
      )}

      {/* Prévisualisation */}
      {preview && !done && (
        <div className="space-y-3">
          <div className="relative rounded-xl overflow-hidden" style={{ maxHeight: '240px' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Aperçu" className="w-full object-contain" style={{ maxHeight: '240px' }} />
            <button
              onClick={() => { setPreview(null); setBase64(''); }}
              className="absolute top-2 right-2 p-1.5 rounded-lg cursor-pointer"
              style={{ background: 'rgba(0,0,0,0.6)', color: '#fff' }}
            >
              <X size={12} />
            </button>
          </div>

          {/* Type de contenu */}
          <div>
            <p className="text-xs font-medium mb-2" style={{ color: 'var(--text-muted)' }}>Type de contenu</p>
            <div className="grid grid-cols-2 gap-2">
              {hintOptions.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setHint(opt.value)}
                  className="px-3 py-2 rounded-xl text-xs font-medium cursor-pointer transition-all text-left"
                  style={{
                    background: hint === opt.value ? 'rgba(46,158,140,0.15)' : 'var(--bg-elevated)',
                    color: hint === opt.value ? 'var(--accent)' : 'var(--text-secondary)',
                    border: hint === opt.value ? '1px solid rgba(46,158,140,0.3)' : '1px solid var(--border-subtle)',
                  }}
                >
                  {opt.emoji} {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Analyser */}
          <button
            onClick={handleAnalyze}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-medium cursor-pointer transition-all disabled:opacity-60"
            style={{
              background: 'linear-gradient(135deg, #1a7a6b, #12a393)',
              color: '#fff',
            }}
          >
            {loading ? (
              <><Loader2 size={15} className="animate-spin" /> Mimo analyse l'image…</>
            ) : (
              <><FileText size={15} /> Créer le topic depuis cette image</>
            )}
          </button>
        </div>
      )}

      {/* Succès */}
      <AnimatePresence>
        {done && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="rounded-xl p-4 text-center space-y-2"
            style={{ background: 'rgba(58,170,96,0.08)', border: '1px solid rgba(58,170,96,0.2)' }}
          >
            <CheckCircle2 size={24} className="mx-auto" style={{ color: '#3aaa60' }} />
            <p className="text-sm font-medium" style={{ color: '#3aaa60' }}>Topic créé avec succès !</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>L'image a été analysée et le topic est disponible dans votre liste.</p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Erreur */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="rounded-xl p-3 flex items-start gap-2"
            style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)' }}
          >
            <AlertCircle size={14} style={{ color: '#ef4444', flexShrink: 0, marginTop: 1 }} />
            <p className="text-xs" style={{ color: '#f87171' }}>{error}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
