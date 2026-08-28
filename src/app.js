import express from 'express';
import dotenv from 'dotenv';
import orgsRouter from './routes/orgs.js';
import authRouter from './routes/auth.js';
import integrationsRouter from './routes/integrations.js';
import usageRouter from './routes/usage.js';
import infraUsageRouter from './routes/infra-usage.js';
import manualSpendRouter from './routes/manual-spend.js';
import proxyRouter from './routes/proxy.js';
import evalHarnessRouter from './routes/evalHarness.js';
import { requireAuth, requireAdmin } from './middleware/auth.js';

dotenv.config();

// Top-Level Process Crash Protection & Logging
process.on('uncaughtException', (err, origin) => {
  const timestamp = new Date().toISOString();
  console.error(`[Process Uncaught Exception] [${timestamp}] Origin: ${origin}\nError: ${err?.message || err}\nStack: ${err?.stack || 'No stack'}`);
  
  // Only exit on fatal unrecoverable system conditions (e.g. OOM)
  const isFatalSystemError = err?.code === 'ERR_ASSERTION' || err?.message?.includes('out of memory');
  if (isFatalSystemError) {
    console.error(`[Process Fatal System Error] Exiting process due to unrecoverable condition: ${err?.message}`);
    process.exit(1);
  }
});

process.on('unhandledRejection', (reason, promise) => {
  const timestamp = new Date().toISOString();
  const errMsg = reason instanceof Error ? reason.message : String(reason);
  const errStack = reason instanceof Error ? reason.stack : 'No stack';
  console.error(`[Process Unhandled Rejection] [${timestamp}]\nReason: ${errMsg}\nStack: ${errStack}`);
});

const app = express();
app.set('trust proxy', true);
const PORT = process.env.PORT || 5000;

// Log Content-Length of incoming proxy requests before parsing
app.use((req, res, next) => {
  if (req.path.startsWith('/api/proxy/')) {
    const contentLength = req.headers['content-length'];
    console.log(`[Proxy Request Init] Path: ${req.path}, Content-Length: ${contentLength || 'unknown'} bytes`);
  }
  next();
});

app.use(express.json({ limit: '25mb' }));

// Dynamic CORS Middleware
app.use((req, res, next) => {
  const allowed = process.env.ALLOWED_ORIGINS;
  const origin = req.headers.origin;
  if (!allowed || allowed === '*') {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else {
    const allowedOrigins = allowed.split(',').map(o => o.trim());
    if (allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    }
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Project-Name,X-Project-Path,X-Api-Key');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Register API Routes
app.use('/api', orgsRouter);
app.use('/api', authRouter);
app.use('/api', integrationsRouter);
app.use('/api', usageRouter);
app.use('/api', infraUsageRouter);
app.use('/api', manualSpendRouter);
app.use('/api', proxyRouter);
app.use('/api/internal/eval-harness', evalHarnessRouter);

// Temporary Diagnostics Route (will be removed in final PR/commit)
app.get('/api/debug-env', requireAuth, requireAdmin, (req, res) => {
  res.json({
    status: 'ok',
    environment: {
      KV_URL: !!process.env.KV_URL,
      KV_REST_API_URL: !!process.env.KV_REST_API_URL,
      KV_REST_API_TOKEN: !!process.env.KV_REST_API_TOKEN,
      UPSTASH_REDIS_REST_URL: !!process.env.UPSTASH_REDIS_REST_URL,
      UPSTASH_REDIS_REST_TOKEN: !!process.env.UPSTASH_REDIS_REST_TOKEN,
      REDIS_URL: !!process.env.REDIS_URL,
      NODE_ENV: process.env.NODE_ENV,
      VERCEL_ENV: process.env.VERCEL_ENV
    }
  });
});

// Basic Health Check Route
app.get('/health', (req, res) => {
  res.json({ status: 'ok', time: new Date() });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('[Unhandled Error]:', err.stack);
  res.status(500).json({ error: 'Internal server error.' });
});

// Start Server if not imported by test suites
if (process.env.NODE_ENV !== 'test' || process.env.LISTEN_IN_TEST === 'true') {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[SaaSCheck Backend] Server is running on port ${PORT} (0.0.0.0)`);
    
    // Start background jobs out of band
    import('./services/backgroundJobs.js')
      .then(({ startBackgroundJobs }) => startBackgroundJobs())
      .catch((err) => console.error('Failed to start background jobs:', err));
  });
}

export default app;
