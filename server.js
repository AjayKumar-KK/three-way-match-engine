import 'dotenv/config';
import express from 'express';
import morgan from 'morgan';
import swaggerUi from 'swagger-ui-express';
import { connectDB } from './src/config/db.js';
import documentRoutes from './src/routes/documents.js';
import matchRoutes from './src/routes/match.js';
import { errorHandler, notFoundHandler } from './src/middleware/errorHandler.js';
import { openapiSpec } from './src/openapi.js';

const app = express();

app.use(express.json({ limit: '5mb' }));
app.use(morgan('dev'));

// Interactive Swagger UI at /docs.
app.use(
  '/docs',
  swaggerUi.serve,
  swaggerUi.setup(openapiSpec, {
    customSiteTitle: 'Three-Way Match Engine — API Docs',
    swaggerOptions: { persistAuthorization: true, defaultModelsExpandDepth: 1 },
  })
);

// Raw OpenAPI JSON.
app.get('/openapi.json', (_req, res) => res.json(openapiSpec));

// Health / landing.
app.get('/', (req, res) => {
  res.json({
    name: 'three-way-match-engine',
    status: 'ok',
    docs: `http://${req.headers.host}/docs`,
    openapi: `http://${req.headers.host}/openapi.json`,
    endpoints: {
      uploadDocument: 'POST /documents/upload',
      getDocument: 'GET /documents/:id',
      getMatch: 'GET /match/:poNumber',
    },
  });
});

app.use('/documents', documentRoutes);
app.use('/match', matchRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

const PORT = process.env.PORT || 3000;

async function start() {
  try {
    await connectDB();
    console.log('✓ MongoDB connected');
    app.listen(PORT, () => {
      console.log(`✓ Server listening on http://localhost:${PORT}`);
      console.log(`✓ Swagger UI:  http://localhost:${PORT}/docs`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();
