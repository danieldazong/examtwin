import { randomUUID } from 'expo-crypto';

/** Creates a new unique id. Injected, so tests can use deterministic ids. */
export type IdGenerator = () => string;

/** Random version 4 UUIDs from the platform's secure random source (expo-crypto). */
export const uuidGenerator: IdGenerator = () => randomUUID();
