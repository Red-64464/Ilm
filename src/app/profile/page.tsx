'use client';

import { useMemo, useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  User, Star, Brain, Layers, BookOpen, Settings,
  Info, Shield, Heart, LogOut, GraduationCap,
  Camera, Edit3, Lock, Save, X, Check, Palette,
  Download, MessageCircle, Archive, Share2, Loader2,
  Sun, Moon,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Skeleton from '@/components/ui/Skeleton';
import { useAuth } from '@/contexts/AuthContext';
import { useAppTheme } from '@/contexts/ThemeContext';
import AuthGuard from '@/components/layout/AuthGuard';
import { topicRepository } from '@/lib/repositories/topicRepository';
import { bookRepository } from '@/lib/repositories/bookRepository';
import { flashcardRepository } from '@/lib/repositories/flashcardRepository';
import { courseRepository } from '@/lib/repositories/courseRepository';
import { computeBadges, detectNewBadges, getBadgeById } from '@/data/badges';
import { useInstallGuide } from '@/components/ui/InstallGuide';
import InstallGuide from '@/components/ui/InstallGuide';
import { useToast } from '@/components/ui/Toast';
import { exportAllUserData } from '@/lib/exportData';

const DISCORD_INVITE_URL = 'https://discord.gg/ilmify';

const menuItems = [
  { icon: Heart, label: 'Favoris', desc: 'Gérer vos favoris', href: '/favorites' },
  { icon: Archive, label: 'Exporter mes données', desc: 'Télécharger toutes mes données (RGPD)', action: 'export-data' as const },
  { icon: Share2, label: 'Partager mon profil', desc: 'Page publique avec vos stats', action: 'share-profile' as const },
  { icon: Download, label: 'Installer l\'app', desc: 'Ajouter à l\'écran d\'accueil', action: 'install' as const },
  { icon: MessageCircle, label: 'Communauté Discord', desc: 'Rejoindre la communauté', action: 'discord' as const },
  { icon: Settings, label: 'Paramètres', desc: 'Personnaliser l\'application' },
  { icon: Info, label: 'À propos', desc: 'Ilmify v0.2.0' },
];

export default function ProfilePage() {
  const { user, isAdmin, logout, updateUser, updatePassword } = useAuth();
  const { currentTheme, setThemeById, themes } = useAppTheme();
  const { showGuide, openGuide, closeGuide } = useInstallGuide();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  // Edit profile state
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editError, setEditError] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password state
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // Data export
  const [exportingData, setExportingData] = useState(false);

  // Islamic avatars
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const ISLAMIC_AVATARS = [
    '🕌', '📖', '🌙', '⭐', '🤲', '📿', '🏛️', '🕋', '☪️',
    '🌿', '🌺', '🪷', '🏔️', '🌅', '🌊', '✨', '🕊️', '💎',
  ];

  // Dynamic stats from Supabase
  const [statsLoading, setStatsLoading] = useState(true);
  const [topicCount, setTopicCount] = useState(0);
  const [booksRead, setBooksRead] = useState(0);
  const [totalBooks, setTotalBooks] = useState(0);
  const [flashcardCount, setFlashcardCount] = useState(0);
  const [coursePageCount, setCoursePageCount] = useState(0);
  const [favoriteCount, setFavoriteCount] = useState(0);

  useEffect(() => {
    if (!user) return;
    setStatsLoading(true);
    Promise.all([
      topicRepository.getByUser(user.id).then((t) => {
        setTopicCount(t.length);
        setFavoriteCount(t.filter(tp => tp.isFavorite).length);
      }).catch(() => {}),
      bookRepository.getAll(user.id).then((bks) => {
        setTotalBooks(bks.length);
        setBooksRead(bks.filter((b) => b.status === 'read').length);
      }).catch(() => {}),
      flashcardRepository.getAllDecks(user.id).then((d) => setFlashcardCount(d.reduce((a, dk) => a + dk.cardCount, 0))).catch(() => {}),
      courseRepository.getAllPages().then((p) => setCoursePageCount(p.length)).catch(() => {}),
    ]).finally(() => setStatsLoading(false));
  }, [user]);

  const userBadges = useMemo(() => {
    return computeBadges({
      topicCount,
      booksRead,
      totalBooks,
      flashcardCount,
      coursePageCount,
      favoriteCount,
    });
  }, [topicCount, booksRead, totalBooks, flashcardCount, coursePageCount, favoriteCount]);

  // Check for newly unlocked badges and show toast
  useEffect(() => {
    if (topicCount === 0 && totalBooks === 0 && flashcardCount === 0 && coursePageCount === 0) return;
    const newIds = detectNewBadges({
      topicCount, booksRead, totalBooks, flashcardCount, coursePageCount, favoriteCount,
    });
    newIds.forEach(id => {
      const badge = getBadgeById(id);
      if (badge) {
        toast('success', `${badge.icon} Badge débloqué : ${badge.title} !`, 5000);
      }
    });
  }, [topicCount, booksRead, totalBooks, flashcardCount, coursePageCount, favoriteCount, toast]);

  const stats = useMemo(() => {
    return [
      { label: 'Topics créés', value: topicCount, icon: Star, color: '#3aaa60' },
      { label: 'Flashcards', value: flashcardCount, icon: Layers, color: '#24ad9d' },
      { label: 'Livres lus', value: booksRead, total: totalBooks, icon: BookOpen, color: '#d4991a' },
    ];
  }, [topicCount, flashcardCount, booksRead, totalBooks]);

  const handleLogout = async () => {
    await logout();
    router.push('/');
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        updateUser({ avatarUrl: ev.target?.result as string });
      } catch { /* ignore */ }
    };
    reader.readAsDataURL(file);
  };

  const openEditProfile = () => {
    if (!user) return;
    setEditDisplayName(user.displayName);
    setEditUsername(user.username);
    setEditError('');
    setShowEditProfile(true);
  };

  const handleSaveProfile = async () => {
    if (!editDisplayName.trim() || !editUsername.trim()) {
      setEditError('Tous les champs sont requis');
      return;
    }
    if (savingProfile) return;
    setSavingProfile(true);
    try {
      updateUser({ displayName: editDisplayName.trim(), username: editUsername.trim() });
      setShowEditProfile(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async () => {
    setPasswordError('');
    setPasswordSuccess(false);
    if (!oldPassword || !newPassword || !confirmPassword) {
      setPasswordError('Tous les champs sont requis');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('Le nouveau mot de passe doit faire au moins 6 caractères');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Les mots de passe ne correspondent pas');
      return;
    }
    if (savingPassword) return;
    setSavingPassword(true);
    try {
      await updatePassword(oldPassword, newPassword);
      setPasswordSuccess(true);
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => setShowChangePassword(false), 1200);
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Erreur lors du changement de mot de passe');
    } finally {
      setSavingPassword(false);
    }
  };

  if (!user) {
    return <AuthGuard><></></AuthGuard>;
  }

  return (
    <AuthGuard>
    <div className="pb-10 pt-6 sm:pt-0">
      {/* Avatar & Name */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="text-center mb-10"
      >
        <div className="relative inline-block mb-4">
          <div
            className="mx-auto flex h-24 w-24 items-center justify-center rounded-full overflow-hidden"
            style={{ background: 'rgba(46,158,140,0.25)', border: '2px solid rgba(46,158,140,0.4)' }}
          >
            {user.avatarUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={user.avatarUrl} alt="Avatar" className="h-full w-full object-cover" />
            ) : (
              <User size={40} style={{ color: 'var(--text-secondary)' }} />
            )}
          </div>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full cursor-pointer transition-transform hover:scale-110"
            style={{
              background: 'linear-gradient(135deg, var(--accent), #1a7a6b)',
              boxShadow: '0 2px 8px rgba(46,158,140,0.3)',
              border: '2px solid var(--bg-base)',
            }}
            title="Changer la photo"
          >
            <Camera size={14} style={{ color: '#fff' }} />
          </button>
          <button
            onClick={() => setShowAvatarPicker(!showAvatarPicker)}
            className="absolute bottom-0 left-0 flex h-7 w-7 items-center justify-center rounded-full cursor-pointer transition-transform hover:scale-110 text-sm"
            style={{
              background: 'linear-gradient(135deg, #d4ad4a, #a88031)',
              boxShadow: '0 2px 8px rgba(212,173,74,0.3)',
              border: '2px solid var(--bg-base)',
            }}
            title="Choisir un avatar islamique"
          >
            ☪️
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleAvatarUpload}
          />
        </div>
        {/* Islamic Avatar Picker */}
        <AnimatePresence>
          {showAvatarPicker && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="flex flex-wrap gap-2 justify-center mt-3"
            >
              {ISLAMIC_AVATARS.map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => {
                    const canvas = document.createElement('canvas');
                    canvas.width = 128;
                    canvas.height = 128;
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                      ctx.fillStyle = '#1a2332';
                      ctx.fillRect(0, 0, 128, 128);
                      ctx.font = '64px serif';
                      ctx.textAlign = 'center';
                      ctx.textBaseline = 'middle';
                      ctx.fillText(emoji, 64, 68);
                      const dataUrl = canvas.toDataURL('image/png');
                      updateUser({ avatarUrl: dataUrl });
                      setShowAvatarPicker(false);
                      toast('success', 'Avatar mis à jour !');
                    }
                  }}
                  className="h-10 w-10 flex items-center justify-center rounded-full text-xl cursor-pointer transition-all hover:scale-110"
                  style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border-subtle)' }}
                >
                  {emoji}
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
        <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
          {user.displayName}
        </h1>
        <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>@{user.username}</p>
        {isAdmin && (
          <Badge variant="gold" size="sm" className="mt-2">
            <Shield size={10} className="mr-1" />
            Administrateur
          </Badge>
        )}

        {/* Edit & Password buttons */}
        <div className="flex items-center justify-center gap-2 mt-4">
          <Button
            variant="secondary"
            size="sm"
            iconLeft={<Edit3 size={14} />}
            onClick={openEditProfile}
          >
            Modifier le profil
          </Button>
          <Button
            variant="ghost"
            size="sm"
            iconLeft={<Lock size={14} />}
            onClick={() => {
              setPasswordError('');
              setPasswordSuccess(false);
              setOldPassword('');
              setNewPassword('');
              setConfirmPassword('');
              setShowChangePassword(true);
            }}
          >
            Changer le mot de passe
          </Button>
        </div>
      </motion.div>

      {/* Admin shortcuts */}
      {isAdmin && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.1 }}
          className="mb-8"
        >
          <h3 className="text-sm font-medium mb-3" style={{ color: 'var(--text-secondary)' }}>
            Administration
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <Card
              hoverable
              className="p-4 cursor-pointer"
              onClick={() => router.push('/courses')}
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: 'rgba(196,154,61,0.12)' }}>
                  <GraduationCap size={16} style={{ color: '#d4ad4a' }} />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Cours</h4>
                  <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Gérer les cours</p>
                </div>
              </div>
            </Card>
            <Card
              hoverable
              className="p-4 cursor-pointer"
              onClick={() => router.push('/admin')}
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: 'rgba(99,102,241,0.12)' }}>
                  <Settings size={16} style={{ color: '#6366f1' }} />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Admin</h4>
                  <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Panneau admin</p>
                </div>
              </div>
            </Card>
          </div>
        </motion.div>
      )}

      {/* Stats */}
      {statsLoading ? (
        <div className="grid grid-cols-2 gap-3 mb-10">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="rounded-2xl p-4 text-center" style={{ background: 'var(--bg-card)' }}>
              <Skeleton className="h-10 w-10 rounded-xl mx-auto mb-2" />
              <Skeleton className="h-5 w-10 mx-auto mb-1" />
              <Skeleton className="h-3 w-14 mx-auto" />
            </div>
          ))}
        </div>
      ) : (
      <div className="grid grid-cols-2 gap-3 mb-10">
        {stats.map((stat, i) => (
          <motion.div
            key={stat.label}
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.3, delay: i * 0.05 }}
          >
            <Card className="p-4 text-center">
              <div
                className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-xl"
                style={{ backgroundColor: `${stat.color}20` }}
              >
                <stat.icon size={18} style={{ color: stat.color }} />
              </div>
              <p className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
                {stat.value}
                {'total' in stat && stat.total !== undefined && (
                  <span className="text-sm font-normal" style={{ color: 'var(--text-muted)' }}>/{stat.total}</span>
                )}
              </p>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{stat.label}</p>
            </Card>
          </motion.div>
        ))}
      </div>
      )}

      {/* Theme Customization */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.15 }}
        className="mb-8"
      >
        {/* Badges / Achievements */}
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-base">🏅</span>
            <h3 className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
              Badges ({userBadges.filter(b => b.unlocked).length}/{userBadges.length})
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {userBadges.map((badge, i) => (
              <motion.div
                key={badge.id}
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.25, delay: 0.1 + i * 0.03 }}
              >
                <Card className="p-3 relative overflow-hidden">
                  <div className="flex items-start gap-2.5">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg"
                      style={{
                        background: badge.unlocked ? `${badge.color}20` : 'rgba(255,255,255,0.03)',
                        opacity: badge.unlocked ? 1 : 0.4,
                      }}
                    >
                      {badge.icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4
                        className="text-xs font-semibold truncate"
                        style={{ color: badge.unlocked ? badge.color : 'var(--text-muted)' }}
                      >
                        {badge.title}
                      </h4>
                      <p className="text-[10px] leading-tight mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        {badge.description}
                      </p>
                      {!badge.unlocked && (
                        <div className="mt-1.5 h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${badge.progress * 100}%`, background: badge.color }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                  {badge.unlocked && (
                    <div
                      className="absolute top-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full"
                      style={{ background: badge.color }}
                    >
                      <Check size={10} style={{ color: '#fff' }} />
                    </div>
                  )}
                </Card>
              </motion.div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 mb-3">
          <Palette size={16} style={{ color: 'var(--text-secondary)' }} />
          <h3 className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
            Apparence
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {themes.map((theme) => (
            <button
              key={theme.id}
              onClick={() => setThemeById(theme.id)}
              className="relative flex items-center gap-4 rounded-2xl p-4 text-left transition-all duration-300 cursor-pointer"
              style={{
                background: currentTheme.id === theme.id ? theme.colors.bgElevated : 'var(--bg-card)',
                border: currentTheme.id === theme.id
                  ? `2px solid ${theme.colors.accent}`
                  : '1px solid var(--border-subtle)',
                boxShadow: currentTheme.id === theme.id
                  ? `var(--shadow-card), 0 0 0 4px ${theme.colors.accentLight}`
                  : 'var(--shadow-card)',
              }}
            >
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
                style={{ background: theme.preview }}
              >
                {theme.mode === 'light' ? (
                  <Sun size={20} style={{ color: '#ffffff', filter: 'drop-shadow(0 1px 4px rgba(0,0,0,0.22))' }} />
                ) : (
                  <Moon size={20} style={{ color: '#f0cf75', filter: 'drop-shadow(0 1px 4px rgba(0,0,0,0.22))' }} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p
                  className="text-sm font-semibold leading-tight"
                  style={{ color: currentTheme.id === theme.id ? theme.colors.accent : 'var(--text-primary)' }}
                >
                  {theme.name}
                </p>
                <p className="mt-1 text-xs leading-5" style={{ color: 'var(--text-muted)' }}>
                  {theme.description}
                </p>
              </div>
              {currentTheme.id === theme.id && (
                <div
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                  style={{ background: theme.colors.accent }}
                >
                  <Check size={13} style={{ color: '#fff' }} />
                </div>
              )}
            </button>
          ))}
        </div>
      </motion.div>

      {/* Menu */}
      <div className="space-y-2 mb-8">
        {menuItems.map((item, i) => (
          <motion.div
            key={item.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.2 + i * 0.05 }}
          >
            <Card
              hoverable
              className="p-4 cursor-pointer"
              onClick={
                'action' in item && item.action === 'install'
                  ? openGuide
                  : 'action' in item && item.action === 'discord'
                    ? () => window.open(DISCORD_INVITE_URL, '_blank', 'noopener,noreferrer')
                    : 'action' in item && item.action === 'export-data'
                      ? async () => {
                          if (!user || exportingData) return;
                          setExportingData(true);
                          try {
                            await exportAllUserData(user.id, user.displayName);
                            toast('success', 'Export téléchargé !');
                          } catch {
                            toast('error', 'Erreur lors de l\'export');
                          } finally {
                            setExportingData(false);
                          }
                        }
                      : 'action' in item && item.action === 'share-profile'
                        ? () => {
                            const url = `${window.location.origin}/profile?user=${user?.username || ''}`;
                            navigator.clipboard.writeText(url).then(() => {
                              toast('success', 'Lien du profil copié !');
                            }).catch(() => {
                              toast('error', 'Impossible de copier le lien');
                            });
                          }
                        : 'href' in item && item.href
                          ? () => router.push(item.href!)
                          : undefined
              }
            >
              <div className="flex items-center gap-3">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                  style={{
                    background:
                      'action' in item && item.action === 'discord'
                        ? 'rgba(88,101,242,0.1)'
                        : 'action' in item && item.action === 'install'
                          ? 'rgba(46,158,140,0.1)'
                          : 'action' in item && item.action === 'export-data'
                            ? 'rgba(212,173,74,0.1)'
                            : 'action' in item && item.action === 'share-profile'
                              ? 'rgba(139,92,246,0.1)'
                              : 'rgba(255,255,255,0.05)',
                  }}
                >
                  <item.icon
                    size={18}
                    style={{
                      color:
                        'action' in item && item.action === 'discord'
                          ? '#5865f2'
                          : 'action' in item && item.action === 'install'
                            ? 'var(--accent)'
                            : 'action' in item && item.action === 'export-data'
                              ? '#d4ad4a'
                              : 'action' in item && item.action === 'share-profile'
                                ? '#a78bfa'
                                : 'var(--text-muted)',
                    }}
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{item.label}</h3>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{item.desc}</p>
                </div>
              </div>
            </Card>
          </motion.div>
        ))}
      </div>

      {/* Logout */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.4 }}
      >
        <Button
          variant="ghost"
          size="md"
          iconLeft={<LogOut size={16} />}
          onClick={handleLogout}
          className="w-full"
        >
          Se déconnecter
        </Button>
      </motion.div>

      {/* Edit Profile Modal */}
      <Modal
        isOpen={showEditProfile}
        onClose={() => setShowEditProfile(false)}
        title="Modifier le profil"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Nom d&apos;affichage
            </label>
            <input
              type="text"
              value={editDisplayName}
              onChange={(e) => setEditDisplayName(e.target.value)}
              className="w-full rounded-xl px-4 py-3 text-sm outline-none transition-all"
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-light)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Nom d&apos;utilisateur
            </label>
            <input
              type="text"
              value={editUsername}
              onChange={(e) => setEditUsername(e.target.value)}
              className="w-full rounded-xl px-4 py-3 text-sm outline-none transition-all"
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-light)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
          <AnimatePresence>
            {editError && (
              <motion.p
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="text-xs"
                style={{ color: '#f87171' }}
              >
                {editError}
              </motion.p>
            )}
          </AnimatePresence>
          <div className="flex gap-2">
            <Button variant="secondary" size="md" onClick={() => setShowEditProfile(false)} className="flex-1">
              Annuler
            </Button>
            <Button variant="primary" size="md" iconLeft={<Save size={14} />} onClick={handleSaveProfile} className="flex-1">
              Enregistrer
            </Button>
          </div>
        </div>
      </Modal>

      {/* Change Password Modal */}
      <Modal
        isOpen={showChangePassword}
        onClose={() => setShowChangePassword(false)}
        title="Changer le mot de passe"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Ancien mot de passe
            </label>
            <input
              type="password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              className="w-full rounded-xl px-4 py-3 text-sm outline-none transition-all"
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-light)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Nouveau mot de passe
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl px-4 py-3 text-sm outline-none transition-all"
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-light)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Confirmer le mot de passe
            </label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl px-4 py-3 text-sm outline-none transition-all"
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-light)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
          <AnimatePresence>
            {passwordError && (
              <motion.p
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="text-xs"
                style={{ color: '#f87171' }}
              >
                {passwordError}
              </motion.p>
            )}
            {passwordSuccess && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="flex items-center gap-2 text-xs"
                style={{ color: '#3aaa60' }}
              >
                <Check size={14} />
                Mot de passe modifié avec succès
              </motion.div>
            )}
          </AnimatePresence>
          <div className="flex gap-2">
            <Button variant="secondary" size="md" onClick={() => setShowChangePassword(false)} className="flex-1">
              Annuler
            </Button>
            <Button variant="primary" size="md" iconLeft={<Lock size={14} />} onClick={handleChangePassword} className="flex-1">
              Changer
            </Button>
          </div>
        </div>
      </Modal>

      {/* Install Guide Modal */}
      <InstallGuide isOpen={showGuide} onClose={closeGuide} />
    </div>
    </AuthGuard>
  );
}
