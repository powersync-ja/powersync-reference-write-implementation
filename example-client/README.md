# Example client

Copy one of these TypeScript reference uploaders into your PowerSync app. This directory has no
runnable UI; its `package.json` only type-checks the uploaders (`pnpm check`). Each reference
uploader sends local transactions to the write endpoint; the PowerSync SDK handles the separate sync
connection.

The uploaders need `@powersync/web` 2.6.0 or `@powersync/react-native` 2.4.0 or later.

## Choose a reference uploader

| Version | Files to copy | Dependencies |
| --- | --- | --- |
| Modular | `src/PowerSyncUploader.ts`, `src/library/powersync/`, and `src/generated/api.d.ts` | PowerSync SDK, `openapi-fetch`, `uuid` |
| Single file | `src/PowerSyncUploader.singlefile.ts` | PowerSync SDK |

For React Native, change the SDK import from `@powersync/web` to `@powersync/react-native`.

Both demos use browser `localStorage` for a demo user ID. Replace that persistence on platforms
without it. The single-file version also needs `crypto.randomUUID()` or a platform UUID generator.
Check that your runtime supplies `fetch` and `AbortSignal.timeout`, or provide equivalents.

`AppSchema.ts` is an illustrative schema, not a required uploader import. Keep your application's
existing PowerSync schema or adapt it to match the source database and sync configuration.

## Configure and connect

The modular uploader reads these variables through `import.meta.env`. Adapt
`DemoUploaderConfig.ts` if your bundler exposes configuration differently:

| Variable | Meaning |
| --- | --- |
| `VITE_BACKEND_URL` | Write endpoint base URL without a trailing slash, e.g. `http://localhost:6060` |
| `VITE_POWERSYNC_URL` | Your PowerSync instance URL, passed to `connect()` |
| `VITE_POWERSYNC_TOKEN` | Demo token for sync and writes; replace `fetchAuthToken()` in real apps |
| `VITE_BATCH_MAX_TRANSACTIONS` | Transactions per request; use 1–50 (default 1) |
| `VITE_BATCH_MAX_OPERATIONS` | Operation threshold for collecting transactions (default 1000) |
| `VITE_REQUEST_TIMEOUT_MS` | Write request timeout in milliseconds (default 30000) |

See [.env.example](.env.example). Batching is enabled only when `VITE_BATCH_MAX_TRANSACTIONS`
is a positive integer; `VITE_BATCH_MAX_OPERATIONS` is then optional. Otherwise the uploader
uploads one transaction per request. The write endpoint rejects batches larger than 50 transactions. The operation threshold can be exceeded
by the last transaction collected because the uploader does not split transactions.

The single-file uploader uses constants at the top instead of environment variables.
Set its write endpoint URL, batch thresholds, and timeout there.

Connect your initialized PowerSync database with an `Authenticator` and the uploader's `upload`
callback. This demo authenticator returns the fixed `VITE_POWERSYNC_TOKEN`:

```ts
import type { Authenticator } from '@powersync/web';
import { PowerSyncUploader } from './PowerSyncUploader';
import { readDemoConfig } from './library/powersync/DemoUploaderConfig';

const config = readDemoConfig();

// Replace with your auth provider's token retrieval.
async function fetchAuthToken(): Promise<string> {
  if (!config.authToken) {
    throw new Error('No auth token. Set VITE_POWERSYNC_TOKEN or replace fetchAuthToken().');
  }
  return config.authToken;
}

let cachedToken: string | null = null;

const authenticator: Authenticator = {
  async resolveCredentials() {
    cachedToken ??= await fetchAuthToken();
    return cachedToken;
  },
  // Called after PowerSync or the write endpoint rejects the token, and before it expires.
  invalidateCredentials() {
    cachedToken = null;
  }
};

const uploader = new PowerSyncUploader({ authenticator });
await db.connect({ powerSyncEndpoint: config.powersyncUrl, authenticator, upload: uploader.upload });
```

`db` is your existing PowerSync database instance. The authenticator supplies the token for sync,
and the uploader uses it for writes. For the single-file version, change the import path and
pass your PowerSync instance URL as `powerSyncEndpoint`.

## Migrating from a Backend Connector

If your app connects with a `PowerSyncBackendConnector`, move its `fetchCredentials()` into an
`Authenticator` and replace its `uploadData()` with the uploader's `upload` callback. An app
can't pass both a backend connector and an `upload` callback to `connect()`.

Before:

```ts
class MyConnector implements PowerSyncBackendConnector {
  async fetchCredentials() {
    return { endpoint: POWERSYNC_URL, token: await fetchAuthToken() };
  }

  async uploadData(database: CommonPowerSyncDatabase) {
    // ...
  }
}

await db.connect(new MyConnector());
```

After:

```ts
const authenticator: Authenticator = {
  async resolveCredentials() {
    return fetchAuthToken();
  }
};

const uploader = new PowerSyncUploader({ authenticator });
await db.connect({ powerSyncEndpoint: POWERSYNC_URL, authenticator, upload: uploader.upload });
```

The SDK can call `resolveCredentials()` on every connection or request. If the token comes from
your backend, as `fetchCredentials()` usually did, cache it in `resolveCredentials()` and clear the
cache in `invalidateCredentials()`, as in the demo above. `resolveCredentials()` returns only the
token, so drop any `expiresAt`.

## Authentication

Neither backend issues tokens. Configure the Express backend to trust your token provider,
or use Supabase Auth with the Supabase Edge Function. Your PowerSync instance must trust
the tokens used for sync. The demo authenticator returns a fixed token, such as a session token
copied from your provider. Both sync and writes use it.

The uploader takes write tokens from the authenticator you pass it. Each write request calls
`resolveCredentials()`. After a 401 or 403 write response, the uploader calls
`invalidateCredentials()` and the upload is retried. For a provider integration, replace the demo
authenticator; see [Supabase and Clerk](../docs/auth/providers.md). If writes need a different
token from sync, pass the uploader a second authenticator, keeping the same user ID in both tokens.

After `invalidateCredentials()`, the next `resolveCredentials()` call must return a new token. If
the token comes from your backend, cache it and clear the cache in `invalidateCredentials()`. If
your provider SDK stores and refreshes the token, return that token instead, and ask the provider
to refresh it in `invalidateCredentials()`. See
[When `resolveCredentials()` is Called](https://docs.powersync.com/configuration/app-backend/client-side-integration#when-resolvecredentials-is-called).
For Supabase, see
[Using Supabase Auth](../backend/supabase/README.md#using-supabase-auth).

The modular transport's token callback is `getAuthToken`; its timeout option is `timeoutMs`.

## Rejected writes

Both uploaders expose `onFatalTransaction`, which returns `'retain'` or `'complete'` for
client-directed failures. The default retains the transaction and blocks later uploads.
See [error handling](../docs/error-handling.md) before implementing release or replacement.

## API and uploader changes

From the repository root, regenerate types after changing `backend/shared/powersync-reference-write-endpoint.openapi.yaml`:

```bash
pnpm --dir backend generate-types
```

This updates both generated clients. The single-file version has hand-written types; update
those and its behavior using [the maintenance instructions](../docs/single-file-uploader-maintenance.md).
Keep both versions consistent and run `pnpm --dir backend test`.
