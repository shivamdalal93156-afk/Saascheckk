import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from '../src/config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigration() {
  try {
    // 1. Create schema_migrations table if not exists
    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL
      );
    `);

    // 2. Standalone ALTER TYPE for providers outside transaction
    console.log("Executing standalone enum alteration for 'vercel'...");
    try {
      await pool.query("ALTER TYPE provider_enum ADD VALUE 'vercel'");
      console.log("Successfully added 'vercel' to provider_enum.");
    } catch (e) {
      if (e.message.includes('already exists') || e.code === '42710') {
        console.log("'vercel' already exists in provider_enum, skipping.");
      } else {
        throw e;
      }
    }

    console.log("Executing standalone enum alteration for 'github'...");
    try {
      await pool.query("ALTER TYPE provider_enum ADD VALUE 'github'");
      console.log("Successfully added 'github' to provider_enum.");
    } catch (e) {
      if (e.message.includes('already exists') || e.code === '42710') {
        console.log("'github' already exists in provider_enum, skipping.");
      } else {
        throw e;
      }
    }

    const extraProviders = ['twilio', 'datadog', 'mistral'];
    for (const provider of extraProviders) {
      console.log(`Executing standalone enum alteration for '${provider}'...`);
      try {
        await pool.query(`ALTER TYPE provider_enum ADD VALUE '${provider}'`);
        console.log(`Successfully added '${provider}' to provider_enum.`);
      } catch (e) {
        if (e.message.includes('already exists') || e.code === '42710') {
          console.log(`'${provider}' already exists in provider_enum, skipping.`);
        } else {
          throw e;
        }
      }
    }

    // 3. Check if organizations table exists to seed the baseline migration if necessary
    const tableCheck = await pool.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name = 'organizations'
      );
    `);
    const orgsExist = tableCheck.rows[0].exists;

    // 4. Fetch already applied migrations
    const appliedRes = await pool.query("SELECT name FROM schema_migrations");
    const appliedMigrations = new Set(appliedRes.rows.map(r => r.name));

    // 5. Read migration files from directory
    const migrationsDir = fileURLToPath(new URL('../database/migrations', import.meta.url));
    const files = fs.readdirSync(migrationsDir)
      .filter(f => f.endsWith('.sql'))
      .sort();

    console.log(`\nFound ${files.length} migration files in directory.`);

    for (const file of files) {
      // If the file is 001_initial_schema.sql and organizations already exist, mark it as applied if not already logged
      if (file === '001_initial_schema.sql' && orgsExist && !appliedMigrations.has(file)) {
        console.log(`Table 'organizations' already exists. Seeding ${file} as already applied in migrations log.`);
        await pool.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        appliedMigrations.add(file);
        continue;
      }

      if (appliedMigrations.has(file)) {
        console.log(`Migration ${file} is already applied, skipping.`);
        continue;
      }

      const sqlPath = fileURLToPath(new URL(`../database/migrations/${file}`, import.meta.url));
      console.log(`Applying pending migration: ${file}`);
      const sql = fs.readFileSync(sqlPath, 'utf8');
      
      // Execute the migration query
      await pool.query(sql);
      
      // Record in log table
      await pool.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      console.log(`Migration ${file} applied and logged successfully!`);
    }

    console.log('\nMigration pipeline completed successfully!');
  } catch (err) {
    console.error('Migration run failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runMigration();
