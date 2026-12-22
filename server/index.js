const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const helmet = require('helmet');
const nodemailer = require('nodemailer');
const { rateLimit } = require('express-rate-limit');
const fs = require('node:fs/promises');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { pool, initDatabase } = require('./database');
const execFileAsync = promisify(execFile);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET;
const COOKIE_NAME = 'kelime_rotasi_session';
const TERMS_VERSION = '2026-12-22';
const EMAIL_VERIFICATION_REQUIRED = process.env.EMAIL_VERIFICATION_REQUIRED === 'true';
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
app.use(express.static(path.join(__dirname, '..', 'public'), {
  setHeaders(res, filePath) {
    if (path.basename(filePath) === 'index.html' || path.basename(filePath) === 'app.js') {
      res.setHeader('Cache-Control', 'no-store');
    }
  }
}));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const resetLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false });
const pronunciationLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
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
  return token;
}

function makeMailer() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS || !process.env.SMTP_FROM) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}

function hashResetToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function hashVerificationCode(challengeId, code) {
  return crypto.createHmac('sha256', JWT_SECRET).update(`${challengeId}:${code}`).digest('hex');
}

function verificationRequiredMessage() {
  return 'E-posta doğrulaması şu an yapılandırılmadı. Uygulama yöneticisi SMTP ayarlarını eklemeli.';
}

async function sendVerificationCode(email, code, purpose) {
  const mailer = makeMailer();
  if (!mailer) throw new Error(verificationRequiredMessage());
  const subject = purpose === 'register' ? 'Kelime Rotası e-posta doğrulama kodun' : 'Kelime Rotası giriş doğrulama kodun';
  await mailer.sendMail({
    from: process.env.SMTP_FROM,
    to: email,
    subject,
    text: `Doğrulama kodun: ${code}\n\nKod 10 dakika geçerlidir. Bu isteği sen yapmadıysan bu e-postayı yok say.`,
    html: `<p>Doğrulama kodun:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>Kod 10 dakika geçerlidir. Bu isteği sen yapmadıysan bu e-postayı yok say.</p>`
  });
}

async function createEmailChallenge({ email, purpose, userId = null, registration = null }) {
  const challengeId = crypto.randomBytes(24).toString('base64url');
  const code = String(crypto.randomInt(100000, 1000000));
  await pool.query('DELETE FROM email_verification_challenges WHERE email = $1 AND purpose = $2', [email, purpose]);
  await pool.query(
    `INSERT INTO email_verification_challenges
      (id, purpose, email, user_id, pending_name, pending_phone, pending_level, pending_password_hash, terms_version, code_hash, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now() + interval '10 minutes')`,
    [challengeId, purpose, email, userId, registration?.name || null, registration?.phone || null,
      registration?.level || null, registration?.passwordHash || null, registration?.termsVersion || null,
      hashVerificationCode(challengeId, code)]
  );
  try {
    await sendVerificationCode(email, code, purpose);
  } catch (error) {
    await pool.query('DELETE FROM email_verification_challenges WHERE id = $1', [challengeId]);
    console.error('Doğrulama e-postası gönderilemedi:', error.message);
    throw new Error('E-posta doğrulama kodu gönderilemedi. SMTP ayarlarını kontrol edip tekrar dene.');
  }
  return { verificationRequired: true, challengeId, email };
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

app.get('/api/pronunciation', pronunciationLimiter, async (req, res, next) => {
  const word = String(req.query.word || '').trim();
  if (!/^[a-z][a-z' -]{0,99}$/i.test(word) || !/[a-z]/i.test(word)) {
    return res.status(400).json({ error: 'İngilizce kelime geçersiz.' });
  }
  let directory;
  try {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'kelime-rotasi-tts-'));
    const audioPath = path.join(directory, 'pronunciation.wav');
    await execFileAsync('espeak-ng', ['-v', 'en-us', '-s', '145', '-w', audioPath, word], { timeout: 8000, maxBuffer: 1024 * 1024 });
    const audio = await fs.readFile(audioPath);
    res.type('wav').set('Cache-Control', 'public, max-age=86400').send(audio);
  } catch (error) { next(error); }
  finally { if (directory) await fs.rm(directory, { recursive: true, force: true }).catch(() => {}); }
});

app.post('/api/auth/register', authLimiter, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '').trim();
    const password = String(req.body.password || '');
    const startLevel = String(req.body.level || 'A1');
    const termsAccepted = req.body.termsAccepted === true;
    if (!name || !email || !phone || !password) return res.status(400).json({ error: 'Tüm alanları doldur.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Geçerli bir e-posta yaz.' });
    if (password.length < 8) return res.status(400).json({ error: 'Şifre en az 8 karakter olmalı.' });
    if (!levels.has(startLevel)) return res.status(400).json({ error: 'Seviye geçersiz.' });
    if (!termsAccepted) return res.status(400).json({ error: 'Kullanım Koşullarını kabul etmelisin.' });
    const existing = await pool.query('SELECT 1 FROM users WHERE email = $1', [email]);
    if (existing.rowCount) return res.status(409).json({ error: 'Bu e-posta ile bir hesap var.' });
    const passwordHash = await bcrypt.hash(password, 12);
    if (!EMAIL_VERIFICATION_REQUIRED) {
      const result = await pool.query(
        `INSERT INTO users (name, email, phone, start_level, password_hash, terms_version, terms_accepted_at)
         VALUES ($1,$2,$3,$4,$5,$6,now())
         RETURNING id, name, email, phone, start_level AS "startLevel"`,
        [name, email, phone, startLevel, passwordHash, TERMS_VERSION]
      );
      const sessionToken = issueSession(res, result.rows[0]);
      return res.status(201).json({ user: result.rows[0], ...(req.get('X-Native-App') === 'kelime-rotasi' ? { token: sessionToken } : {}) });
    }
    const challenge = await createEmailChallenge({
      email, purpose: 'register',
      registration: { name, phone, level: startLevel, passwordHash, termsVersion: TERMS_VERSION }
    });
    res.status(202).json(challenge);
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'Bu e-posta ile bir hesap var.' });
    if (error.message === verificationRequiredMessage() || error.message.startsWith('E-posta doğrulama kodu gönderilemedi')) return res.status(503).json({ error: error.message });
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
    if (!EMAIL_VERIFICATION_REQUIRED) {
      const safeUser = { id: user.id, name: user.name, email: user.email, phone: user.phone, startLevel: user.start_level };
      const sessionToken = issueSession(res, safeUser);
      return res.json({ user: safeUser, ...(req.get('X-Native-App') === 'kelime-rotasi' ? { token: sessionToken } : {}) });
    }
    const challenge = await createEmailChallenge({ email, purpose: 'login', userId: user.id });
    res.status(202).json(challenge);
  } catch (error) {
    if (error.message === verificationRequiredMessage() || error.message.startsWith('E-posta doğrulama kodu gönderilemedi')) return res.status(503).json({ error: error.message });
    next(error);
  }
});

app.post('/api/auth/verify-email', authLimiter, async (req, res, next) => {
  const challengeId = String(req.body.challengeId || '');
  const code = String(req.body.code || '').trim();
  if (!/^[A-Za-z0-9_-]{32}$/.test(challengeId) || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Doğrulama kodu geçersiz veya süresi dolmuş.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(
      `SELECT * FROM email_verification_challenges WHERE id = $1 FOR UPDATE`, [challengeId]
    );
    if (!found.rowCount || found.rows[0].expires_at <= new Date()) {
      if (found.rowCount) await client.query('DELETE FROM email_verification_challenges WHERE id = $1', [challengeId]);
      await client.query('COMMIT');
      return res.status(400).json({ error: 'Doğrulama kodu geçersiz veya süresi dolmuş. Yeni kod iste.' });
    }
    const challenge = found.rows[0];
    if (challenge.attempts >= 5) {
      await client.query('COMMIT');
      return res.status(429).json({ error: 'Kod deneme hakkı doldu. Yeni doğrulama kodu iste.' });
    }
    const expected = Buffer.from(challenge.code_hash, 'hex');
    const actual = Buffer.from(hashVerificationCode(challengeId, code), 'hex');
    if (!crypto.timingSafeEqual(expected, actual)) {
      await client.query('UPDATE email_verification_challenges SET attempts = attempts + 1 WHERE id = $1', [challengeId]);
      await client.query('COMMIT');
      return res.status(400).json({ error: 'Doğrulama kodu hatalı.' });
    }
    let user;
    if (challenge.purpose === 'register') {
      const created = await client.query(
        `INSERT INTO users (name, email, phone, start_level, password_hash, terms_version, terms_accepted_at, email_verified_at)
         VALUES ($1,$2,$3,$4,$5,$6,now(),now())
         RETURNING id, name, email, phone, start_level AS "startLevel"`,
        [challenge.pending_name, challenge.email, challenge.pending_phone, challenge.pending_level, challenge.pending_password_hash, challenge.terms_version]
      );
      user = created.rows[0];
    } else {
      const updated = await client.query(
        `UPDATE users SET email_verified_at = COALESCE(email_verified_at, now())
         WHERE id = $1 RETURNING id, name, email, phone, start_level AS "startLevel"`, [challenge.user_id]
      );
      if (!updated.rowCount) {
        await client.query('DELETE FROM email_verification_challenges WHERE id = $1', [challengeId]);
        await client.query('COMMIT');
        return res.status(400).json({ error: 'Hesap bulunamadı. Tekrar giriş yap.' });
      }
      user = updated.rows[0];
    }
    await client.query('DELETE FROM email_verification_challenges WHERE id = $1', [challengeId]);
    await client.query('COMMIT');
    const sessionToken = issueSession(res, user);
    res.json({ user, ...(req.get('X-Native-App') === 'kelime-rotasi' ? { token: sessionToken } : {}) });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') return res.status(409).json({ error: 'Bu e-posta ile bir hesap var. Giriş yapmayı dene.' });
    next(error);
  } finally { client.release(); }
});

app.post('/api/auth/resend-verification', resetLimiter, async (req, res, next) => {
  const challengeId = String(req.body.challengeId || '');
  if (!/^[A-Za-z0-9_-]{32}$/.test(challengeId)) return res.status(400).json({ error: 'Doğrulama isteği geçersiz.' });
  try {
    const found = await pool.query('SELECT * FROM email_verification_challenges WHERE id = $1 AND expires_at > now()', [challengeId]);
    if (!found.rowCount) return res.status(400).json({ error: 'Kod isteğinin süresi dolmuş. Baştan giriş veya kayıt yap.' });
    const pending = found.rows[0];
    const challenge = await createEmailChallenge({
      email: pending.email,
      purpose: pending.purpose,
      userId: pending.user_id,
      registration: pending.purpose === 'register' ? {
        name: pending.pending_name,
        phone: pending.pending_phone,
        level: pending.pending_level,
        passwordHash: pending.pending_password_hash,
        termsVersion: pending.terms_version
      } : null
    });
    res.json({ verificationRequired: true, challengeId: challenge.challengeId, email: challenge.email });
  } catch (error) {
    if (error.message === verificationRequiredMessage() || error.message.startsWith('E-posta doğrulama kodu gönderilemedi')) return res.status(503).json({ error: error.message });
    next(error);
  }
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: undefined });
  res.json({ ok: true });
});

app.post('/api/auth/forgot-password', resetLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Geçerli bir e-posta yaz.' });
    const found = await pool.query('SELECT id, email FROM users WHERE email = $1', [email]);
    if (!found.rowCount) {
      return res.json({
        accountExists: false,
        message: 'Bu e-posta ile hesap bulamadık. Kayıt olmak için aşağıdaki düğmeyi kullan.'
      });
    }

    const mailer = makeMailer();
    if (!mailer) return res.status(503).json({ error: 'Parola sıfırlama e-postası henüz yapılandırılmadı. Uygulama yöneticisi SMTP ayarlarını eklemeli.' });

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashResetToken(rawToken);
    await pool.query('DELETE FROM password_reset_tokens WHERE user_id = $1', [found.rows[0].id]);
    await pool.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1,$2,now() + interval '30 minutes')`,
      [found.rows[0].id, tokenHash]
    );
    const baseUrl = String(process.env.PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
    const resetUrl = req.get('X-Native-App') === 'kelime-rotasi'
      ? `kelimerotasi://reset?token=${encodeURIComponent(rawToken)}`
      : `${baseUrl}/?resetToken=${encodeURIComponent(rawToken)}`;
    try {
      await mailer.sendMail({
        from: process.env.SMTP_FROM,
        to: found.rows[0].email,
        subject: 'Kelime Rotası parola sıfırlama',
        text: `Parolanı yenilemek için bu bağlantıyı 30 dakika içinde aç: ${resetUrl}\n\nBu isteği sen yapmadıysan bu e-postayı yok say.`,
        html: `<p>Parolanı yenilemek için aşağıdaki bağlantıyı 30 dakika içinde aç:</p><p><a href="${resetUrl}">Yeni parola belirle</a></p><p>Bu isteği sen yapmadıysan bu e-postayı yok say.</p>`
      });
    } catch (error) {
      await pool.query('DELETE FROM password_reset_tokens WHERE token_hash = $1', [tokenHash]);
      console.error('Parola sıfırlama e-postası gönderilemedi:', error.message);
      return res.status(503).json({ error: 'Sıfırlama e-postası gönderilemedi. E-posta ayarlarını kontrol edip tekrar dene.' });
    }
    res.json({ accountExists: true, message: 'Sıfırlama bağlantısını e-posta adresine gönderdik.' });
  } catch (error) { next(error); }
});

app.post('/api/auth/reset-password', resetLimiter, async (req, res, next) => {
  const token = String(req.body.token || '');
  const password = String(req.body.password || '');
  if (!token || token.length > 200) return res.status(400).json({ error: 'Sıfırlama bağlantısı geçersiz veya süresi dolmuş.' });
  if (password.length < 8) return res.status(400).json({ error: 'Şifre en az 8 karakter olmalı.' });
  const client = await pool.connect();
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    await client.query('BEGIN');
    const found = await client.query(
      `SELECT id, user_id FROM password_reset_tokens
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE`,
      [hashResetToken(token)]
    );
    if (!found.rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Sıfırlama bağlantısı geçersiz veya süresi dolmuş.' });
    }
    const reset = found.rows[0];
    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, reset.user_id]);
    await client.query('UPDATE password_reset_tokens SET used_at = now() WHERE id = $1', [reset.id]);
    await client.query('DELETE FROM password_reset_tokens WHERE user_id = $1 AND id <> $2', [reset.user_id, reset.id]);
    await client.query('COMMIT');
    res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: undefined });
    res.json({ ok: true, message: 'Parolan güncellendi. Yeni parolanla giriş yapabilirsin.' });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally { client.release(); }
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
    const autoDefinition = `“${word}”, İngilizcede “${translation}” anlamında kullanılan bir kelimedir; cümledeki bağlamına göre anlamı değişebilir.`;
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
      `SELECT w.id, w.level, w.word, w.translation, w.definition, w.example, w.synonyms, p.status, p.learned_at AS "learnedAt"
       FROM progress p JOIN words w ON w.id = p.word_id
       WHERE p.user_id = $1 ORDER BY p.learned_at DESC`,
      [req.user.id]
    );
    res.json({ learned: result.rows });
  } catch (error) { next(error); }
});

app.put('/api/progress/:wordId', requireUser, async (req, res, next) => {
  try {
    const status = String(req.body.status || 'learned');
    if (!['review', 'learned', 'memorized'].includes(status)) return res.status(400).json({ error: 'Kelime durumu geçersiz.' });
    const result = await pool.query(
      `INSERT INTO progress (user_id, word_id, status)
       SELECT $1, id, $3 FROM words
       WHERE id = $2 AND (owner_id IS NULL OR owner_id = $1)
       ON CONFLICT (user_id, word_id) DO UPDATE SET status = EXCLUDED.status, learned_at = now()
       RETURNING word_id, status, learned_at AS "learnedAt"`,
      [req.user.id, req.params.wordId, status]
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
