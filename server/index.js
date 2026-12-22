const path = require('node:path');
const express = require('express');
const bcrypt = require('bcryptjs');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { pool, initDatabase } = require('./database');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET;
const COOKIE_NAME = 'kelime_rotasi_session';
const levels = new Set(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);

app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: null
    }
  }
}));
app.use(express.json({ limit: '30kb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, '..', 'public')));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.COOKIE_SECURE === 'true',
  path: '/',
  maxAge: 14 * 24 * 60 * 60 * 1000
};

function issueSession(res, user) {
  const token = jwt.sign({ sub: String(user.id) }, JWT_SECRET, { expiresIn: '14d' });
  res.cookie(COOKIE_NAME, token, cookieOptions);
}

async function requireUser(req, res, next) {
  try {
    const token = req.cookies?.[COOKIE_NAME] || req.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Giriş yapman gerekiyor.' });
    const payload = jwt.verify(token, JWT_SECRET);
    const result = await pool.query(
      'SELECT id, name, email, phone, start_level AS "startLevel" FROM users WHERE id = $1',
      [payload.sub]
    );
    if (!result.rowCount) return res.status(401).json({ error: 'Oturum bulunamadı.' });
    req.user = result.rows[0];
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Oturumun süresi dolmuş. Tekrar giriş yap.' });
    }
    next(error);
  }
}

app.get('/api/health', async (_req, res, next) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.post('/api/auth/register', authLimiter, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '').trim();
    const password = String(req.body.password || '');
    const startLevel = String(req.body.level || 'A1');
    if (!name || !email || !phone || !password) return res.status(400).json({ error: 'Tüm alanları doldur.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Geçerli bir e-posta yaz.' });
    if (password.length < 8) return res.status(400).json({ error: 'Şifre en az 8 karakter olmalı.' });
    if (!levels.has(startLevel)) return res.status(400).json({ error: 'Seviye geçersiz.' });
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      `INSERT INTO users (name, email, phone, start_level, password_hash)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, name, email, phone, start_level AS "startLevel"`,
      [name, email, phone, startLevel, passwordHash]
    );
    issueSession(res, result.rows[0]);
    res.status(201).json({ user: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'Bu e-posta ile bir hesap var.' });
    next(error);
  }
});

app.post('/api/auth/login', authLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const result = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: 'E-posta veya şifre hatalı.' });
    }
    const safeUser = { id: user.id, name: user.name, email: user.email, phone: user.phone, startLevel: user.start_level };
    issueSession(res, safeUser);
    res.json({ user: safeUser });
  } catch (error) { next(error); }
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: undefined });
  res.json({ ok: true });
});

app.get('/api/auth/me', requireUser, (req, res) => res.json({ user: req.user }));

app.get('/api/words/:level', requireUser, async (req, res, next) => {
  try {
    const level = String(req.params.level).toUpperCase();
    if (!levels.has(level)) return res.status(400).json({ error: 'Seviye geçersiz.' });
    const result = await pool.query(
      `SELECT id, level, word, translation, definition, example, synonyms,
              (owner_id IS NOT NULL) AS "isCustom"
       FROM words WHERE level = $1 AND (owner_id IS NULL OR owner_id = $2)
       ORDER BY (owner_id IS NOT NULL), id`,
      [level, req.user.id]
    );
    res.json({ words: result.rows });
  } catch (error) { next(error); }
});

app.post('/api/words', requireUser, async (req, res, next) => {
  try {
    const level = String(req.body.level || '').toUpperCase();
    const word = String(req.body.word || '').trim();
    const translation = String(req.body.translation || '').trim();
    const definition = String(req.body.definition || '').trim();
    const example = String(req.body.example || '').trim();
    const synonyms = Array.isArray(req.body.synonyms)
      ? req.body.synonyms.map(x => String(x).trim()).filter(Boolean).slice(0, 10)
      : String(req.body.synonyms || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 10);
    if (!levels.has(level) || !word || !translation) return res.status(400).json({ error: 'Seviye, İngilizce kelime ve Türkçe anlam gerekli.' });
    if (word.length > 100 || translation.length > 200) return res.status(400).json({ error: 'Kelime alanı çok uzun.' });
    const autoDefinition = `“${word}”, Türkçede “${translation}” anlamına gelir. Bu kelimeyi bu anlamı ifade etmek için kullanabilirsin.`;
    const result = await pool.query(
      `INSERT INTO words (level, word, translation, definition, example, synonyms, owner_id)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
       RETURNING id, level, word, translation, definition, example, synonyms, true AS "isCustom"`,
      [level, word, translation, definition || autoDefinition, example || `I learned the word “${word}” today.`, JSON.stringify(synonyms), req.user.id]
    );
    res.status(201).json({ word: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'Bu kelime bu seviyede zaten ekli.' });
    next(error);
  }
});

app.get('/api/progress', requireUser, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT w.id, w.level, w.word, w.translation, w.definition, w.example, w.synonyms, p.learned_at AS "learnedAt"
       FROM progress p JOIN words w ON w.id = p.word_id
       WHERE p.user_id = $1 ORDER BY p.learned_at DESC`,
      [req.user.id]
    );
    res.json({ learned: result.rows });
  } catch (error) { next(error); }
});

app.put('/api/progress/:wordId', requireUser, async (req, res, next) => {
  try {
    const result = await pool.query(
      `INSERT INTO progress (user_id, word_id)
       SELECT $1, id FROM words
       WHERE id = $2 AND (owner_id IS NULL OR owner_id = $1)
       ON CONFLICT (user_id, word_id) DO UPDATE SET learned_at = now()
       RETURNING word_id, learned_at AS "learnedAt"`,
      [req.user.id, req.params.wordId]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Kelime bulunamadı.' });
    res.json({ learned: result.rows[0] });
  } catch (error) { next(error); }
});

app.delete('/api/progress/:wordId', requireUser, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM progress WHERE user_id = $1 AND word_id = $2', [req.user.id, req.params.wordId]);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.get('*', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'Sunucuda bir sorun oluştu.' });
});

async function start() {
  if (!JWT_SECRET || JWT_SECRET.length < 32) throw new Error('JWT_SECRET en az 32 karakter olmalı.');
  for (let attempt = 0; ; attempt++) {
    try { await initDatabase(); break; }
    catch (error) {
      if (attempt >= 30) throw error;
      console.log(`Veritabanı bekleniyor (${attempt + 1}/30)...`);
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
  app.listen(PORT, () => console.log(`Kelime Rotası çalışıyor: http://localhost:${PORT}`));
}

start().catch(error => { console.error('Uygulama başlatılamadı:', error); process.exit(1); });
