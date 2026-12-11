import { INVITE_TITLE } from './messages';

/**
 * Opens the share sheet with a picture and a message together: react-native-share in the app, the
 * browser's file sharing (Web Share API) on the web version. Where pictures cannot be shared, the
 * message goes out on its own. The native modules are passed in by each app.
 */

export interface ShareImageOptions {
  base64: string;
  mimeType: string;
  /** Without extension. */
  fileName: string;
  message: string;
  title: string;
}

export interface InviteImage {
  base64: string;
  mimeType: string;
}

interface RNShareModule {
  open(options: Record<string, unknown>): Promise<{ dismissedAction?: boolean }>;
}

export interface SharingDeps {
  os: string;
  /** react-native's own Share, for the message-only fallback. */
  nativeShare: {
    share(content: { message: string; title?: string }): Promise<{ action: string }>;
    dismissedAction: string;
  };
  /** react-native-share, or null in a build made without its native part. Loaded on demand. */
  loadRNShare: () => RNShareModule | null;
  /** expo-file-system/legacy */
  fileSystem: {
    cacheDirectory: string | null;
    downloadAsync(url: string, target: string): Promise<{ status: number; uri: string }>;
    readAsStringAsync(uri: string, options: { encoding: 'base64' }): Promise<string>;
  };
  /** Local address of the app's bundled logo (PNG). */
  logoUri: () => Promise<string>;
  /** Makes a server path absolute. */
  resolveUrl?: (url: string) => string | null;
}

const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const INVITE_FILE = 'lot-more-wins-invite';

interface WebNavigator {
  canShare?: (data: { files: unknown[] }) => boolean;
  share?: (data: { files?: unknown[]; text?: string; title?: string }) => Promise<void>;
}

/** Decoded without awaiting anything, so the caller stays inside the user's tap (see shareOnWeb). */
export function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

/** Web: whether the browser can share a picture (most phones; few desktop browsers). */
export function canShareImageOnWeb(): boolean {
  const nav = (globalThis as { navigator?: WebNavigator }).navigator;
  if (!nav?.share || !nav.canShare) return false;
  return nav.canShare({ files: [new File([''], 'picture.png', { type: 'image/png' })] });
}

/** Web: the browser's own download of a PNG. */
export function downloadPngOnWeb(base64: string, fileName: string): void {
  const url = URL.createObjectURL(base64ToBlob(base64, 'image/png'));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Cloudinary images are stored as WebP, which chat apps such as WhatsApp treat as stickers;
 * ask Cloudinary for a JPEG copy so the invite arrives as a photo.
 */
export function asJpeg(url: string): { url: string; mimeType: string } {
  const match = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/.exec(url);
  if (match) return { url: `${match[1]}f_jpg,q_90/${match[2]}`, mimeType: 'image/jpeg' };
  const ext = /\.(png|jpe?g|webp)(\?|$)/i.exec(url)?.[1]?.toLowerCase();
  return { url, mimeType: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg' };
}

async function webBase64(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^;]+;base64,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Browsers only allow sharing files during the tap that asked for it (Safari is strict about
 * this), so nothing here may wait on the network: the image must already be loaded, and
 * navigator.share is reached without any await.
 */
async function shareOnWeb(options: ShareImageOptions): Promise<boolean | null> {
  const nav = (globalThis as { navigator?: WebNavigator }).navigator;
  if (!nav?.share || !nav.canShare) return null;
  const blob = base64ToBlob(options.base64, options.mimeType);
  const file = new File([blob], `${options.fileName}.${EXTENSIONS[options.mimeType] ?? 'png'}`, { type: options.mimeType });
  if (!nav.canShare({ files: [file] })) return null;
  try {
    await nav.share({ files: [file], text: options.message, title: options.title });
    return true;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return false;
    throw error;
  }
}

export function createSharing(deps: SharingDeps) {
  /** Resolves false when the sheet was dismissed. */
  async function shareImage(options: ShareImageOptions): Promise<boolean> {
    if (deps.os === 'web') {
      try {
        const shared = await shareOnWeb(options);
        if (shared !== null) return shared;
      } catch (error) {
        console.warn('Image share unavailable, sharing the message only:', error);
      }
    } else {
      try {
        const share = deps.loadRNShare();
        if (share) {
          const result = await share.open({
            url: `data:${options.mimeType};base64,${options.base64}`,
            type: options.mimeType,
            filename: options.fileName,
            message: options.message,
            title: options.title,
            subject: options.title,
            failOnCancel: false,
            // Android: keep the temporary image in the app's own cache, which the library's file
            // provider can serve. Its default (external cache) is outside the provider's paths.
            useInternalStorage: true,
          });
          return result.dismissedAction !== true;
        }
      } catch (error) {
        console.warn('Image share unavailable, sharing the message only:', error);
      }
    }
    const result = await deps.nativeShare.share({ message: options.message, title: options.title });
    return result.action !== deps.nativeShare.dismissedAction;
  }

  const readFile = (uri: string) => deps.fileSystem.readAsStringAsync(uri, { encoding: 'base64' });

  async function remoteImage(imageUrl: string): Promise<InviteImage> {
    const { url, mimeType } = asJpeg((deps.resolveUrl ? deps.resolveUrl(imageUrl) : null) ?? imageUrl);
    if (deps.os === 'web') return { base64: await webBase64(url), mimeType };
    const download = await deps.fileSystem.downloadAsync(url, `${deps.fileSystem.cacheDirectory}${INVITE_FILE}`);
    if (download.status !== 200) throw new Error(`HTTP ${download.status}`);
    return { base64: await readFile(download.uri), mimeType };
  }

  async function logoImage(): Promise<InviteImage> {
    const uri = await deps.logoUri();
    return { base64: deps.os === 'web' ? await webBase64(uri) : await readFile(uri), mimeType: 'image/png' };
  }

  /**
   * The invite picture the Super Admin chose in Settings: the app logo when none is set, or when
   * it cannot be downloaded. Pages load it ahead of the tap (see shareOnWeb).
   */
  async function loadInviteImage(imageUrl: string | null | undefined): Promise<InviteImage> {
    if (!imageUrl) return logoImage();
    try {
      return await remoteImage(imageUrl);
    } catch (error) {
      console.warn('Invite image unavailable, attaching the logo:', error);
      return logoImage();
    }
  }

  /** The invitation with its link and picture. Pass the preloaded picture where there is one. */
  async function shareInvite(options: { message: string; imageUrl?: string | null; image?: InviteImage }): Promise<boolean> {
    const image = options.image ?? (await loadInviteImage(options.imageUrl));
    return shareImage({ ...image, fileName: INVITE_FILE, message: options.message, title: INVITE_TITLE });
  }

  return { shareImage, loadInviteImage, shareInvite };
}
