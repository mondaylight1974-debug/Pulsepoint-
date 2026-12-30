import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from './firebase';

export const OAUTH_VAULT_RESTORED_EVENT = 'pulsepilot:oauth-vault-restored';

interface VaultApiResponse {
  ok?: boolean;
  youtube?: string | null;
  x?: string | null;
}

interface RestoreApiResponse {
  ok?: boolean;
  restored?: { youtube: boolean; x: boolean };
  refreshed?: { youtube: boolean; x: boolean };
  youtubeConnected?: boolean;
  xConnected?: boolean;
  updatedVault?: { youtube?: string | null; x?: string | null };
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
    const ref = doc(db, 'oauthVault', user.uid);
    if (!youtubeCipher && !xCipher) {
      await deleteDoc(ref).catch(() => {});
      return;
    }
    await setDoc(ref, {
      ownerId: user.uid,
      youtubeCipher,
      xCipher,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: vault sync retries automatically on next login or connect
  }
}

/**
 * Restores server-encrypted YouTube & X connections from Firestore back into
 * the server after a Render sleep, restart, or redeploy — then notifies the UI.
 */
export async function restoreOAuthVaultFromFirestore(user: User | null): Promise<void> {
  if (!user || !user.emailVerified) return;
  try {
    const ref = doc(db, 'oauthVault', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const stored = snap.data() as { youtubeCipher?: unknown; xCipher?: unknown };
    const youtube = typeof stored.youtubeCipher === 'string' ? stored.youtubeCipher : '';
    const x = typeof stored.xCipher === 'string' ? stored.xCipher : '';
    if (!youtube && !x) return;

    const idToken = await user.getIdToken();
    const res = await fetch('/api/auth/oauth/restore', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ youtube, x }),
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

    if (
      (result.refreshed?.youtube && nextYoutube !== youtube) ||
      (result.refreshed?.x && nextX !== x)
    ) {
      await setDoc(ref, {
        ownerId: user.uid,
        youtubeCipher: nextYoutube,
        xCipher: nextX,
        updatedAt: serverTimestamp(),
      });
    }

    if (result.restored?.youtube || result.restored?.x) {
      window.dispatchEvent(new Event(OAUTH_VAULT_RESTORED_EVENT));
    }
  } catch {
    // Non-fatal: workspace continues loading cleanly
  }
}
