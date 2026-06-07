'use client';

import { useState, useCallback, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  ArrowLeft, Edit3, Pin, Heart, Trash2,
  Save, Tag, FileDown, Layers, Loader2, Sparkles, Mic, FileText,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Modal from '@/components/ui/Modal';

const BlockEditor = dynamic(() => import('@/components/editor/BlockEditor'), {
  ssr: false,
  loading: () => (
    <div className="space-y-4 py-4">
      {[1, 2, 3].map(i => (
        <div key={i} className="skeleton rounded-2xl" style={{ height: i === 2 ? '8rem' : '3.5rem' }} aria-hidden="true" />
      ))}
    </div>
  ),
});

const MindMapViewer = dynamic(() => import('@/components/ui/MindMapViewer'), {
  ssr: false,
  loading: () => <div className="skeleton rounded-2xl" style={{ height: '18rem' }} aria-hidden="true" />,
});
import AudioRecorder from '@/components/ui/AudioRecorder';
import { useAuth } from '@/contexts/AuthContext';
import { topicRepository } from '@/lib/repositories/topicRepository';
import { flashcardRepository } from '@/lib/repositories/flashcardRepository';
import { generateFlashcardsFromPassage, generateMindMap, type MindMapNode } from '@/lib/ai/mimo';
import { useToast } from '@/components/ui/Toast';
import { exportToPdf } from '@/lib/exportPdf';
import { exportToDocx } from '@/lib/exportDocx';
import type { Topic, TopicBlock } from '@/types';

export default function TopicDetailClient({ id: propId }: { id: string }) {
  const { user, isLoading: authLoading } = useAuth();
  const router = useRouter();
  const params = useParams();
  const paramId = (params?.id as string) || propId;
  const [id, setId] = useState(paramId);
  const { toast } = useToast();
  const [topic, setTopic] = useState<Topic | null>(null);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editBlocks, setEditBlocks] = useState<TopicBlock[]>([]);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [generatingFlashcards, setGeneratingFlashcards] = useState(false);

  // Mind map state
  const [showMindMap, setShowMindMap] = useState(false);
  const [mindMapData, setMindMapData] = useState<MindMapNode | null>(null);
  const [mindMapLoading, setMindMapLoading] = useState(false);

  // Audio recorder
  const [showAudioRecorder, setShowAudioRecorder] = useState(false);

  useEffect(() => {
    if (!id || id === '_placeholder') {
      const segments = window.location.pathname.split('/').filter(Boolean);
      const urlId = segments[segments.length - 1];
      if (urlId && urlId !== '_placeholder') setId(urlId);
    }
  }, [id]);

  useEffect(() => {
    if (authLoading) return;
    if (!id || id === '_placeholder') return;
    let cancelled = false;
    setLoading(true);
    topicRepository.getById(id).then((t) => {
      if (cancelled) return;
      setTopic(t);
      if (t) {
        setEditTitle(t.title);
        setEditBlocks(t.blocks);
      }
    }).catch(() => {}).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id, authLoading]);

  const isOwner = user && topic && user.id === topic.userId;
  const [saving, setSaving] = useState(false);

  const handleSave = useCallback(async () => {
    if (!topic || saving) return;
    try {
      setSaving(true);
      const blocksToSave = JSON.parse(JSON.stringify(editBlocks)) as TopicBlock[];
      const updated = await topicRepository.update(topic.id, {
        title: editTitle,
        blocks: blocksToSave,
      });
      if (updated) {
        setTopic(updated);
        setEditBlocks(updated.blocks);
        setEditTitle(updated.title);
        setIsEditing(false);
        toast('success', 'Topic sauvegardé');
      } else {
        toast('error', 'Erreur lors de la sauvegarde');
      }
    } catch {
      toast('error', 'Erreur lors de la sauvegarde');
    } finally {
      setSaving(false);
    }
  }, [topic, editTitle, editBlocks, toast, saving]);

  const handleDelete = useCallback(async () => {
    if (!topic) return;
    try {
      await topicRepository.delete(topic.id);
      toast('success', 'Topic supprimé');
      router.push('/topics');
    } catch {
      toast('error', 'Erreur lors de la suppression');
    }
  }, [topic, toast, router]);

  const handleTogglePin = useCallback(async () => {
    if (!topic) return;
    try {
      const updated = await topicRepository.togglePin(topic.id);
      if (updated) setTopic(updated);
    } catch { /* ignore */ }
  }, [topic]);

  const handleToggleFavorite = useCallback(async () => {
    if (!topic) return;
    try {
      const updated = await topicRepository.toggleFavorite(topic.id);
      if (updated) setTopic(updated);
    } catch { /* ignore */ }
  }, [topic]);

  const handleGenerateFlashcards = useCallback(async () => {
    if (!topic || !user || generatingFlashcards) return;
    setGeneratingFlashcards(true);
    try {
      const textContent = topic.blocks
        .filter((b) => b.content.trim().length > 10)
        .map((b) => b.content)
        .join('\n\n');

      if (textContent.length < 50) {
        toast('error', 'Pas assez de contenu pour générer des flashcards');
        setGeneratingFlashcards(false);
        return;
      }

      const aiCards = await generateFlashcardsFromPassage(topic.title, textContent);
      if (aiCards.length === 0) {
        toast('error', 'Aucune flashcard générée');
        setGeneratingFlashcards(false);
        return;
      }

      const deck = await flashcardRepository.createDeck(user.id, {
        title: topic.title,
        description: `Flashcards générées depuis le topic « ${topic.title} »`,
        color: '#d4ad4a',
        tags: ['topic', ...(topic.category ? [topic.category] : [])],
      });

      await flashcardRepository.importCards(
        user.id,
        deck.id,
        aiCards.map((c) => ({ front: c.front, back: c.back, tags: [topic.title], difficulty: 'medium' as const })),
      );

      toast('success', `${aiCards.length} flashcard${aiCards.length > 1 ? 's' : ''} générée${aiCards.length > 1 ? 's' : ''} !`);
      router.push(`/flashcards/${deck.id}`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Erreur lors de la génération des flashcards');
    }
    setGeneratingFlashcards(false);
  }, [topic, user, generatingFlashcards, toast, router]);

  const handleGenerateMindMap = useCallback(async () => {
    if (!topic || mindMapLoading) return;
    setMindMapLoading(true);
    setShowMindMap(true);
    try {
      const data = await generateMindMap(topic.title, topic.blocks.map(b => ({ type: b.type, content: b.content })));
      setMindMapData(data);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Erreur IA');
    } finally {
      setMindMapLoading(false);
    }
  }, [topic, mindMapLoading, toast]);

  const handleExportDocx = useCallback(() => {
    if (!topic) return;
    exportToDocx(topic.title, topic.blocks);
    toast('success', 'Export Word en cours...');
  }, [topic, toast]);

  const handleAudioSave = useCallback(async (audioDataUrl: string, fileName: string) => {
    if (!topic || !isEditing) return;
    const newBlock: TopicBlock = {
      id: `audio-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      type: 'audio',
      content: fileName,
      metadata: { dataUrl: audioDataUrl, fileName },
      order: editBlocks.length,
    };
    setEditBlocks(prev => [...prev, newBlock]);
    setShowAudioRecorder(false);
    toast('success', 'Note vocale ajoutée');
  }, [topic, isEditing, editBlocks, toast]);

  if (loading) {
    return (
      <div className="pb-10">
        <div className="flex items-center gap-3 py-5">
          <button
            onClick={() => router.back()}
            className="flex h-10 w-10 items-center justify-center rounded-xl cursor-pointer"
            style={{ background: 'var(--bg-card)', boxShadow: 'var(--shadow-card)' }}
          >
            <ArrowLeft size={18} style={{ color: 'var(--text-secondary)' }} />
          </button>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Chargement...</p>
        </div>
      </div>
    );
  }

  if (!topic) {
    return (
      <div className="pb-10">
        <div className="flex items-center gap-3 py-5">
          <button
            onClick={() => router.push('/topics')}
            className="flex h-10 w-10 items-center justify-center rounded-xl cursor-pointer"
            style={{ background: 'var(--bg-card)', boxShadow: 'var(--shadow-card)' }}
          >
            <ArrowLeft size={18} style={{ color: 'var(--text-secondary)' }} />
          </button>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Topic introuvable ou accès refusé</p>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-10">
      {/* Header */}
      <header
        className="sticky top-0 z-30 -mx-5 mb-6 px-5 py-4 sm:-mx-8 sm:px-8 lg:-mx-10 lg:px-10"
        style={{
          background: 'rgba(6, 18, 15, 0.85)',
          backdropFilter: 'blur(20px) saturate(1.2)',
          WebkitBackdropFilter: 'blur(20px) saturate(1.2)',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push('/topics')}
            className="flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-200 cursor-pointer"
            style={{ background: 'var(--bg-card)', boxShadow: 'var(--shadow-card)' }}
          >
            <ArrowLeft size={18} style={{ color: 'var(--text-secondary)' }} />
          </button>

          <div className="flex-1 min-w-0">
            {isEditing ? (
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full bg-transparent text-lg font-semibold tracking-tight outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            ) : (
              <h1 className="text-lg font-semibold tracking-tight truncate" style={{ color: 'var(--text-primary)' }}>
                {topic.title}
              </h1>
            )}
          </div>

          {!isEditing && (
            <>
              <button
                onClick={handleGenerateFlashcards}
                disabled={generatingFlashcards}
                className="p-2 rounded-lg transition-colors cursor-pointer"
                style={{ color: generatingFlashcards ? 'var(--text-muted)' : 'var(--accent)' }}
                title="Générer des flashcards depuis ce topic"
              >
                {generatingFlashcards ? <Loader2 size={16} className="animate-spin" /> : <Layers size={16} />}
              </button>
              <button
                onClick={handleGenerateMindMap}
                disabled={mindMapLoading}
                className="p-2 rounded-lg transition-colors cursor-pointer"
                style={{ color: mindMapLoading ? 'var(--text-muted)' : '#d4ad4a' }}
                title="Générer une carte mentale"
              >
                {mindMapLoading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              </button>
              <button
                onClick={() => exportToPdf(topic.title, topic.blocks)}
                className="p-2 rounded-lg transition-colors cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                title="Exporter en PDF"
              >
                <FileDown size={16} />
              </button>
              <button
                onClick={handleExportDocx}
                className="p-2 rounded-lg transition-colors cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                title="Exporter en Word"
              >
                <FileText size={16} />
              </button>
            </>
          )}

          {isOwner && (
            <div className="flex items-center gap-1.5 shrink-0">
              {isEditing ? (
                <>
                  <button
                    onClick={() => setShowAudioRecorder(true)}
                    className="p-2 rounded-lg transition-colors cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                    title="Enregistrer une note vocale"
                  >
                    <Mic size={16} />
                  </button>
                  <Button variant="ghost" size="sm" onClick={() => setIsEditing(false)}>
                    Annuler
                  </Button>
                  <Button variant="primary" size="sm" iconLeft={<Save size={14} />} onClick={handleSave} disabled={saving}>
                    {saving ? 'Sauvegarde...' : 'Sauvegarder'}
                  </Button>
                </>
              ) : (
                <>
                  <button
                    onClick={handleTogglePin}
                    className="p-2 rounded-lg transition-colors cursor-pointer"
                    style={{ color: topic.isPinned ? 'var(--accent)' : 'var(--text-muted)' }}
                    title={topic.isPinned ? 'Désépingler' : 'Épingler'}
                  >
                    <Pin size={16} />
                  </button>
                  <button
                    onClick={handleToggleFavorite}
                    className="p-2 rounded-lg transition-colors cursor-pointer"
                    style={{ color: topic.isFavorite ? '#d4ad4a' : 'var(--text-muted)' }}
                    title={topic.isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                  >
                    <Heart size={16} fill={topic.isFavorite ? '#d4ad4a' : 'none'} />
                  </button>
                  <Button variant="secondary" size="sm" iconLeft={<Edit3 size={14} />} onClick={() => {
                    setEditTitle(topic.title);
                    setEditBlocks(JSON.parse(JSON.stringify(topic.blocks)));
                    setIsEditing(true);
                  }}>
                    Modifier
                  </Button>
                  <button
                    onClick={() => setShowDeleteModal(true)}
                    className="p-2 rounded-lg transition-colors cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                    title="Supprimer"
                  >
                    <Trash2 size={16} />
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Topic metadata */}
      {!isEditing && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="flex items-center gap-2 mb-6 flex-wrap"
        >
          {topic.category && <Badge variant="green" size="sm">{topic.category}</Badge>}
          {topic.tags.map((tag) => (
            <Badge key={tag} variant="default" size="sm">
              <Tag size={10} className="mr-1" />
              {tag}
            </Badge>
          ))}
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Mis à jour le {new Date(topic.updatedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
          </span>
        </motion.div>
      )}

      {/* Content */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className={isEditing ? '' : 'max-w-none prose-sm'}
      >
        <BlockEditor
          blocks={isEditing ? editBlocks : topic.blocks}
          onChange={setEditBlocks}
          readOnly={!isEditing}
        />
      </motion.div>

      {/* Delete confirmation modal */}
      <Modal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        title="Supprimer ce topic ?"
      >
        <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
          Cette action est irréversible. Le topic &quot;{topic.title}&quot; sera définitivement supprimé.
        </p>
        <div className="flex gap-2">
          <Button variant="secondary" size="md" onClick={() => setShowDeleteModal(false)} className="flex-1">
            Annuler
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={handleDelete}
            className="flex-1"
          >
            Supprimer
          </Button>
        </div>
      </Modal>

      {/* Mind Map Modal */}
      <Modal isOpen={showMindMap} onClose={() => setShowMindMap(false)} title="🧠 Carte mentale IA">
        <div className="space-y-3">
          {mindMapLoading ? (
            <div className="flex items-center gap-2 py-12 justify-center">
              <Loader2 size={18} className="animate-spin" style={{ color: '#d4ad4a' }} />
              <span className="text-sm" style={{ color: 'var(--text-muted)' }}>Génération de la carte mentale...</span>
            </div>
          ) : mindMapData ? (
            <MindMapViewer data={mindMapData} />
          ) : (
            <p className="text-sm text-center py-6" style={{ color: 'var(--text-muted)' }}>Aucune donnée</p>
          )}
        </div>
      </Modal>

      {/* Audio Recorder */}
      {showAudioRecorder && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }}>
          <div className="w-full max-w-md mb-8">
            <AudioRecorder
              onSave={handleAudioSave}
              onCancel={() => setShowAudioRecorder(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
