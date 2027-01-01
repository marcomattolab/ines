import JSZip from 'jszip';

/**
 * Vosk-browser loads models as gzipped tar archives, but the official Vosk
 * models are distributed as `.zip`. These helpers convert the Italian small
 * model (zip) into the tar.gz format expected by the library, entirely in the
 * browser, and cache the result in IndexedDB so the download/conversion only
 * happens once.
 *
 * Everything is pure and framework-free so it can be unit-tested in isolation.
 */

/** Official Vosk Italian small model (~48 MB zip). */
export const VOSK_IT_MODEL_ZIP_URL =
  'https://alphacephei.com/vosk/models/vosk-model-small-it-0.22.zip';

const DB_NAME = 'InesSttCacheDB';
const STORE = 'models';
const VOSK_MODEL_CACHE_KEY = 'vosk_model_it_tar_gz';

/** Formats a number as a NUL-terminated octal field of the given byte width. */
export function toOctal(value: number, width: number): string {
  return value.toString(8).padStart(width - 1, '0') + '\0';
}

/** Builds a single 512-byte POSIX ustar header for a tar entry. */
export function buildTarHeader(name: string, size: number, isDir: boolean): Uint8Array {
  const header = new Uint8Array(512);
  const encoder = new TextEncoder();
  const put = (offset: number, value: string): void => {
    const bytes = encoder.encode(value);
    header.set(bytes.subarray(0, Math.min(bytes.length, 512 - offset)), offset);
  };

  put(0, name.slice(0, 100));
  put(100, isDir ? '0000755\0' : '0000644\0');
  put(108, '0000000\0');
  put(116, '0000000\0');
  put(124, toOctal(size, 12));
  put(136, toOctal(0, 12)); // mtime
  put(148, '        '); // checksum placeholder
  header[156] = isDir ? 0x35 : 0x30; // typeflag: '5' dir, '0' file
  put(257, 'ustar\0');
  put(263, '00');

  let sum = 0;
  for (let i = 0; i < 512; i++) sum += header[i];
  put(148, toOctal(sum, 8));
  return header;
}

export interface TarEntry {
  name: string;
  data: Uint8Array;
  dir: boolean;
}

/** Serializes entries into a valid ustar archive (Uint8Array). */
export function buildTar(entries: TarEntry[]): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const entry of entries) {
    parts.push(buildTarHeader(entry.name, entry.data.length, entry.dir));
    if (entry.data.length) {
      parts.push(entry.data);
      const pad = (512 - (entry.data.length % 512)) % 512;
      if (pad) parts.push(new Uint8Array(pad));
    }
  }
  // Two zero blocks mark the end of the archive.
  parts.push(new Uint8Array(1024));

  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Gzips bytes using the native CompressionStream (gzip). */
export async function gzipBytes(bytes: Uint8Array): Promise<Blob> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('CompressionStream is not supported in this browser');
  }
  const stream = new Response(bytes as unknown as BodyInit).body!.pipeThrough(
    new CompressionStream('gzip'),
  );
  return new Response(stream).blob();
}

/** Converts a Vosk model zip blob into a gzipped tar blob. */
export async function zipToTarGz(zipBlob: Blob): Promise<Blob> {
  const zip = await JSZip.loadAsync(zipBlob);
  const entries: TarEntry[] = [];
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) {
      entries.push({ name, data: new Uint8Array(0), dir: true });
    } else {
      entries.push({ name, data: await entry.async('uint8array'), dir: false });
    }
  }
  return gzipBytes(buildTar(entries));
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getCachedVoskTarGz(): Promise<Blob | null> {
  try {
    const db = await openDb();
    return new Promise((resolve) => {
      const request = db
        .transaction(STORE, 'readonly')
        .objectStore(STORE)
        .get(VOSK_MODEL_CACHE_KEY);
      request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null);
      request.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveCachedVoskTarGz(blob: Blob): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(blob, VOSK_MODEL_CACHE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* best effort — the model is still usable for this session */
  }
}

/**
 * Returns a URL (`blob:` or `https:`) ready to pass to `Vosk.createModel`.
 * Uses the cached tar.gz when present; otherwise downloads the zip, converts
 * it and caches the result for the next time.
 */
export async function resolveVoskModelUrl(zipUrl: string = VOSK_IT_MODEL_ZIP_URL): Promise<string> {
  const cached = await getCachedVoskTarGz();
  if (cached) return URL.createObjectURL(cached);

  const response = await fetch(zipUrl);
  if (!response.ok) throw new Error(`Vosk model download failed (HTTP ${response.status})`);
  const tarGz = await zipToTarGz(await response.blob());
  await saveCachedVoskTarGz(tarGz);
  return URL.createObjectURL(tarGz);
}
