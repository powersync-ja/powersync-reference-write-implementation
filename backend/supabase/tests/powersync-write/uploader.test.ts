import { assertEquals } from '@std/assert';
import { admin, applyTestSchema, FUNCTION_URL, listRow, signUp } from './helpers.ts';

/**
 * Runs the unchanged single-file reference uploader against the function. Only its BACKEND_URL
 * constant is replaced. The user's Supabase session token comes from an Authenticator.
 */
Deno.test({
  name: 'reference uploader uploads through the function URL',
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await applyTestSchema();
    const user = await signUp('uploader');
    const source = await Deno.readTextFile(new URL('../../../../example-client/src/PowerSyncUploader.singlefile.ts', import.meta.url));
    const configured = source
      .replace(/^const BACKEND_URL = .*$/m, `const BACKEND_URL = ${JSON.stringify(FUNCTION_URL)};`);
    const path = await Deno.makeTempFile({ suffix: '.ts' });
    await Deno.writeTextFile(path, configured);

    const storage = new Map<string, string>();
    Object.assign(globalThis, {
      localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) }
    });
    const { PowerSyncUploader } = await import(`file://${path}`);

    const list = crypto.randomUUID();
    let completed = 0;
    const database = {
      async *getCrudTransactions() {
        yield {
          transactionId: 1,
          crud: [{ op: 'PUT', table: 'lists', id: list, opData: { name: 'From uploader' } }],
          complete: async () => {
            completed++;
          }
        };
      }
    };

    try {
      const authenticator = { resolveCredentials: async () => user.token };
      await new PowerSyncUploader({ authenticator }).upload({ database });
      assertEquals(completed, 1);
      assertEquals(await listRow(list), { name: 'From uploader', owner_id: user.id });
    } finally {
      await Deno.remove(path);
      await admin.end();
    }
  }
});
