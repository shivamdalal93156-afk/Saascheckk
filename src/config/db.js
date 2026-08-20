import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL environment variable is missing.');
}

// Serverless-safe pool configuration (Supabase session pool size limit is 15 connections total)
const maxConnections = parseInt(process.env.DB_POOL_MAX || '20', 10);
const idleTimeout = parseInt(process.env.DB_IDLE_TIMEOUT_MS || '5000', 10);

export const pool = new Pool({
  connectionString,
  max: maxConnections, // Allow up to 20 connections for concurrent proxy batching
  idleTimeoutMillis: idleTimeout,
  connectionTimeoutMillis: 15000, // 15s connection timeout for concurrent bursts
  ssl: {
    rejectUnauthorized: false // Required for Supabase / AWS RDS hosted instances
  }
});

// Handle idle pooler connection resets gracefully without crashing process
pool.on('error', (err) => {
  console.error('[DB Pool Idle Connection Error]:', err.message);
});

export const query = async (text, params) => {
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await pool.query(text, params);
    } catch (err) {
      lastErr = err;
      const isTransient = /connection terminated|timeout|ECONNRESET/i.test(err.message || '');
      if (isTransient && attempt < 3) {
        await new Promise(r => setTimeout(r, attempt * 500));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
};
