const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      start_level TEXT NOT NULL CHECK (start_level IN ('A1','A2','B1','B2','C1','C2')),
      password_hash TEXT NOT NULL,
      email_verified_at TIMESTAMPTZ,
      terms_version TEXT NOT NULL DEFAULT '2026-12-22',
      terms_accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_version TEXT NOT NULL DEFAULT '2026-12-22';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ NOT NULL DEFAULT now();
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
    CREATE TABLE IF NOT EXISTS words (
      id BIGSERIAL PRIMARY KEY,
      level TEXT NOT NULL CHECK (level IN ('A1','A2','B1','B2','C1','C2')),
      word TEXT NOT NULL,
      translation TEXT NOT NULL,
      definition TEXT NOT NULL,
      example TEXT NOT NULL,
      synonyms JSONB NOT NULL DEFAULT '[]'::jsonb,
      owner_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS words_global_unique
      ON words(level, lower(word)) WHERE owner_id IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS words_custom_unique
      ON words(owner_id, level, lower(word)) WHERE owner_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS progress (
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      word_id BIGINT NOT NULL REFERENCES words(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'learned' CHECK (status IN ('review','learned','memorized')),
      learned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, word_id)
    );
    ALTER TABLE progress ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'learned';
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'progress_status_check') THEN
        ALTER TABLE progress ADD CONSTRAINT progress_status_check CHECK (status IN ('review','learned','memorized'));
      END IF;
    END $$;
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS email_verification_challenges (
      id TEXT PRIMARY KEY,
      purpose TEXT NOT NULL CHECK (purpose IN ('register','login')),
      email TEXT NOT NULL,
      user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
      pending_name TEXT,
      pending_phone TEXT,
      pending_level TEXT,
      pending_password_hash TEXT,
      terms_version TEXT,
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS email_challenge_email_idx ON email_verification_challenges(email, purpose, created_at DESC);
    CREATE INDEX IF NOT EXISTS progress_user_idx ON progress(user_id, learned_at DESC);
  `);

  const wordsPath = path.join(__dirname, '..', 'data', 'words.json');
  const words = JSON.parse(fs.readFileSync(wordsPath, 'utf8'));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const item of words) {
      await client.query(
        `INSERT INTO words (level, word, translation, definition, example, synonyms)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT DO NOTHING`,
        [item.level, item.word, item.translation, item.definition, item.example, JSON.stringify(item.synonyms)]
      );
      await client.query(
        `UPDATE words SET translation = $3, definition = $4, example = $5, synonyms = $6::jsonb
         WHERE owner_id IS NULL AND level = $1 AND lower(word) = lower($2)`,
        [item.level, item.word, item.translation, item.definition, item.example, JSON.stringify(item.synonyms)]
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { pool, initDatabase };
