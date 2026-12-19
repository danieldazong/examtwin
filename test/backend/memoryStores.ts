import { createEncryptedStorage, type TextStore } from '@/data/backend/sessionStorage';

/** A key-value store in memory that can be told to fail, like a locked phone. */
export function memoryStore() {
  const values = new Map<string, string>();
  let failing = false;
  const check = () => {
    if (failing) throw new Error('storage is not available');
  };
  const store: TextStore = {
    async getItem(name) {
      check();
      return values.get(name) ?? null;
    },
    async setItem(name, value) {
      check();
      values.set(name, value);
    },
    async removeItem(name) {
      check();
      values.delete(name);
    },
  };
  return {
    store,
    values,
    setFailing(value: boolean) {
      failing = value;
    },
  };
}

/** Different bytes on every call, the same in every test run. */
export function countingBytes() {
  let calls = 0;
  return (count: number) => {
    calls += 1;
    return Uint8Array.from({ length: count }, (_, i) => (calls * 31 + i * 7) % 256);
  };
}

/** The encrypted storage over two memory stores: what the phone would hold. */
export function memoryPhone() {
  const secure = memoryStore();
  const plain = memoryStore();
  const randomBytes = countingBytes();
  const open = () =>
    createEncryptedStorage({ secure: secure.store, plain: plain.store, randomBytes });
  return { secure, plain, open };
}
