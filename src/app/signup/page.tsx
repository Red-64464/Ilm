'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Eye, EyeOff, LockKeyhole, User, UserPlus } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useAuth } from '@/contexts/AuthContext';
import AuthFrame from '@/components/auth/AuthFrame';

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
      <path fill="#4285F4" d="M21.6 12.23c0-.78-.07-1.53-.2-2.23H12v4.22h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.32 2.98-7.52Z" />
      <path fill="#34A853" d="M12 22c2.7 0 4.97-.9 6.62-2.45l-3.24-2.51c-.9.6-2.05.96-3.38.96-2.6 0-4.8-1.75-5.58-4.11H3.08v2.6A10 10 0 0 0 12 22Z" />
      <path fill="#FBBC05" d="M6.42 13.89A6.02 6.02 0 0 1 6.1 12c0-.65.11-1.29.32-1.89v-2.6H3.08A10 10 0 0 0 2 12c0 1.61.39 3.14 1.08 4.49l3.34-2.6Z" />
      <path fill="#EA4335" d="M12 6c1.47 0 2.78.5 3.82 1.5l2.87-2.87A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.92 5.51l3.34 2.6C7.2 7.75 9.4 6 12 6Z" />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden="true">
      <path d="M16.37 1.73c0 1.16-.43 2.2-1.28 3.12-.94 1-2.04 1.58-3.17 1.49-.14-1.11.39-2.27 1.22-3.19.88-.97 2.28-1.7 3.23-1.42ZM20.5 17.2c-.53 1.22-.78 1.76-1.46 2.84-.95 1.45-2.28 3.26-3.94 3.28-1.47.02-1.85-.96-3.84-.95-1.99.01-2.41.98-3.88.96-1.65-.02-2.91-1.65-3.86-3.1-2.66-4.06-2.94-8.82-1.3-11.35 1.16-1.8 2.99-2.85 4.72-2.85 1.77 0 2.88.97 4.34.97 1.42 0 2.28-.97 4.33-.97 1.55 0 3.18.84 4.34 2.3-3.82 2.1-3.2 7.56.55 8.87Z" />
    </svg>
  );
}

export default function SignupPage() {
  const router = useRouter();
  const { signup } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (password.length < 6) {
      setError('Le mot de passe doit contenir au moins 6 caracteres');
      return;
    }

    setLoading(true);
    try {
      await signup({ username, password, displayName });
      router.push('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'inscription");
    } finally {
      setLoading(false);
    }
  };

  const showSocialUnavailable = () => {
    setError("Inscription sociale pas encore activee. Cree ton compte avec un identifiant pour l'instant.");
  };

  return (
    <AuthFrame
      title="Creer ton compte"
      subtitle="Organise tes cours, tes rappels et ta progression dans un espace personnel."
      switchText="Deja un compte ?"
      switchHref="/login"
      switchLabel="Se connecter"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <label className="block">
          <span className="mb-2 block text-sm font-semibold text-[#344054]">Nom affiche</span>
          <div className="flex h-[54px] items-center gap-3 rounded-2xl border border-[#d0d5dd] bg-white px-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition focus-within:border-[#12a393] focus-within:ring-4 focus-within:ring-[#12a393]/10">
            <User size={18} className="text-[#98a2b3]" />
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="ton nom ou pseudonyme"
              required
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-[#101828] outline-none placeholder:text-[#98a2b3]"
            />
          </div>
        </label>

        <label className="block">
          <span className="mb-2 block text-sm font-semibold text-[#344054]">Nom d'utilisateur</span>
          <div className="flex h-[54px] items-center gap-3 rounded-2xl border border-[#d0d5dd] bg-white px-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition focus-within:border-[#12a393] focus-within:ring-4 focus-within:ring-[#12a393]/10">
            <UserPlus size={18} className="text-[#98a2b3]" />
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="choisis un identifiant"
              required
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-[#101828] outline-none placeholder:text-[#98a2b3]"
            />
          </div>
        </label>

        <label className="block">
          <span className="mb-2 block text-sm font-semibold text-[#344054]">Mot de passe</span>
          <div className="flex h-[54px] items-center gap-3 rounded-2xl border border-[#d0d5dd] bg-white px-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition focus-within:border-[#12a393] focus-within:ring-4 focus-within:ring-[#12a393]/10">
            <LockKeyhole size={18} className="text-[#98a2b3]" />
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="minimum 6 caracteres"
              required
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-[#101828] outline-none placeholder:text-[#98a2b3]"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="rounded-lg p-1.5 text-[#98a2b3] transition hover:bg-[#f2f4f7] hover:text-[#344054]"
              aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </label>

        {error && (
          <motion.p
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {error}
          </motion.p>
        )}

        <Button type="submit" variant="primary" size="lg" loading={loading} iconLeft={<UserPlus size={18} />} className="h-[54px] w-full rounded-2xl">
          Creer mon compte
        </Button>
      </form>

      <div className="my-4 flex items-center gap-4">
        <div className="h-px flex-1 bg-[#eaecf0]" />
        <span className="text-xs font-medium text-[#98a2b3]">ou s'inscrire avec</span>
        <div className="h-px flex-1 bg-[#eaecf0]" />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={showSocialUnavailable}
          className="flex h-[50px] items-center justify-center gap-2 rounded-2xl border border-[#d0d5dd] bg-white text-sm font-semibold text-[#344054] shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition hover:border-[#b8c0cc] hover:bg-[#f9fafb]"
        >
          <GoogleIcon />
          Google
        </button>
        <button
          type="button"
          onClick={showSocialUnavailable}
          className="flex h-[50px] items-center justify-center gap-2 rounded-2xl border border-[#d0d5dd] bg-white text-sm font-semibold text-[#344054] shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition hover:border-[#b8c0cc] hover:bg-[#f9fafb]"
        >
          <AppleIcon />
          Apple
        </button>
      </div>
    </AuthFrame>
  );
}
