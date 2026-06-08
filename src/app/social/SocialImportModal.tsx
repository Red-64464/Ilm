'use client';

import { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link2, Loader2, X, Sparkles, CheckCircle2, Circle, XCircle } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { parseSocialUrl, platformLabel } from '@/lib/social/platforms';
import { socialPostRepository } from '@/lib/repositories/socialPostRepository';
import { buildVtt } from '@/lib/social/vtt';
import type { SocialPost } from '@/types';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  onImported: (post: SocialPost) => void;
}

type Stage = 'idle' | 'checking' | 'importing' | 'saving' | 'done' | 'error';

const STEPS: Array<{ id: Stage; label: string }> = [
  { id: 'checking', label: 'Vérification' },
  { id: 'importing', label: 'Extraction' },
  { id: 'saving',   label: 'Sauvegarde' },
];

function stepIndex(stage: Stage): number {
  return STEPS.findIndex((s) => s.id === stage);
}

export default function SocialImportModal({ isOpen, onClose, userId, onImported }: Props) {
  const [url, setUrl] = useState('');
  const [stage, setStage] = useState<Stage>('idle');
  const [message, setMessage] = useState('');
  const cancelledRef = useRef(false);

  const reset = () => {
    setUrl('');
    setStage('idle');
    setMessage('');
  };

  const handleClose = () => {
    cancelledRef.current = true;
    reset();
    onClose();
  };

  const handleImport = async () => {
    const trimmed = url.trim();
    if (!trimmed) return;
    cancelledRef.current = false; // fresh import attempt

    const parsed = parseSocialUrl(trimmed);
    if (!parsed) {
      setStage('error');
      setMessage('URL non reconnue. Support : TikTok, Instagram, X/Twitter, YouTube.');
      return;
    }

    // 1. Check if already imported
    setStage('checking');
    setMessage('Vérification…');
    try {
      const existing = await socialPostRepository.getByUrl(userId, parsed.canonicalUrl);
      if (existing) {
        onImported(existing);
        reset();
        onClose();
        return;
      }
    } catch { /* ignore */ }

    if (cancelledRef.current) return;

    // 2. Call /api/social/import
    setStage('importing');
    setMessage(`Extraction depuis ${platformLabel(parsed.platform)}…`);

    let importedData: {
      url: string; platform: string; externalId?: string; title?: string; author?: string;
      authorAvatarUrl?: string; caption?: string; thumbnailUrl?: string; mediaUrl?: string;
      mediaType?: string; durationSec?: number; stats?: Record<string, unknown>;
    };

    try {
      const res = await fetch('/api/social/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(err.error || `Erreur API (${res.status})`);
      }
      importedData = await res.json();
    } catch (err) {
      if (cancelledRef.current) return;
      setStage('error');
      setMessage(err instanceof Error ? err.message : 'Erreur inconnue');
      return;
    }

    if (cancelledRef.current) return;

    // 3. Save to Supabase
    setStage('saving');
    setMessage('Sauvegarde dans ta bibliothèque…');

    let saved: SocialPost;
    try {
      saved = await socialPostRepository.create(userId, {
        url: importedData.url,
        platform: importedData.platform as SocialPost['platform'],
        externalId: importedData.externalId,
        title: importedData.title,
        author: importedData.author,
        authorAvatarUrl: importedData.authorAvatarUrl,
        caption: importedData.caption,
        thumbnailUrl: importedData.thumbnailUrl,
        mediaUrl: importedData.mediaUrl,
        mediaType: (importedData.mediaType || 'video') as SocialPost['mediaType'],
        durationSec: importedData.durationSec,
        stats: (importedData.stats || {}) as SocialPost['stats'],
        tags: [],
        isFavorite: false,
        isArchived: false,
      });
    } catch (err) {
      if (cancelledRef.current) return;
      setStage('error');
      setMessage(err instanceof Error ? err.message : 'Erreur de sauvegarde');
      return;
    }

    if (cancelledRef.current) return;

    // Modal closes now — user can continue browsing immediately
    setStage('done');
    onImported(saved);
    reset();
    onClose();

    // 4 — Transcription + traduction Groq LLaMA en arrière-plan (non bloquant)
    // La route /transcribe retourne maintenant les deux : arabe + français traduit.
    void (async () => {
      try {
        const tRes = await fetch('/api/social/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: trimmed, mediaUrl: importedData.mediaUrl }),
        });
        if (!tRes.ok) return;

        const tData = await tRes.json() as {
          text: string;
          language: string;
          segments: Array<{ start: number; end: number; text: string }>;
          frenchSegments?: Array<{ start: number; end: number; text: string }>;
        };

        // Sauvegarder la transcription source (arabe)
        const transcript = await socialPostRepository.upsertTranscript(userId, saved.id, {
          sourceLanguage: tData.language,
          text: tData.text,
          segments: tData.segments,
        });

        if (transcript.segments.length > 0) {
          const langLabel =
            transcript.sourceLanguage === 'ar' ? 'العربية'
            : transcript.sourceLanguage === 'en' ? 'English'
            : transcript.sourceLanguage === 'fr' ? 'Français'
            : 'Original';
          await socialPostRepository.upsertSubtitle(userId, saved.id, {
            language: transcript.sourceLanguage || 'auto',
            label: langLabel,
            vttContent: buildVtt(transcript.segments),
            isOriginal: true,
          });
        }

        // Sauvegarder la traduction française (déjà faite par Groq LLaMA côté serveur)
        if (tData.frenchSegments && tData.frenchSegments.length > 0) {
          await socialPostRepository.upsertSubtitle(userId, saved.id, {
            language: 'fr',
            label: 'Français',
            vttContent: buildVtt(tData.frenchSegments),
            isOriginal: false,
          });
        }
      } catch (e) {
        console.warn('[SocialImportModal] Background transcription failed:', e);
      }
    })();
  };

  const busy = stage === 'checking' || stage === 'importing' || stage === 'saving';
  const currentStepIdx = stepIndex(stage);

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Importer un post"
      maxWidth="32rem"
    >
      <div className="p-5 flex flex-col gap-4">
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Colle un lien TikTok, Instagram Reels, X (Twitter) ou YouTube.
        </p>

        <div className="flex flex-col gap-2">
          <label className="text-xs uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
            URL
          </label>
          <div
            className="flex items-center gap-2 rounded-xl px-3 py-2.5"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-light)' }}
          >
            <Link2 size={16} style={{ color: 'var(--text-secondary)' }} />
            <input
              type="url"
              value={url}
              onChange={(e) => { setUrl(e.target.value); if (stage === 'error') setStage('idle'); }}
              placeholder="https://www.tiktok.com/@user/video/..."
              className="flex-1 bg-transparent outline-none text-sm"
              style={{ color: 'var(--text-primary)' }}
              disabled={busy}
            />
            {url && !busy && (
              <button onClick={() => setUrl('')} className="cursor-pointer" aria-label="Effacer">
                <X size={14} style={{ color: 'var(--text-secondary)' }} />
              </button>
            )}
          </div>
        </div>

        {/* Error */}
        <AnimatePresence>
          {stage === 'error' && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex items-start gap-2 rounded-lg p-3 text-sm"
              style={{ background: 'rgba(220, 80, 80, 0.1)', color: '#f5a5a5', border: '1px solid rgba(220, 80, 80, 0.3)' }}
            >
              <XCircle size={15} className="mt-0.5 shrink-0" />
              <span>{message}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Step progress */}
        <AnimatePresence>
          {busy && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex flex-col gap-2"
            >
              <div className="flex items-center gap-3">
                {STEPS.map((step, i) => {
                  const done = i < currentStepIdx;
                  const active = i === currentStepIdx;
                  return (
                    <div key={step.id} className="flex items-center gap-1.5">
                      {done ? (
                        <CheckCircle2 size={14} style={{ color: 'var(--accent)' }} />
                      ) : active ? (
                        <Loader2 size={14} className="animate-spin" style={{ color: 'var(--accent)' }} />
                      ) : (
                        <Circle size={14} style={{ color: 'var(--text-tertiary)' }} />
                      )}
                      <span
                        className="text-xs"
                        style={{ color: done || active ? 'var(--text-primary)' : 'var(--text-tertiary)', fontWeight: active ? 600 : 400 }}
                      >
                        {step.label}
                      </span>
                      {i < STEPS.length - 1 && (
                        <div
                          className="w-5 h-px mx-0.5"
                          style={{ background: done ? 'var(--accent)' : 'var(--border-subtle)' }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {message}
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex gap-2 justify-end pt-2">
          <Button variant="ghost" onClick={handleClose} disabled={false}>
            {busy ? 'Annuler' : 'Fermer'}
          </Button>
          <Button
            variant="primary"
            onClick={handleImport}
            loading={busy}
            iconLeft={!busy ? <Sparkles size={14} /> : undefined}
            disabled={!url.trim() || busy}
          >
            Importer
          </Button>
        </div>
      </div>
    </Modal>
  );
}
