import { parseInstallReferrer, parseInviteUrl, parseReferralCode, type InviteApp, type ReferralCheck } from './codes';

/**
 * The referral a new user arrived with, kept on the phone until they have registered.
 *
 * It comes from an invite link the app was opened with, or from Google Play after an install that
 * started at an invite link. It is stored, so it survives restarts, sign-up steps and the OTP wait,
 * and it is removed once someone registers or signs in. Google Play keeps returning the same
 * referrer for 90 days, so it is read only once per install and never applied again.
 *
 * Only a hint: the server checks the code again when the account is created.
 */

export interface KeyValueStorage {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<unknown>;
  deleteItemAsync(key: string): Promise<unknown>;
}

export interface PendingReferral {
  code: string;
  source: 'link' | 'install';
  /** ms since 1970 */
  savedAt: number;
}

export type ResolvedReferral =
  | { status: 'none' }
  /** The code could not be checked (offline, server error). It is kept for the next try. */
  | { status: 'unchecked'; code: string }
  | { status: 'invalid'; code: string }
  | { status: 'valid'; referral: ReferralCheck };

export interface ReferralStoreOptions {
  app: InviteApp;
  storage: KeyValueStorage;
  /** GET /api/invite/<code>. Must throw an error with the HTTP `status` when the server refuses. */
  check: (code: string, app: InviteApp) => Promise<ReferralCheck>;
  /** Google Play's Install Referrer, on Android builds only. */
  getInstallReferrer?: (() => Promise<string | null>) | null;
  now?: () => number;
}

const PENDING_KEY = 'lmw_pending_referral';
const INSTALL_READ_KEY = 'lmw_install_referrer_read';
/** As long as Google Play keeps an install referrer. Also clears what an iPhone keeps after an uninstall. */
export const PENDING_REFERRAL_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export type ReferralStore = ReturnType<typeof createReferralStore>;

export function createReferralStore({ app, storage, check, getInstallReferrer, now = Date.now }: ReferralStoreOptions) {
  // One at a time: a link and the install referrer can arrive together on the first launch.
  let queue: Promise<unknown> = Promise.resolve();
  const run = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task, task);
    queue = result.catch(() => {});
    return result;
  };

  const read = async (): Promise<PendingReferral | null> => {
    try {
      const raw = await storage.getItemAsync(PENDING_KEY);
      const saved = raw ? (JSON.parse(raw) as PendingReferral) : null;
      if (!saved) return null;
      const code = parseReferralCode(saved.code);
      if (code?.app === app && now() - saved.savedAt < PENDING_REFERRAL_TTL_MS) return { ...saved, code: code.code };
    } catch {
      // Unreadable: treated as nothing saved.
    }
    await storage.deleteItemAsync(PENDING_KEY).catch(() => {});
    return null;
  };

  const save = async (code: string, source: PendingReferral['source']): Promise<PendingReferral> => {
    const pending: PendingReferral = { code, source, savedAt: now() };
    await storage.setItemAsync(PENDING_KEY, JSON.stringify(pending));
    return pending;
  };

  /** Asks Google Play once per install. A failed attempt (Play busy) is tried again at the next launch. */
  const readInstallReferrer = async (keep: boolean): Promise<void> => {
    if (!getInstallReferrer) return;
    if (await storage.getItemAsync(INSTALL_READ_KEY).catch(() => null)) return;
    let referrer: string | null;
    try {
      referrer = await getInstallReferrer();
    } catch {
      return;
    }
    const code = parseInstallReferrer(referrer);
    // A link opened by hand is newer than the install, so it wins.
    if (keep && code?.app === app && !(await read())) await save(code.code, 'install');
    // Marked last: if the save failed, the next launch reads it again.
    await storage.setItemAsync(INSTALL_READ_KEY, '1');
  };

  return {
    /** On start-up, signed out: picks up the install referrer. */
    start: () => run(() => readInstallReferrer(true)).catch(() => {}),

    /** The app was opened with an invite link, or with its code. The latest link wins. */
    capture: (linkOrCode: string): Promise<PendingReferral | null> =>
      run(async () => {
        const code = parseInviteUrl(linkOrCode) ?? parseReferralCode(linkOrCode);
        return code?.app === app ? save(code.code, 'link') : null;
      }),

    pending: () => run(read),

    /** The pending referral, checked by the server. An invalid one is forgotten. */
    resolve: (): Promise<ResolvedReferral> =>
      run(async () => {
        await readInstallReferrer(true).catch(() => {});
        const pending = await read();
        if (!pending) return { status: 'none' };
        try {
          return { status: 'valid', referral: await check(pending.code, app) };
        } catch (error) {
          if (!isRefusal(error)) return { status: 'unchecked', code: pending.code };
          await storage.deleteItemAsync(PENDING_KEY).catch(() => {});
          return { status: 'invalid', code: pending.code };
        }
      }),

    /**
     * Registered, or already has an account: the referral is used up. The install referrer counts
     * as read too, so it can never be applied to a later registration on this phone.
     */
    finish: (): Promise<void> =>
      run(async () => {
        await storage.deleteItemAsync(PENDING_KEY).catch(() => {});
        await readInstallReferrer(false).catch(() => {});
      }),

    /** The server refused this code at registration. */
    discard: (): Promise<void> => run(async () => void (await storage.deleteItemAsync(PENDING_KEY).catch(() => {}))),
  };
}

/**
 * The server looked at the code and said no. A missing route (an older server), rate limits,
 * server errors and no network are not an answer.
 */
export function isRefusal(error: unknown): boolean {
  const { status, code } = (error ?? {}) as { status?: number; code?: string };
  return typeof status === 'number' && status >= 400 && status < 500 && !!code?.startsWith('REFERRAL_');
}
