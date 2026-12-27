export interface UploadedPhotoResult {
  pathname: string;
  byteSize: number;
}

type UploadDriver = 'vercel' | 'local';
type VercelUploadMode = 'presigned' | 'client_token';

interface UploadConfig {
  driver: UploadDriver;
  uploadMode: VercelUploadMode;
}

const UPLOAD_TIMEOUT_MS = 30_000;

let cachedConfigPromise: Promise<UploadConfig> | null = null;

async function getUploadConfig(): Promise<UploadConfig> {
  if (!cachedConfigPromise) {
    cachedConfigPromise = fetch('/api/uploads/presign', {
      method: 'GET',
      credentials: 'same-origin',
    })
      .then(async (res): Promise<UploadConfig> => {
        if (!res.ok) {
          throw new Error(`Failed to determine upload driver (${res.status})`);
        }
        const data = (await res.json()) as { driver?: unknown; uploadMode?: unknown };
        if (data.driver !== 'vercel' && data.driver !== 'local') {
          throw new Error('Invalid upload driver response');
        }
        const driver: UploadDriver = data.driver;
        const uploadMode: VercelUploadMode =
          data.uploadMode === 'client_token' ? 'client_token' : 'presigned';
        return { driver, uploadMode };
      })
      .catch((err) => {
        cachedConfigPromise = null;
        throw err;
      });
  }
  return cachedConfigPromise;
}

export function resetUploadDriverCacheForTest(): void {
  cachedConfigPromise = null;
}

function createTimeoutController(ms: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const id = setTimeout(() => {
    controller.abort(new Error('Photo upload timed out. Please check your connection and try again.'));
  }, ms);
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(id),
  };
}

export async function uploadPhotoBlob(
  blob: Blob,
  pathname: string,
): Promise<UploadedPhotoResult> {
  const config = await getUploadConfig();
  const { signal, cleanup } = createTimeoutController(UPLOAD_TIMEOUT_MS);

  try {
    if (config.driver === 'local') {
      const res = await fetch(
        `/api/uploads/local?pathname=${encodeURIComponent(pathname)}`,
        {
          method: 'PUT',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'image/jpeg',
          },
          body: blob,
          signal,
        },
      );
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Local photo upload failed (${res.status}): ${text}`);
      }
      const json = (await res.json()) as UploadedPhotoResult;
      return {
        pathname: json.pathname,
        byteSize: json.byteSize,
      };
    }

    const blobClient = await import('@vercel/blob/client');
    const res =
      config.uploadMode === 'client_token'
        ? await blobClient.upload(pathname, blob, {
            access: 'private',
            handleUploadUrl: '/api/uploads/presign',
            contentType: 'image/jpeg',
            abortSignal: signal,
          })
        : await blobClient.uploadPresigned(pathname, blob, {
            access: 'private',
            handleUploadUrl: '/api/uploads/presign',
            contentType: 'image/jpeg',
            abortSignal: signal,
          });

    return {
      pathname: res.pathname,
      byteSize: blob.size,
    };
  } finally {
    cleanup();
  }
}
