import type { ChatAttachment } from '../types/chat';

export const QUICK_EMOJIS = [
  '👍',
  '❤️',
  '😂',
  '🔥',
  '👀',
  '🎉',
  '🚀',
  '👏',
  '😮',
  '🤔',
  '✅',
  '💯',
  '😎',
  '🙏',
  '⚡',
  '💡'
];

export const REACTION_CHOICES = ['👍', '❤️', '😂', '🔥', '👀'];

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

function compressImageFile(file: File): Promise<ChatAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      if (file.type === 'image/gif' && rawUrl.length <= 550_000) {
        resolve({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          kind: 'image',
          name: file.name || 'imagen.gif',
          mime: file.type,
          size: file.size || rawUrl.length,
          dataUrl: rawUrl
        });
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no válido.'));
      img.onload = () => {
        const maxSide = 960;
        let width = img.width;
        let height = img.height;
        if (width > maxSide || height > maxSide) {
          if (width >= height) {
            height = Math.max(1, Math.round((height * maxSide) / width));
            width = maxSide;
          } else {
            width = Math.max(1, Math.round((width * maxSide) / height));
            height = maxSide;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas no disponible.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        let dataUrl = canvas.toDataURL(outMime, 0.82);
        if (dataUrl.length > 520_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        }
        resolve({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          kind: 'image',
          name: file.name || 'imagen.jpg',
          mime: dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
          size: Math.round(dataUrl.length * 0.75),
          dataUrl
        });
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export async function processSelectedFiles(
  files: FileList | File[],
  existingCount = 0
): Promise<{ attachments: ChatAttachment[]; error: string | null }> {
  const list = Array.from(files);
  const out: ChatAttachment[] = [];
  let error: string | null = null;

  for (const file of list) {
    if (existingCount + out.length >= 3) {
      error = 'Máximo 3 adjuntos por mensaje.';
      break;
    }

    if (file.type.startsWith('image/')) {
      try {
        const imgAtt = await compressImageFile(file);
        out.push(imgAtt);
      } catch {
        error = `No se pudo procesar la imagen ${file.name}.`;
      }
      continue;
    }

    if (file.size > 400 * 1024) {
      error = `El archivo "${file.name}" supera el límite rápido LAN de 400 KB.`;
      continue;
    }

    try {
      const dataUrl = await readAsDataUrl(file);
      if (dataUrl.length > 580_000) {
        error = `El archivo "${file.name}" es demasiado grande para enviarlo en directo.`;
        continue;
      }
      out.push({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: 'file',
        name: file.name || 'archivo',
        mime: file.type || 'application/octet-stream',
        size: file.size || 0,
        dataUrl
      });
    } catch {
      error = `No se pudo leer ${file.name}.`;
    }
  }

  return { attachments: out, error };
}
