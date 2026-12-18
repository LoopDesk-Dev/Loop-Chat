/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { Download, GitBranch } from 'lucide-react';
import { useLoopChat } from './hooks/useLoopChat';
import { ChatWorkspace } from './components/ChatWorkspace';
import { ForumsView } from './components/ForumsView';
import { ExtensionPreview } from './components/ExtensionPreview';
import { InstallGuide } from './components/InstallGuide';
import { OnboardingGate } from './components/OnboardingGate';
import { downloadExtensionZip, downloadGitHubRepoZip } from './utils/downloadExtension';
import { readPersistedValue, writePersistedValue } from './utils/cookies';

type AppView = 'extension' | 'chat' | 'forums' | 'install';

export default function App() {
  const [view, setView] = useState<AppView>('extension');
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [downloadingRepoZip, setDownloadingRepoZip] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return readPersistedValue('loop_chat_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    const isLight = theme === 'light';
    document.documentElement.classList.toggle('dark', !isLight);
    document.documentElement.classList.toggle('light', isLight);
    document.documentElement.style.colorScheme = isLight ? 'only light' : 'dark';
    const meta = document.getElementById('colorSchemeMeta') || document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.setAttribute('content', isLight ? 'only light' : 'dark');
    }
    try {
      writePersistedValue('loop_chat_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const mainChat = useLoopChat({
    storagePrefix: 'loop_main_web',
    defaultBrowserLabel:
      typeof navigator !== 'undefined' && navigator.userAgent.includes('Firefox')
        ? 'Firefox'
        : 'Navegador Web',
    requireOnboarding: false
  });

  const handleDownloadExtension = async () => {
    if (downloadingZip) return;
    setDownloadingZip(true);
    setDownloadError(null);
    try {
      await downloadExtensionZip();
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'No se pudo descargar el ZIP de la extensión.'
      );
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleDownloadGitHubRepo = async () => {
    if (downloadingRepoZip) return;
    setDownloadingRepoZip(true);
    setDownloadError(null);
    try {
      await downloadGitHubRepoZip();
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'No se pudo descargar el ZIP del repositorio GitHub.'
      );
    } finally {
      setDownloadingRepoZip(false);
    }
  };

  const logoSrc =
    theme === 'dark'
      ? '/assets/aistudio/LoopChat01_f29c3a21.png'
      : '/assets/aistudio/LoopChat02_71bba67c.png';

  if (!mainChat.onboarded) {
    return (
      <OnboardingGate
        hostname={mainChat.hostname}
        theme={theme}
        onToggleTheme={toggleTheme}
        onComplete={mainChat.completeOnboarding}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Three-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white dark:border-zinc-800 dark:bg-[#0C0E14]">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-6 px-6">
          {/* Zone 1: Brand + Official Logo */}
          <a
            href="#extension"
            onClick={(e) => {
              e.preventDefault();
              setView('extension');
            }}
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-zinc-950 dark:text-zinc-100 whitespace-nowrap shrink-0"
          >
            <img
              src={logoSrc}
              alt="Loop Chat"
              referrerPolicy="no-referrer"
              className="h-7 w-7 object-contain"
            />
            <span>Loop Chat</span>
          </a>

          {/* Zone 2: Navigation links */}
          <nav
            className="flex items-center gap-6 overflow-x-auto text-sm font-medium"
            aria-label="Navegación principal"
          >
            <button
              type="button"
              onClick={() => setView('extension')}
              className={`border-b-2 py-5 transition-colors whitespace-nowrap shrink-0 ${
                view === 'extension'
                  ? 'border-[#EA7D00] text-zinc-950 dark:border-[#1374F6] dark:text-zinc-100'
                  : 'border-transparent text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Extensión sobre web
            </button>
            <button
              type="button"
              onClick={() => setView('chat')}
              className={`border-b-2 py-5 transition-colors whitespace-nowrap shrink-0 ${
                view === 'chat'
                  ? 'border-[#EA7D00] text-zinc-950 dark:border-[#1374F6] dark:text-zinc-100'
                  : 'border-transparent text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Chat en red
            </button>
            <button
              type="button"
              onClick={() => setView('forums')}
              className={`border-b-2 py-5 transition-colors whitespace-nowrap shrink-0 ${
                view === 'forums'
                  ? 'border-[#EA7D00] text-zinc-950 dark:border-[#1374F6] dark:text-zinc-100'
                  : 'border-transparent text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Foros ({mainChat.forums.length})
            </button>
            <button
              type="button"
              onClick={() => setView('install')}
              className={`border-b-2 py-5 transition-colors whitespace-nowrap shrink-0 ${
                view === 'install'
                  ? 'border-[#EA7D00] text-zinc-950 dark:border-[#1374F6] dark:text-zinc-100'
                  : 'border-transparent text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Descargar y GitHub
            </button>
          </nav>

          {/* Zone 3: Dual Download CTAs */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadExtension}
              disabled={downloadingZip}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA7D00] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#CF6D00] disabled:opacity-60 dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              {downloadingZip ? 'Empaquetando...' : 'ZIP Extensión'}
            </button>
            <button
              type="button"
              onClick={handleDownloadGitHubRepo}
              disabled={downloadingRepoZip}
              className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 transition-colors hover:bg-slate-50 disabled:opacity-60 sm:inline-flex dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
            >
              <GitBranch className="h-3.5 w-3.5" />
              {downloadingRepoZip ? 'Generando...' : 'ZIP GitHub'}
            </button>
          </div>
        </div>
        {downloadError && (
          <div className="border-t border-red-200 bg-red-50 px-6 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {downloadError}
          </div>
        )}
      </header>

      {/* Active View */}
      {view === 'extension' && (
        <ExtensionPreview
          theme={theme}
          onToggleTheme={toggleTheme}
          onGoToWorkspace={() => setView('chat')}
          onGoToInstall={() => setView('install')}
          onDownloadZip={handleDownloadExtension}
          onDownloadGitHubZip={handleDownloadGitHubRepo}
          downloadingZip={downloadingZip}
          downloadingRepoZip={downloadingRepoZip}
        />
      )}

      {view === 'chat' && (
        <ChatWorkspace
          theme={theme}
          onToggleTheme={toggleTheme}
          selfId={mainChat.selfId}
          selfIp={mainChat.selfIp}
          connected={mainChat.connected}
          hubUrl={mainChat.hubUrl}
          hubError={mainChat.hubError}
          systemInfo={mainChat.systemInfo}
          hostname={mainChat.hostname}
          username={mainChat.username}
          bio={mainChat.bio}
          avatarUrl={mainChat.avatarUrl}
          bannerColor={mainChat.bannerColor}
          nameColor={mainChat.nameColor}
          presenceStatus={mainChat.presenceStatus}
          dndEnabled={mainChat.dndEnabled}
          profileError={mainChat.profileError}
          friendError={mainChat.friendError}
          hostSession={mainChat.hostSession}
          peers={mainChat.peers}
          groupMessages={mainChat.groupMessages}
          dmMessages={mainChat.dmMessages}
          miniGroups={mainChat.miniGroups}
          friendRequests={mainChat.friendRequests}
          forums={mainChat.forums}
          typingByTarget={mainChat.typingByTarget}
          p2pStatusByPeer={mainChat.p2pStatusByPeer}
          nicknamesByPeerId={mainChat.nicknamesByPeerId}
          pinCategories={mainChat.pinCategories}
          closedDmIds={mainChat.closedDmIds}
          lastActivityByDm={mainChat.lastActivityByDm}
          unreadByChannel={mainChat.unreadByChannel}
          unreadSenders={mainChat.unreadSenders}
          pingAlert={mainChat.pingAlert}
          onDismissPingAlert={mainChat.dismissPingAlert}
          onUpdateProfile={mainChat.updateProfile}
          onUpdatePresence={mainChat.updatePresenceStatus}
          onResetUsername={mainChat.resetToHostname}
          onStartHosting={mainChat.startHosting}
          onStopHosting={mainChat.stopHosting}
          onConnectIp={mainChat.connectToHubAddress}
          onResetHub={mainChat.resetHubAddress}
          onStartP2P={mainChat.startP2PSession}
          onSendGroup={mainChat.sendGroupMessage}
          onSendDm={mainChat.sendDirectMessage}
          onCreateMiniGroup={mainChat.createMiniGroup}
          onUpdateMiniGroup={mainChat.updateMiniGroup}
          onSendMiniGroupMessage={mainChat.sendMiniGroupMessage}
          onSendFriendRequest={mainChat.sendFriendRequest}
          onRespondFriendRequest={mainChat.respondFriendRequest}
          onRemoveFriend={mainChat.removeFriend}
          onPingPeer={mainChat.pingPeer}
          onCreateForum={mainChat.createForum}
          onPostInForum={mainChat.postInForum}
          onToggleReaction={mainChat.toggleReaction}
          onTyping={mainChat.notifyTyping}
          onMarkChannelRead={mainChat.markChannelRead}
          onSetLocalNickname={mainChat.setLocalNickname}
          onCreatePinCategory={mainChat.createPinCategory}
          onTogglePeerInCategory={mainChat.togglePeerInCategory}
          onCloseDm={mainChat.closeDm}
          onReopenDm={mainChat.reopenDm}
          onOpenExtensionPreview={() => setView('extension')}
        />
      )}

      {view === 'forums' && (
        <ForumsView
          selfId={mainChat.selfId}
          forums={mainChat.forums}
          connected={mainChat.connected}
          onCreateForum={mainChat.createForum}
          onPostReply={mainChat.postInForum}
          onToggleReaction={mainChat.toggleReaction}
        />
      )}

      {view === 'install' && (
        <InstallGuide
          systemInfo={mainChat.systemInfo}
          onDownloadZip={handleDownloadExtension}
          onDownloadGitHubZip={handleDownloadGitHubRepo}
          downloadingZip={downloadingZip}
          downloadingRepoZip={downloadingRepoZip}
        />
      )}
    </div>
  );
}
