import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  GitBranch,
  RefreshCw,
  Terminal
} from 'lucide-react';
import type { ExtensionFileEntry, SystemInfo } from '../types/chat';

interface InstallGuideProps {
  systemInfo: SystemInfo | null;
  onDownloadZip: () => void;
  onDownloadGitHubZip: () => void;
  downloadingZip?: boolean;
  downloadingRepoZip?: boolean;
}

interface GithubUpdateResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseUrl: string;
  downloadUrl: string;
  repoUrl: string;
  source: string;
  checkedAt: number;
}

const REPO_TREE = `LoopDesk-Dev/Loop-Chat/ (v1.2.0)
├── README.md                    ← Guía paso a paso y orden de subida a GitHub
├── updates.xml                  ← Manifiesto de actualización automática Chromium/Opera/Edge
├── updates.json                 ← Manifiesto de actualización automática Firefox
├── extension/                   ← Carpeta lista para cargar descomprimida en cualquier navegador
│   ├── manifest.json            ← "version": "1.2.0" (subir a 1.2.1 al lanzar update)
│   ├── content-overlay.js       ← Panel flotante movible, estirable, sin botón cerrar/compacto
│   ├── background.js            ← Adaptador browser/chrome + buscador de updates GitHub
│   ├── popup.html
│   ├── popup.css                ← Oscuro (Negro + Azul) y Claro (Blanco + Naranja)
│   ├── popup.js                 ← Amigos, Equipos, #general, Mini-grupos, Foros, Motes, Pings
│   └── icons/
│       ├── icon16.png, icon48.png, icon128.png
│       ├── logo-dark.png        ← Logo modo oscuro
│       └── logo-light.png       ← Logo modo claro
├── lan-hub/                     ← Servidor LAN compartido (Linux + Windows, 30+ PCs)
│   ├── loop-chat-hub.mjs        ← Servidor Node.js sin dependencias (IPs privadas ocultas)
│   ├── iniciar-host-mac-linux.sh← Script Linux / macOS
│   └── iniciar-host-windows.bat ← Script Windows
└── web-app/                     ← Código fuente completo de la web y backend Node/Express
    ├── package.json
    ├── server.ts
    └── src/`;

export function InstallGuide({
  systemInfo,
  onDownloadZip,
  onDownloadGitHubZip,
  downloadingZip = false,
  downloadingRepoZip = false
}: InstallGuideProps) {
  const [files, setFiles] = useState<ExtensionFileEntry[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('manifest.json');
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedTree, setCopiedTree] = useState(false);
  const [updateCheck, setUpdateCheck] = useState<GithubUpdateResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/extension/files')
      .then((res) => res.json())
      .then((data: { files?: ExtensionFileEntry[] }) => {
        if (!active) return;
        const list = Array.isArray(data.files) ? data.files : [];
        setFiles(list);
        if (list.length > 0) {
          setSelectedPath(list[0].path);
        }
      })
      .catch(() => {
        if (!active) return;
        setFiles([]);
      })
      .finally(() => {
        if (active) setLoadingFiles(false);
      });

    fetch('/api/github/check-update')
      .then((res) => res.json())
      .then((data: GithubUpdateResult) => {
        if (active) setUpdateCheck(data);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const selectedFile = files.find((f) => f.path === selectedPath) || files[0] || null;

  const handleCopyFile = async (entry: ExtensionFileEntry) => {
    try {
      await navigator.clipboard.writeText(entry.content);
      setCopiedPath(entry.path);
      window.setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      // ignore
    }
  };

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText('node lan-hub/loop-chat-hub.mjs');
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleCopyTree = async () => {
    try {
      await navigator.clipboard.writeText(REPO_TREE);
      setCopiedTree(true);
      window.setTimeout(() => setCopiedTree(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleManualUpdateCheck = async () => {
    setCheckingUpdate(true);
    try {
      const res = await fetch('/api/github/check-update', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as GithubUpdateResult;
        setUpdateCheck(data);
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1240px] space-y-10 px-6 py-8">
      {/* Header with Dual ZIP Downloads */}
      <div className="flex flex-col justify-between gap-6 border-b border-slate-200 pb-8 lg:flex-row lg:items-end dark:border-zinc-800">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-100 sm:text-3xl text-balance">
            Descarga doble v1.2.0: Extensión + Repositorio GitHub
          </h1>
          <p className="mt-2.5 text-[15px] leading-relaxed text-zinc-600 dark:text-zinc-400">
            Descarga por separado el <strong className="font-semibold">ZIP de la Extensión</strong> (para instalar directo en Chrome, Opera, Edge, Firefox o Safari) y el <strong className="font-semibold">ZIP ordenado para GitHub</strong> con todo el proyecto listo para subir en orden.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onDownloadZip}
            disabled={downloadingZip}
            className="inline-flex items-center gap-2 rounded-lg bg-[#EA7D00] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#CF6D00] disabled:opacity-60 dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1] whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            {downloadingZip ? 'Empaquetando Extensión...' : 'ZIP Extensión v1.2.0'}
          </button>

          <button
            type="button"
            onClick={onDownloadGitHubZip}
            disabled={downloadingRepoZip}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-zinc-900 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <GitBranch className="h-4 w-4 text-[#EA7D00] dark:text-[#3B82F6]" />
            {downloadingRepoZip ? 'Generando Repo ZIP...' : 'ZIP GitHub Repo v1.2.0'}
          </button>
        </div>
      </div>

      {/* Browser & OS Compatibility Cards */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-zinc-800 dark:bg-[#0F1117]">
          <h2 className="text-base font-bold text-zinc-950 dark:text-zinc-100">
            01. Chrome, Opera, Edge y Brave
          </h2>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Funciona igual en Linux (Ubuntu/Debian/Arch/Fedora) y Windows
          </p>
          <ol className="mt-4 space-y-2.5 text-sm text-zinc-700 dark:text-zinc-300">
            <li>1. Descomprime <span className="font-mono text-xs">Loop-Chat-Extension-v1.2.0.zip</span>.</li>
            <li>2. Abre <span className="font-mono text-xs">chrome://extensions</span> (u <span className="font-mono text-xs">opera://extensions</span>).</li>
            <li>3. Activa <strong className="font-semibold">Modo de desarrollador</strong>.</li>
            <li>4. Pulsa <strong className="font-semibold">Cargar descomprimida</strong> y elige la carpeta extraída.</li>
          </ol>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-zinc-800 dark:bg-[#0F1117]">
          <h2 className="text-base font-bold text-zinc-950 dark:text-zinc-100">
            02. Firefox y Safari
          </h2>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Adaptador unificado MV3 multi-navegador
          </p>
          <ol className="mt-4 space-y-2.5 text-sm text-zinc-700 dark:text-zinc-300">
            <li>1. En Firefox entra en <span className="font-mono text-xs">about:debugging#/runtime/this-firefox</span>.</li>
            <li>2. Pulsa <strong className="font-semibold">Cargar complemento temporal</strong> y selecciona <span className="font-mono text-xs">manifest.json</span>.</li>
            <li>3. En Safari activa <strong className="font-semibold">Ajustes → Avanzado → Funciones de desarrollador</strong> y usa el convertidor Web Extension de Xcode sobre la carpeta de la extensión.</li>
          </ol>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-zinc-800 dark:bg-[#0F1117]">
          <h2 className="text-base font-bold text-zinc-950 dark:text-zinc-100">
            03. Servidor compartido LAN (30+ PCs)
          </h2>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Equipo actual: {systemInfo?.hostname || 'Local'}
          </p>
          <p className="mt-4 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
            En Linux o Windows ejecuta <span className="font-mono text-xs">lan-hub/iniciar-host-mac-linux.sh</span> (o <span className="font-mono text-xs">iniciar-host-windows.bat</span>) en un PC de la red:
          </p>
          <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950">
            <code className="flex items-center gap-2 truncate font-mono text-xs text-zinc-800 dark:text-zinc-200">
              <Terminal className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              node lan-hub/loop-chat-hub.mjs
            </code>
            <button
              type="button"
              onClick={handleCopyCommand}
              className="shrink-0 rounded-md border border-slate-200 bg-white p-1.5 text-zinc-600 hover:text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
              title="Copiar comando"
            >
              {copiedCmd ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </section>

      {/* GitHub Repo Structure & Order + Update Status */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-zinc-800 dark:bg-[#0F1117]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-[#EA7D00] dark:text-[#3B82F6]" />
              <h2 className="text-base font-bold text-zinc-950 dark:text-zinc-100">
                Orden exacto para subir el ZIP a GitHub
              </h2>
            </div>
            <button
              type="button"
              onClick={handleCopyTree}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {copiedTree ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedTree ? 'Estructura copiada' : 'Copiar estructura'}
            </button>
          </div>

          <pre className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-zinc-100 dark:border-zinc-800">
            <code>{REPO_TREE}</code>
          </pre>

          <ol className="mt-4 space-y-1.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
            <li>1. Descomprime <span className="font-mono text-zinc-800 dark:text-zinc-200">Loop-Chat-GitHub-Repo-v1.2.0.zip</span> y sube primero <span className="font-mono">README.md</span>, <span className="font-mono">updates.xml</span> y <span className="font-mono">updates.json</span> a la raíz de <span className="font-mono">main</span>.</li>
            <li>2. Sube las carpetas <span className="font-mono">extension/</span>, <span className="font-mono">lan-hub/</span> y <span className="font-mono">web-app/</span> tal como vienen ordenadas en el ZIP.</li>
            <li>3. Crea un Release en GitHub con el tag <span className="font-mono text-zinc-800 dark:text-zinc-200">v1.2.0</span> y adjunta <span className="font-mono text-zinc-800 dark:text-zinc-200">Loop-Chat-Extension-v1.2.0.zip</span> para que todos los usuarios reciban la actualización automática.</li>
          </ol>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-zinc-800 dark:bg-[#0F1117]">
          <div>
            <h2 className="text-base font-bold text-zinc-950 dark:text-zinc-100">
              Estado de actualizaciones en GitHub
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Origen: github.com/LoopDesk-Dev/Loop-Chat
            </p>

            <div className="mt-5 space-y-3 border-y border-slate-200 py-4 text-sm dark:border-zinc-800">
              <div className="flex items-center justify-between">
                <span className="text-zinc-600 dark:text-zinc-400">Versión actual</span>
                <span className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-zinc-100">
                  v{updateCheck?.currentVersion || '1.2.0'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-600 dark:text-zinc-400">Última en GitHub</span>
                <span className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-zinc-100">
                  v{updateCheck?.latestVersion || '1.2.0'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-600 dark:text-zinc-400">Estado</span>
                <span
                  className={`font-semibold ${
                    updateCheck?.hasUpdate
                      ? 'text-[#EA7D00] dark:text-[#3B82F6]'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {updateCheck?.hasUpdate ? 'Actualización disponible' : 'Al día'}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleManualUpdateCheck}
              disabled={checkingUpdate}
              className="inline-flex items-center gap-2 rounded-lg bg-[#EA7D00] px-4 py-2 text-xs font-semibold text-white hover:bg-[#CF6D00] disabled:opacity-50 dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
              Comprobar GitHub ahora
            </button>
            <a
              href="https://github.com/LoopDesk-Dev/Loop-Chat"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Abrir repositorio
            </a>
          </div>
        </div>
      </section>

      {/* Extension Source Files Inspector */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-[#0F1117]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-zinc-800">
          <div>
            <h2 className="text-base font-bold text-zinc-950 dark:text-zinc-100">
              Archivos incluidos en Loop-Chat-Extension-v1.2.0.zip
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Inspecciona o copia cualquier archivo de la extensión o del servidor LAN
            </p>
          </div>
          {selectedFile && (
            <button
              type="button"
              onClick={() => handleCopyFile(selectedFile)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              {copiedPath === selectedFile.path ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copiado
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copiar {selectedFile.path}
                </>
              )}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12">
          <div className="border-b border-slate-200 bg-slate-50 p-3 md:col-span-4 md:border-r md:border-b-0 lg:col-span-3 dark:border-zinc-800 dark:bg-[#09090B]">
            {loadingFiles ? (
              <p className="p-3 text-xs text-zinc-500 dark:text-zinc-400">Cargando archivos...</p>
            ) : (
              <div className="space-y-1">
                {files.map((file) => {
                  const active = file.path === selectedFile?.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedPath(file.path)}
                      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[#EA7D00] text-white dark:bg-[#1374F6]'
                          : 'text-zinc-700 hover:bg-slate-200/60 dark:text-zinc-300 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate font-mono">{file.path}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="min-w-0 md:col-span-8 lg:col-span-9">
            {selectedFile ? (
              <div className="flex h-full flex-col">
                <div className="border-b border-slate-200 bg-white px-5 py-3 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-[#0F1117] dark:text-zinc-400">
                  {selectedFile.description}
                </div>
                <pre className="max-h-[460px] overflow-auto bg-zinc-950 p-5 font-mono text-xs leading-relaxed text-zinc-100">
                  <code>{selectedFile.content}</code>
                </pre>
              </div>
            ) : (
              <div className="p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
                Selecciona un archivo para ver su contenido.
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
