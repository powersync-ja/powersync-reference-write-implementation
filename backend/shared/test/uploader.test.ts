import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('uuid', () => ({ v4: () => 'test-user' }));
vi.mock('../../../example-client/src/library/powersync/OpenAPITransport', () => ({
  AuthenticationError: class AuthenticationError extends Error {},
  createOpenAPIClient: () => ({ transport: {} })
}));
vi.mock('../../../example-client/src/library/powersync/DemoUploaderConfig', () => ({
  readDemoConfig: () => ({
    backendUrl: '',
    batching: { maxTransactions: 3, maxOperations: 100 }
  }),
  USER_ID_STORAGE_KEY: 'user',
  DEFAULT_BATCHING_CONFIG: {}
}));
// Reference clients use their host application's dependencies and module resolution.
const { WriteEndpointClient } = await import(
  new URL('../../../example-client/src/library/powersync/WriteEndpointClient.ts', import.meta.url).href
);
const splitPath = '../../../example-client/src/PowerSyncUploader.ts';
const singlePath = '../../../example-client/src/PowerSyncUploader.singlefile.ts';
const { PowerSyncUploader: Split } = await import(new URL(splitPath, import.meta.url).href);
const { PowerSyncUploader: Single } = await import(new URL(singlePath, import.meta.url).href);
const { AuthenticationError } = await import(
  new URL('../../../example-client/src/library/powersync/OpenAPITransport.ts', import.meta.url).href
);

function stubAuthenticator() {
  return {
    resolveCredentials: vi.fn(async () => 'token'),
    invalidateCredentials: vi.fn()
  };
}

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.stubGlobal('localStorage', { getItem: () => 'user' });
});

for (const [name, Uploader] of [
  ['split', Split],
  ['single', Single]
] as const) {
  describe(`${name} uploader queue completion`, () => {
    async function upload(results: unknown[], decision: unknown = 'retain') {
      const uploader = new Uploader({ authenticator: stubAuthenticator() });
      const hook = vi.fn(async () => {
        if (decision instanceof Error) throw decision;
        return decision;
      });
      const batch = [1, 2, 3].map((id) => ({
        crud: [{ id: String(id), table: 'items', op: 'PUT' }],
        complete: vi.fn(async () => {})
      }));
      const post = vi.fn(async () => ({
        results: results.map((r: any) => ({
          ...r,
          requires_client_handling: r.requiresClientHandling,
          failed_operation: r.failedOperation
        }))
      }));
      // Mock transport and configuration while exercising serialization and result handling.
      Object.assign(uploader, {
        getBatchingConfig: () => ({ maxTransactions: 3, maxOperations: 100 }),
        onFatalTransaction: hook,
        getWriteClient: async () =>
          new WriteEndpointClient({
            transport: { postTransactionBatch: post },
            userId: 'user',
            clientId: 'client'
          }),
        postTransactionBatch: post
      });
      const database = {
        getClientId: async () => 'client',
        async *getCrudTransactions() {
          yield* batch;
        }
      };
      let error: unknown;
      try {
        await uploader.upload({ database: database as any });
      } catch (e) {
        error = e;
      }
      return { batch, hook, error, post };
    }
    const success = { status: 'success' };
    const fatal = {
      status: 'fatal_error',
      requiresClientHandling: true,
      failedOperation: { error_code: 'CUSTOM', details: { record_id: '2' } }
    };
    const suffix = { status: 'not_attempted' };

    it('sends transactions without a fatal-error policy', async () => {
      const { batch, error, post } = await upload([success, success, success]);
      expect(error).toBeUndefined();
      expect(post).toHaveBeenCalledExactlyOnceWith({
        transactions: batch.map(({ crud }) => ({ crud }))
      });
    });

    it.each(['retain', 'invalid', new Error('callback failed')])(
      'retains with decision %s and completes earlier success',
      async (decision) => {
        const { batch, hook, error } = await upload([success, fatal, suffix], decision);
        expect(error).toBeTruthy();
        expect(hook).toHaveBeenCalledOnce();
        expect(batch[0].complete).toHaveBeenCalledOnce();
        expect(batch[1].complete).not.toHaveBeenCalled();
        expect(batch[2].complete).not.toHaveBeenCalled();
      }
    );
    it('explicitly completes a client-directed failure', async () => {
      const { batch, error } = await upload([success, fatal, suffix], 'complete');
      expect(error).toBeUndefined();
      expect(batch[1].complete).toHaveBeenCalledOnce();
      expect(batch[0].complete).not.toHaveBeenCalled();
      expect(batch[2].complete).not.toHaveBeenCalled();
    });
    it('completes backend-directed failures without a callback', async () => {
      const { batch, hook, error } = await upload([success, { ...fatal, requiresClientHandling: false }, success]);
      expect(error).toBeUndefined();
      expect(hook).not.toHaveBeenCalled();
      expect(batch[2].complete).toHaveBeenCalledOnce();
    });
    it.each([
      { status: 'fatal_error', failedOperation: { error_code: 'CUSTOM' } },
      { status: 'fatal_error', requiresClientHandling: false },
      { ...fatal, requiresClientHandling: 'false' },
      { ...fatal, failedOperation: {} }
    ])('retains malformed fatal results', async (malformed) => {
      const { batch, hook, error } = await upload([success, malformed, success]);
      expect(error).toBeTruthy();
      expect(hook).not.toHaveBeenCalled();
      expect(batch[0].complete).toHaveBeenCalledOnce();
      expect(batch[2].complete).not.toHaveBeenCalled();
    });
    it('retains retryable errors and their suffix', async () => {
      const { batch, error } = await upload([success, { status: 'retryable_error' }, suffix]);
      expect(error).toBeTruthy();
      expect(batch[0].complete).toHaveBeenCalledOnce();
      expect(batch[1].complete).not.toHaveBeenCalled();
    });
  });
}

describe('write endpoint authentication failure', () => {
  const database = (complete = vi.fn(async () => {})) => ({
    complete,
    db: {
      getClientId: async () => 'client',
      async *getCrudTransactions() {
        yield { crud: [{ id: '1', table: 'items', op: 'PUT' }], complete };
      }
    }
  });

  it.each([
    [
      'split',
      (uploader: any) =>
        Object.assign(uploader, {
          getWriteClient: async () =>
            new WriteEndpointClient({
              transport: {
                postTransactionBatch: async () => {
                  throw new AuthenticationError('Authentication failed (401)');
                }
              },
              userId: 'user',
              clientId: 'client'
            })
        }),
      Split
    ],
    [
      'single',
      () =>
        vi.stubGlobal(
          'fetch',
          vi.fn(async () => new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 }))
        ),
      Single
    ]
  ] as const)(
    '%s uploader invalidates credentials on 401 and keeps the transaction queued',
    async (_, stub, Uploader) => {
      const authenticator = stubAuthenticator();
      const uploader = new Uploader({ authenticator });
      stub(uploader);
      const { complete, db } = database();

      await expect(uploader.upload({ database: db as any })).rejects.toThrow();
      expect(authenticator.invalidateCredentials).toHaveBeenCalledOnce();
      expect(complete).not.toHaveBeenCalled();
    }
  );
});

describe('old single-file path', () => {
  // The docs link to PowersyncConnector.singlefile.ts. Keep it re-exporting the renamed class for one release.
  it('re-exports PowerSyncUploader as PowersyncConnector', async () => {
    const { PowersyncConnector } = await import(
      new URL('../../../example-client/src/PowersyncConnector.singlefile.ts', import.meta.url).href
    );
    expect(PowersyncConnector).toBe(Single);
  });
});
