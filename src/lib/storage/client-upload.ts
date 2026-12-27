export interface UploadedPhotoResult {
  pathname: string;
  byteSize: number;
}

type UploadDriver = 'vercel' | 'local';

let cachedDriverPromise: Promise<UploadDriver> | null = null;

async function getUploadDriver(): Promise<UploadDriver> {
  if (!cachedDriverPromise) {
    cachedDriverPromise = fetch('/api/uploads/presign', {
      method: 'GET',
      credentials: 'same-origin',
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Failed to determine upload driver (${res.status})`);
        }
        const data = (await res.json()) as { driver?: unknown };
        if (data.driver !== 'vercel' && data.driver !== 'local') {
          throw new Error('Invalid upload driver response');
        }
        return data.driver;
      })
      .catch((err) => {
        cachedDriverPromise = null;
        throw err;
      });
  }
  return cachedDriverPromise;
}

export function resetUploadDriverCacheForTest(): void {
  cachedDriverPromise = null;
}

export async function uploadPhotoBlob(
  blob: Blob,
  pathname: string,
): Promise<UploadedPhotoResult> {
  const driver = await getUploadDriver();

  if (driver === 'local') {
    const res = await fetch(
      `/api/uploads/local?pathname=${encodeURIComponent(pathname)}`,
      {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'image/jpeg',
        },
        body: blob,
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

  const { uploadPresigned } = await import('@vercel/blob/client');
  const res = await uploadPresigned(pathname, blob, {
    access: 'private',
    handleUploadUrl: '/api/uploads/presign',
    contentType: 'image/jpeg',
  });

  return {
    pathname: res.pathname,
    byteSize: blob.size,
  };
}
