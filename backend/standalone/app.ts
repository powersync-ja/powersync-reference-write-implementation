import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import * as OpenApiValidator from 'express-openapi-validator';
import { postTransactionBatch } from './src/api/data.ts';
import { requireAuth } from './src/auth/middleware.ts';
import { verifier } from './src/auth/verifier.ts';
import { getPersister } from './src/persistence/persister.ts';
import logRequest from './src/middleware/logger.ts';
import type { Request, Response, NextFunction } from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(logRequest);

app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, PATCH, DELETE');
  res.setHeader('Access-Control-Allow-Headers', 'X-Requested-With,content-type,authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Writes require a valid bearer token; see src/auth/verifier.ts to swap providers.
// Auth runs before body parsing and validation, so unauthenticated callers only ever see a 401.
app.use('/api/data', requireAuth(verifier));
app.use(express.json());

app.use(
  OpenApiValidator.middleware({
    apiSpec: path.join(__dirname, '../shared/powersync-reference-write-endpoint.openapi.yaml'),
    validateRequests: true,
    validateResponses: false,
    // The health check is outside the OpenAPI contract.
    ignorePaths: /^\/$/
  })
);

app.get('/', async (_req: Request, res: Response) => {
  try {
    await (await getPersister()).ping();
    res.status(200).send({ message: 'backend' });
  } catch (error) {
    console.error('Health check failed:', error);
    res.status(503).send({ message: 'database unavailable' });
  }
});

app.post('/api/data', postTransactionBatch);

const errorHandler = (err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  res.status(err.status || 500).send({ message: err.message });
};
app.use(errorHandler);

export default app;
