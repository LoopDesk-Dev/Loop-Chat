import React, { useState } from 'react';
import { Camera, Moon, Sun, Trash2 } from 'lucide-react';
import { AVATAR_PRESETS } from '../utils/avatarPresets';
import { resizeImageToAvatar, UserAvatar } from './UserAvatar';

interface OnboardingGateProps {
  hostname: string;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onComplete: (username: string, avatarUrl?: string) => void;
}

export function OnboardingGate({
  hostname,
  theme,
  onToggleTheme,
  onComplete
}: OnboardingGateProps) {
  const [username, setUsername] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);

  const logoSrc =
    theme === 'dark'
      ? '/assets/aistudio/LoopChat01_f29c3a21.png'
      : '/assets/aistudio/LoopChat02_71bba67c.png';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    try {
      const dataUrl = await resizeImageToAvatar(file);
      setAvatarUrl(dataUrl);
    } catch {
      setUploadError('No se pudo procesar la imagen. Prueba con PNG o JPG.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = username.trim();
    if (!cleaned) return;
    onComplete(cleaned, avatarUrl || undefined);
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10 dark:bg-zinc-950">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-7 dark:border-zinc-800 dark:bg-[#0F1117]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src={logoSrc}
              alt="Logo de Loop Chat"
              referrerPolicy="no-referrer"
              className="h-10 w-10 shrink-0 object-contain"
            />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-zinc-950 dark:text-zinc-100">
                Bienvenido a Loop Chat
              </h1>
              <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                Tu identificador se asigna automáticamente (Anonimo_XXXXX) y puedes editarlo cuando quieras.
              </p>
            </div>
          </div>
          <div className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-zinc-700 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => {
                if (theme !== 'dark') onToggleTheme();
              }}
              aria-pressed={theme === 'dark'}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                theme === 'dark'
                  ? 'bg-[#1374F6] text-white'
                  : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              <Moon className="h-3 w-3" />
              Oscuro
            </button>
            <button
              type="button"
              onClick={() => {
                if (theme !== 'light') onToggleTheme();
              }}
              aria-pressed={theme === 'light'}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                theme === 'light'
                  ? 'bg-[#EA7D00] text-white'
                  : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              <Sun className="h-3 w-3" />
              Claro
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <div className="space-y-3 border-y border-slate-200 py-4 dark:border-zinc-800">
            <div className="flex items-center gap-4">
              <UserAvatar name={username || hostname} avatarUrl={avatarUrl} size="lg" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-200">
                  Icono o foto de perfil
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800">
                    <Camera className="h-3.5 w-3.5" />
                    Subir imagen
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                  {avatarUrl && (
                    <button
                      type="button"
                      onClick={() => setAvatarUrl('')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-zinc-600 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Quitar
                    </button>
                  )}
                </div>
                {uploadError && <p className="text-xs text-red-600 dark:text-red-400">{uploadError}</p>}
              </div>
            </div>

            <div className="grid grid-cols-8 gap-1.5">
              {AVATAR_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setAvatarUrl(preset.dataUrl)}
                  title={preset.label}
                  className={`flex items-center justify-center rounded-lg border p-1 transition-colors ${
                    avatarUrl === preset.dataUrl
                      ? 'border-[#EA7D00] bg-orange-50 dark:border-[#1374F6] dark:bg-[#1374F6]/20'
                      : 'border-slate-200 hover:border-slate-300 dark:border-zinc-800 dark:hover:border-zinc-700'
                  }`}
                >
                  <img src={preset.dataUrl} alt={preset.label} className="h-7 w-7 rounded-md" />
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="onboarding-username"
              className="block text-xs font-semibold text-zinc-800 dark:text-zinc-300"
            >
              Nombre de usuario (obligatorio)
            </label>
            <input
              id="onboarding-username"
              type="text"
              maxLength={32}
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={`Ej. Carlos o ${hostname}`}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-zinc-950 outline-none focus:border-[#EA7D00] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-[#1374F6]"
              autoFocus
            />
            <div className="mt-2 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>
                Equipo detectado: <span className="font-mono">{hostname}</span>
              </span>
              <button
                type="button"
                onClick={() => setUsername(hostname)}
                className="font-semibold text-[#EA7D00] hover:underline dark:text-[#3B82F6]"
              >
                Usar nombre del PC
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={!username.trim()}
            className="w-full rounded-lg bg-[#EA7D00] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#CF6D00] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1]"
          >
            Entrar a Loop Chat
          </button>
        </form>
      </div>
    </div>
  );
}
