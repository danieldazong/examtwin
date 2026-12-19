/*
 * PROMPT 020: tests never reach the real network or a real Supabase project, even on a PC with a
 * .env file. The settings are removed for every test file, and the global fetch refuses to run:
 * a test that needs a server passes its own fake one.
 */
delete process.env.EXPO_PUBLIC_SUPABASE_URL;
delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

globalThis.fetch = () => {
  throw new Error('Tests must not use the network (test/setup/noNetwork.ts). Pass a fake fetch.');
};
