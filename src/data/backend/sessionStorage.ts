import { Counter, ModeOfOperation, utils } from 'aes-js';

/** A small key-value store: SecureStore for the key, AsyncStorage for the encrypted session. */
export interface TextStore {
  getItem(name: string): Promise<string | null>;
  setItem(name: string, value: string): Promise<void>;
  removeItem(name: string): Promise<void>;
}

export interface EncryptedStorageDeps {
  /** The phone's secure storage (Keychain or Keystore). Holds only the encryption key. */
  readonly secure: Pick<TextStore, 'getItem' | 'setItem'>;
  /** Ordinary app storage. Holds only encrypted text. */
  readonly plain: TextStore;
  /** Cryptographically secure random bytes (expo-crypto). */
  readonly randomBytes: (count: number) => Uint8Array;
}

export interface EncryptedStorage extends TextStore {
  /** Makes sure the key can be read or created. Rejects if this phone cannot store it now. */
  prepare(): Promise<void>;
}

export const SESSION_KEY_NAME = 'examtwin.session-key';
const KEY_BYTES = 32;
const IV_BYTES = 16;
const FORMAT = 'v1';

/**
 * Stores the sign-in session encrypted (AES-256, CTR mode). A session is larger than SecureStore
 * should hold, so SecureStore keeps the random 256-bit key and AsyncStorage the encrypted text
 * "v1:<iv>:<data>". Every write uses a new random IV: CTR must never reuse one with the same key.
 *
 * Text that cannot be decrypted (key missing after a restore to another phone, damaged data) counts
 * as "no session" and is removed. A storage error is different: it rejects, so the caller can try
 * again later instead of taking the user for a new one.
 */
export function createEncryptedStorage(deps: EncryptedStorageDeps): EncryptedStorage {
  const { secure, plain, randomBytes } = deps;

  async function readKey(): Promise<Uint8Array | null> {
    const hex = await secure.getItem(SESSION_KEY_NAME);
    if (hex === null || !/^[0-9a-f]{64}$/.test(hex)) return null;
    return Uint8Array.from(utils.hex.toBytes(hex));
  }

  async function createKey(): Promise<Uint8Array> {
    const key = randomBytes(KEY_BYTES);
    await secure.setItem(SESSION_KEY_NAME, utils.hex.fromBytes(key));
    return key;
  }

  // One at a time, so two first writes cannot create two different keys.
  let pendingKey: Promise<Uint8Array> | null = null;
  function readOrCreateKey(): Promise<Uint8Array> {
    pendingKey ??= readKey()
      .then((key) => key ?? createKey())
      .finally(() => {
        pendingKey = null;
      });
    return pendingKey;
  }

  function decrypt(stored: string, key: Uint8Array): string | null {
    const [format, iv, data, ...rest] = stored.split(':');
    if (format !== FORMAT || iv === undefined || data === undefined || rest.length > 0) return null;
    if (!/^[0-9a-f]{32}$/.test(iv) || !/^(?:[0-9a-f]{2})+$/.test(data)) return null;
    try {
      const cipher = new ModeOfOperation.ctr(key, new Counter(utils.hex.toBytes(iv)));
      const text = decodeURIComponent(
        utils.utf8.fromBytes(cipher.decrypt(utils.hex.toBytes(data))),
      );
      // The session is JSON. Anything else means the key or the data is not the right one.
      JSON.parse(text);
      return text;
    } catch {
      return null;
    }
  }

  return {
    async prepare() {
      await readOrCreateKey();
    },

    async getItem(name) {
      const stored = await plain.getItem(name);
      if (stored === null) return null;
      const key = await readKey();
      const text = key === null ? null : decrypt(stored, key);
      if (text === null) await plain.removeItem(name);
      return text;
    },

    async setItem(name, value) {
      const key = await readOrCreateKey();
      const iv = randomBytes(IV_BYTES);
      const cipher = new ModeOfOperation.ctr(key, new Counter(iv));
      // Percent-encoded first: aes-js cannot read back characters such as emoji.
      const data = cipher.encrypt(utils.utf8.toBytes(encodeURIComponent(value)));
      await plain.setItem(
        name,
        `${FORMAT}:${utils.hex.fromBytes(iv)}:${utils.hex.fromBytes(data)}`,
      );
    },

    async removeItem(name) {
      await plain.removeItem(name);
    },
  };
}
