# Changelog

This changelog lists changes to the reference patterns and to the PowerSync SDK versions this repository requires. If you copied code from this repository, each entry says what to change in your copy.

Versions are set by hand, since nothing in this repository is published as a package. A pull request that changes a reference pattern or a required SDK version adds an entry and bumps the version.

## 0.0.2

The reference uploader now uses the split connector API: an `Authenticator` for sync and a mutation uploader for writes, in place of a single `PowerSyncBackendConnector`.

### Breaking

- **New minimum SDK versions:** the example client and the single-file uploader require `@powersync/web` 2.6.0 or `@powersync/react-native` 2.4.0, or later.
- **`PowersyncConnector` is now `PowerSyncUploader`:** it no longer implements `PowerSyncBackendConnector`. Create it with the authenticator you connect with, and pass its `upload` callback to `connect()`:

  ```ts
  const uploader = new PowerSyncUploader({ authenticator });
  await db.connect({ powerSyncEndpoint, authenticator, upload: uploader.upload });
  ```

  Move your `fetchCredentials()` into an `Authenticator`. `resolveCredentials()` returns only the token, so drop any `expiresAt`. The SDK can call `resolveCredentials()` on every connection or request, so cache a token from your backend and clear the cache in `invalidateCredentials()`. If your auth library stores and refreshes the token, return that token instead and ask the library to refresh it in `invalidateCredentials()`. See [Migrating from a Backend Connector](example-client/README.md#migrating-from-a-backend-connector).

### Changed

- **Single-file uploader moved:** `example-client/src/PowersyncConnector.singlefile.ts` is now [`PowerSyncUploader.singlefile.ts`](example-client/src/PowerSyncUploader.singlefile.ts). Copy the new file in place of the old one.
- **"Write API" is now "write endpoint"**, matching the [PowerSync docs](https://docs.powersync.com/handling-writes/write-path/reference-write-implementation):
  - `backend/shared/powersync-reference-write-api.openapi.yaml` is now [`powersync-reference-write-endpoint.openapi.yaml`](backend/shared/powersync-reference-write-endpoint.openapi.yaml). The contract itself is unchanged.
  - In the modular client, `WriteAPIClient.ts` is now `WriteEndpointClient.ts`, and its types are renamed to match: `WriteEndpointClient`, `IWriteEndpointClient`, `WriteEndpointClientOptions` and `WriteEndpointTransport`.
- **Other renames in the modular client:** `PowersyncConnector.ts` is now `PowerSyncUploader.ts`, and `DemoConnectorConfig.ts` is now `DemoUploaderConfig.ts`.
- **Supabase Auth:** `backend/supabase/README.md` and `docs/auth/providers.md` now link to the [Supabase authenticator in the PowerSync docs](https://docs.powersync.com/configuration/app-backend/client-connection-examples#supabase) instead of keeping their own copy.

## 0.0.1

The first version: the reference connector (`PowersyncConnector`, a `PowerSyncBackendConnector`) in a modular and a single-file version, the write API contract in `backend/shared/powersync-reference-write-api.openapi.yaml`, the standalone Express backend for Postgres, MongoDB, MySQL and SQL Server, and the Supabase Edge Function.
