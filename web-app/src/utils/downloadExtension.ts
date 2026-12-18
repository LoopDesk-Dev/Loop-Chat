import JSZip from 'jszip';

interface BundleResponse {
  files?: Array<{ path: string; base64: string }>;
}

function hasZipMagicHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length > 22 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

async function buildZipFromBundleEndpoint(): Promise<Blob> {
  const res = await fetch('/api/extension/bundle', {
    cache: 'no-store',
    credentials: 'same-origin'
  });

  if (!res.ok) {
    throw new Error('No se pudieron obtener los archivos de la extensión.');
  }

  const data = (await res.json()) as BundleResponse;
  const files = Array.isArray(data.files) ? data.files : [];
  if (files.length === 0) {
    throw new Error('El paquete de la extensión está vacío.');
  }

  const zip = new JSZip();
  for (const item of files) {
    if (item.path && typeof item.base64 === 'string') {
      zip.file(item.path, item.base64, { base64: true });
    }
  }

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'DOS'
  });
}

async function getVerifiedExtensionZipBlob(): Promise<Blob> {
  try {
    const res = await fetch('/api/extension/download', {
      cache: 'no-store',
      credentials: 'same-origin'
    });

    if (res.ok) {
      const buffer = await res.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      if (hasZipMagicHeader(bytes)) {
        const parsed = await JSZip.loadAsync(bytes);
        if (parsed.file('manifest.json')) {
          return new Blob([bytes], { type: 'application/zip' });
        }
      }
    }
  } catch {
    // Fall back to constructing the ZIP client-side from /api/extension/bundle
  }

  return buildZipFromBundleEndpoint();
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 15_000);
}

export async function downloadExtensionZip(): Promise<void> {
  const blob = await getVerifiedExtensionZipBlob();
  triggerBlobDownload(blob, 'Loop-Chat-Extension-v1.2.1.zip');
}

export async function downloadGitHubRepoZip(): Promise<void> {
  const res = await fetch('/api/github/download-repo', {
    cache: 'no-store',
    credentials: 'same-origin'
  });
  if (!res.ok) {
    throw new Error('No se pudo generar el ZIP del repositorio GitHub.');
  }
  const buffer = await res.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (!hasZipMagicHeader(bytes)) {
    throw new Error('El paquete del repositorio GitHub recibido no es un ZIP válido.');
  }
  const parsed = await JSZip.loadAsync(bytes);
  if (!parsed.file('README.md') || !parsed.file('extension/manifest.json')) {
    throw new Error('Faltan archivos esenciales en el ZIP de GitHub.');
  }
  triggerBlobDownload(new Blob([bytes], { type: 'application/zip' }), 'Loop-Chat-GitHub-Repo-v1.2.1.zip');
}
