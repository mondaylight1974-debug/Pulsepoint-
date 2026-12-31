import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from './firebase';

export const OAUTH_VAULT_RESTORED_EVENT = 'pulsepilot:oauth-vault-restored';

interface VaultApiResponse {
  ok?: boolean;
  youtube?: string | null;
  x?: string | null;
  facebook?: string | null;
  tiktok?: string | null;
}

interface RestoreApiResponse {
  ok?: boolean;
  restored?: { youtube: boolean; x: boolean; facebook?: boolean; tiktok?: boolean };
  refreshed?: { youtube: boolean; x: boolean; facebook?: boolean; tiktok?: boolean };
  youtubeConnected?: boolean;
  xConnected?: boolean;
  facebookConnected?: boolean;
  tiktokConnected?: boolean;
  updatedVault?: {
    youtube?: string | null;
    x?: string | null;
    facebook?: string | null;
    tiktok?: string | null;
  };
}

/**
 * Fetches server-encrypted (AES-256-GCM) OAuth token blobs and saves them
 * to the signed-in user's private Firestore document. Plaintext tokens never
 * enter the browser or database.
 */
export async function syncOAuthVaultToFirestore(user: User | null): Promise<void> {
  if (!user || !user.emailVerified) return;
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/auth/oauth/vault', {
      headers: { Authorization: `Bearer ${idToken}` },
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) return;
    const data = (await res.json()) as VaultApiResponse;
    const youtubeCipher = typeof data.youtube === 'string' ? data.youtube : '';
    const xCipher = typeof data.x === 'string' ? data.x : '';
    const facebookCipher = typeof data.facebook === 'string' ? data.facebook : '';
    const tiktokCipher = typeof data.tiktok === 'string' ? data.tiktok : '';
    const ref = doc(db, 'oauthVault', user.uid);
    if (!youtubeCipher && !xCipher && !facebookCipher && !tiktokCipher) {
      await deleteDoc(ref).catch(() => {});
      return;
    }
    await setDoc(ref, {
      ownerId: user.uid,
      youtubeCipher,
      xCipher,
      facebookCipher,
      tiktokCipher,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: vault sync retries automatically on next login or connect
  }
}

/**
 * Restores server-encrypted YouTube, X, Facebook & TikTok connections from Firestore back into
 * the server after a Render sleep, restart, or redeploy — then notifies the UI.
 */
export async function restoreOAuthVaultFromFirestore(user: User | null): Promise<void> {
  if (!user || !user.emailVerified) return;
  try {
    const ref = doc(db, 'oauthVault', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const stored = snap.data() as {
      youtubeCipher?: unknown;
      xCipher?: unknown;
      facebookCipher?: unknown;
      tiktokCipher?: unknown;
    };
    const youtube = typeof stored.youtubeCipher === 'string' ? stored.youtubeCipher : '';
    const x = typeof stored.xCipher === 'string' ? stored.xCipher : '';
    const facebook = typeof stored.facebookCipher === 'string' ? stored.facebookCipher : '';
    const tiktok = typeof stored.tiktokCipher === 'string' ? stored.tiktokCipher : '';
    if (!youtube && !x && !facebook && !tiktok) return;

    const idToken = await user.getIdToken();
    const res = await fetch('/api/auth/oauth/restore', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ youtube, x, facebook, tiktok }),
    });
    if (!res.ok) return;
    const result = (await res.json()) as RestoreApiResponse;

    const nextYoutube =
      typeof result.updatedVault?.youtube === 'string'
        ? result.updatedVault.youtube
        : youtube;
    const nextX =
      typeof result.updatedVault?.x === 'string'
        ? result.updatedVault.x
        : x;
    const nextFacebook =
      typeof result.updatedVault?.facebook === 'string'
        ? result.updatedVault.facebook
        : facebook;
    const nextTiktok =
      typeof result.updatedVault?.tiktok === 'string'
        ? result.updatedVault.tiktok
        : tiktok;

    if (
      (result.refreshed?.youtube && nextYoutube !== youtube) ||
      (result.refreshed?.x && nextX !== x) ||
      (result.refreshed?.facebook && nextFacebook !== facebook) ||
      (result.refreshed?.tiktok && nextTiktok !== tiktok)
    ) {
      await setDoc(ref, {
        ownerId: user.uid,
        youtubeCipher: nextYoutube,
        xCipher: nextX,
        facebookCipher: nextFacebook,
        tiktokCipher: nextTiktok,
        updatedAt: serverTimestamp(),
      });
    }

    if (
      result.restored?.youtube ||
      result.restored?.x ||
      result.restored?.facebook ||
      result.restored?.tiktok
    ) {
      window.dispatchEvent(new Event(OAUTH_VAULT_RESTORED_EVENT));
    }
  } catch {
    // Non-fatal: workspace continues loading cleanly
  }
}
