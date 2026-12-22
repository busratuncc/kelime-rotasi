const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const levelNames = ['Başlangıç', 'Temel', 'Orta altı', 'Orta üstü', 'İleri', 'Yetkin'];
const $ = id => document.getElementById(id);
const state = { user: null, page: 'dashboard', currentLevel: 'A1', index: 0, revealed: false, words: {}, learned: new Set(), statuses: new Map() };
const screenStorageKey = 'kelimerotasi_screen_v1';
const progressStatuses = { review: 'Tekrar et', learned: 'Öğrendim', memorized: 'Ezberledim' };
let pendingChallenge = null;
let verificationReturnMode = 'login';
let activePronunciationAudio = null;

function storageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function storageSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* Page navigation still works when storage is blocked. */ }
}

function storageRemove(key) {
  try { localStorage.removeItem(key); } catch { /* Storage can be unavailable in restricted browser modes. */ }
}

function saveScreen() {
  if (!state.user) return;
  const screen = { userId: String(state.user.id), page: state.page, level: state.currentLevel, index: state.index, revealed: state.revealed };
  storageSet(screenStorageKey, JSON.stringify(screen));
  const params = new URLSearchParams();
  params.set('screen', screen.page);
  params.set('level', screen.level);
  params.set('index', String(screen.index));
  history.replaceState(history.state, '', `${location.pathname}?${params.toString()}`);
}

async function api(path, options = {}) {
  const response = await fetch(`api${path}`, {
    credentials: 'same-origin',
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'İstek tamamlanamadı.');
  return body;
}

function notify(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  setTimeout(() => $('toast').classList.remove('show'), 2600);
}

function showAuth(mode = 'login') {
  $('appLoading').classList.add('hidden');
  document.documentElement.classList.remove('booting');
  $('authView').classList.remove('hidden');
  for (const id of ['dashboard', 'studyView', 'learnedView', 'forgotView']) $(id).classList.add('hidden');
  $('emailVerifyPanel').classList.add('hidden');
  document.querySelector('.auth-tabs').classList.remove('hidden');
  $('profileBtn').classList.add('hidden');
  $('logoutBtn').classList.add('hidden');
  $('learnedTop').classList.add('hidden');
  switchAuth(mode);
}

function showEmailVerification(result, mode) {
  pendingChallenge = { id: result.challengeId, email: result.email };
  verificationReturnMode = mode;
  $('loginForm').classList.add('hidden');
  $('registerForm').classList.add('hidden');
  $('emailVerifyPanel').classList.remove('hidden');
  document.querySelector('.auth-tabs').classList.add('hidden');
  $('emailVerifyCode').value = '';
  $('emailVerifyNotice').textContent = '';
  $('emailVerifyHint').textContent = `${result.email} adresine gönderilen 6 haneli kodu yaz.`;
  $('emailVerifyCode').focus();
}

function showForgot(token = '') {
  $('appLoading').classList.add('hidden');
  document.documentElement.classList.remove('booting');
  for (const id of ['authView', 'dashboard', 'studyView', 'learnedView']) $(id).classList.add('hidden');
  $('forgotView').classList.remove('hidden');
  $('resetNotice').textContent = '';
  $('forgotRegisterBtn').classList.add('hidden');
  const isReset = Boolean(token);
  $('forgotRequest').classList.toggle('hidden', isReset);
  $('resetPanel').classList.toggle('hidden', !isReset);
  if (isReset) $('resetToken').value = token;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function showLegal(which = 'privacy') {
  const privacy = which === 'privacy';
  $('legalTitle').textContent = privacy ? 'Gizlilik ve Aydınlatma Metni' : 'Kullanım Koşulları';
  $('privacyContent').classList.toggle('hidden', !privacy);
  $('termsContent').classList.toggle('hidden', privacy);
  $('legalPrivacyTab').classList.toggle('active', privacy);
  $('legalTermsTab').classList.toggle('active', !privacy);
  if (!$('legalDialog').open) $('legalDialog').showModal();
}

function switchAuth(mode) {
  $('loginForm').classList.toggle('hidden', mode !== 'login');
  $('registerForm').classList.toggle('hidden', mode !== 'register');
  $('loginTab').classList.toggle('active', mode === 'login');
  $('registerTab').classList.toggle('active', mode === 'register');
}

async function populateCountryCodes() {
  const response = await fetch('countries.json');
  if (!response.ok) throw new Error('Ülke kodları yüklenemedi.');
  const countries = await response.json();
  const select = $('countryCode');
  for (const [flag, name, code] of countries) {
    const option = document.createElement('option');
    option.value = code;
    option.textContent = `${flag} ${code} · ${name}`;
    select.append(option);
  }
  select.value = '+90';
}

function showPage(page) {
  state.page = page;
  saveScreen();
  $('appLoading').classList.add('hidden');
  document.documentElement.classList.remove('booting');
  for (const id of ['dashboard', 'studyView', 'learnedView']) $(id).classList.toggle('hidden', id !== page);
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (page === 'studyView') renderStudy();
  if (page === 'learnedView') renderLearned();
}

function wordsFor(level) { return state.words[level] || []; }
function learnedCount(level) { return wordsFor(level).filter(word => state.learned.has(String(word.id))).length; }
function levelPercent(level) {
  const total = wordsFor(level).length;
  return total ? Math.round(learnedCount(level) / total * 100) : 0;
}

function maxUnlockedIndex() {
  let index = levels.indexOf(state.user.startLevel || 'A1');
  for (let current = index; current < levels.length - 1; current++) {
    if (levelPercent(levels[current]) >= 80) index = current + 1;
    else break;
  }
  return index;
}

async function loadUserData() {
  const [wordResults, progress] = await Promise.all([
    Promise.all(levels.map(level => api(`/words/${level}`))),
    api('/progress')
  ]);
  state.words = Object.fromEntries(levels.map((level, index) => [level, wordResults[index].words]));
  state.statuses = new Map(progress.learned.map(item => [String(item.id), item.status || 'learned']));
  state.learned = new Set([...state.statuses].filter(([, status]) => status === 'learned' || status === 'memorized').map(([id]) => id));
  renderDashboard();
}

async function startSession(user) {
  state.user = user;
  state.currentLevel = user.startLevel || 'A1';
  state.index = 0;
  state.page = 'dashboard';
  state.revealed = false;
  $('authView').classList.add('hidden');
  $('forgotView').classList.add('hidden');
  for (const id of ['dashboard', 'studyView', 'learnedView']) $(id).classList.add('hidden');
  $('appLoading').classList.remove('hidden');
  $('profileName').textContent = user.name.split(' ')[0];
  $('avatar').textContent = user.name.trim()[0].toUpperCase();
  $('welcomeTitle').textContent = `Merhaba, ${user.name.split(' ')[0]} 👋`;
  try {
    await loadUserData();
    let saved = null;
    try { saved = JSON.parse(storageGet(screenStorageKey) || 'null'); }
    catch { storageRemove(screenStorageKey); }
    if (saved?.userId === String(user.id)) {
      if (levels.includes(saved.level)) state.currentLevel = saved.level;
      state.index = Math.max(0, Number(saved.index) || 0);
      state.revealed = saved.revealed === true;
      state.page = ['dashboard', 'studyView', 'learnedView'].includes(saved.page) ? saved.page : 'dashboard';
    }
    const params = new URLSearchParams(location.search);
    const urlPage = params.get('screen');
    const urlLevel = params.get('level');
    const urlIndex = params.get('index');
    if (['dashboard', 'studyView', 'learnedView'].includes(urlPage)) state.page = urlPage;
    if (levels.includes(urlLevel)) state.currentLevel = urlLevel;
    if (urlIndex !== null && Number.isFinite(Number(urlIndex))) state.index = Math.max(0, Number(urlIndex));
    renderDashboard();
    $('profileBtn').classList.remove('hidden');
    $('logoutBtn').classList.remove('hidden');
    $('learnedTop').classList.remove('hidden');
    showPage(state.page);
  } catch (error) {
    $('appLoading').textContent = `Ekran yüklenemedi: ${error.message} Sayfayı yenileyip tekrar dene.`;
    $('appLoading').classList.remove('hidden');
    document.documentElement.classList.remove('booting');
  }
}

function renderDashboard() {
  const unlocked = maxUnlockedIndex();
  $('levels').innerHTML = levels.map((level, index) => `
    <button class="level ${level === state.currentLevel ? 'active' : ''} ${index > unlocked ? 'locked' : ''}" data-level="${level}" ${index > unlocked ? 'disabled' : ''}>
      <b>${level}</b>${index <= unlocked && levelPercent(level) >= 80 ? '<span class="tick">✓</span>' : ''}
      <small>${index > unlocked ? '🔒 Kilitli' : levelNames[index]}</small>
    </button>`).join('');
  document.querySelectorAll('.level:not(.locked)').forEach(button => button.onclick = () => {
    state.currentLevel = button.dataset.level;
    state.index = 0;
    saveScreen();
    renderDashboard();
  });

  const words = wordsFor(state.currentLevel);
  const learned = learnedCount(state.currentLevel);
  const percent = levelPercent(state.currentLevel);
  $('heroTag').textContent = `${state.currentLevel} · ${levelNames[levels.indexOf(state.currentLevel)].toUpperCase()}`;
  $('heroTitle').textContent = `${state.currentLevel} kelimelerini keşfet.`;
  $('wordCount').textContent = `${words.length} kelime`;
  $('totalStat').textContent = words.length;
  $('learnedStat').textContent = learned;
  $('progressRing').style.setProperty('--progress', `${percent}%`);
  $('progressPct').textContent = `${percent}%`;
  $('progressCaption').textContent = percent >= 80 ? 'Harika! Sonraki seviyenin kilidi açıldı.' : percent ? 'Devam et, çok iyi gidiyorsun!' : 'İlk kelimeni öğrenerek başla';
  const nextIndex = Math.min(maxUnlockedIndex() + 1, levels.length - 1);
  $('nextTitle').textContent = `${levels[nextIndex]} · ${levelNames[nextIndex]}`;
  $('nextDesc').textContent = maxUnlockedIndex() === levels.length - 1
    ? 'Son seviyedesin. Kelimelerini gözden geçirmeye devam et.'
    : `Bir sonraki seviyeyi açmak için ${state.currentLevel} kelimelerinin en az %80’ini öğren.`;
  $('learnedTopCount').textContent = state.learned.size;
  renderStudy();
  renderLearned();
}

function renderStudy() {
  const words = wordsFor(state.currentLevel);
  if (!words.length) {
    $('studyWord').textContent = 'Bu seviyede kelime yok';
    $('studyMeaning').textContent = '';
    return;
  }
  state.index = Math.max(0, Math.min(state.index, words.length - 1));
  const word = words[state.index];
  $('studyHeading').textContent = `${state.currentLevel} kelimeleri`;
  $('studyLevel').textContent = `${state.currentLevel} · ${String(state.index + 1).padStart(2, '0')}`;
  $('studyWord').textContent = word.word;
  $('studyMeaning').textContent = word.translation;
  $('wordDefinition').textContent = word.definition;
  $('wordExample').textContent = word.example;
  $('wordSynonyms').textContent = Array.isArray(word.synonyms) && word.synonyms.length ? word.synonyms.join(', ') : 'Bu kelime için yakın eş anlamlı eklenmemiş.';
  $('wordInfo').classList.remove('hidden');
  $('studyMeaning').classList.remove('hidden');
  document.querySelectorAll('[data-progress-status]').forEach(button => {
    const selected = (state.statuses.get(String(word.id)) || 'review') === button.dataset.progressStatus;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  const memorizedCount = [...state.statuses.values()].filter(status => status === 'memorized').length;
  const reviewCount = [...state.statuses.values()].filter(status => status === 'review').length;
  const learnedOnlyCount = [...state.statuses.values()].filter(status => status === 'learned').length;
  $('studyProgress').textContent = `${reviewCount} tekrar · ${learnedOnlyCount} öğrendim · ${memorizedCount} ezberlendi`;
  $('prevWord').disabled = state.index === 0;
  $('prevWord').style.opacity = state.index === 0 ? '.45' : '1';
  $('nextWord').textContent = 'Sonraki kelime →';
}

function renderLearned() {
  const groups = Object.entries(progressStatuses).map(([status, label]) => {
    const items = levels.flatMap(level => wordsFor(level).filter(word => state.statuses.get(String(word.id)) === status));
    return `<section class="status-group"><div class="status-group-head"><h2>${label}</h2><span>${items.length}</span></div>${items.length
      ? items.map(word => `<div class="learned-item"><div><strong>${escapeHtml(word.word)}</strong><small>${word.level} · ${escapeHtml(word.translation)}</small></div></div>`).join('')
      : '<p class="status-empty">Bu listede henüz kelime yok.</p>'}</section>`;
  });
  $('totalLearned').textContent = state.learned.size;
  $('learnedTopCount').textContent = state.learned.size;
  $('learnedList').innerHTML = groups.join('');
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

async function saveProgress(status) {
  const word = wordsFor(state.currentLevel)[state.index];
  if (!word) return;
  try {
    await api(`/progress/${word.id}`, { method: 'PUT', body: JSON.stringify({ status }) });
    state.statuses.set(String(word.id), status);
    if (status === 'review') state.learned.delete(String(word.id));
    else state.learned.add(String(word.id));
    if (state.index < wordsFor(state.currentLevel).length - 1) state.index++;
    state.revealed = false;
    saveScreen();
    renderDashboard();
    notify(`${progressStatuses[status]} olarak kaydedildi.`);
  } catch (error) { notify(error.message); }
}

function speakEnglish(text) {
  if (activePronunciationAudio) {
    activePronunciationAudio.pause();
    activePronunciationAudio.currentTime = 0;
  }
  activePronunciationAudio = new Audio(`api/pronunciation?word=${encodeURIComponent(text)}`);
  activePronunciationAudio.play().catch(() => {});
}

async function register() {
  const button = $('registerBtn');
  if (!$('termsAgree').checked) return notify('Kullanım Koşullarını kabul etmelisin.');
  button.disabled = true;
  try {
    const result = await api('/auth/register', { method: 'POST', body: JSON.stringify({
      name: $('regName').value.trim(),
      email: $('regEmail').value.trim(),
      phone: `${$('countryCode').value} ${$('regPhone').value.trim()}`,
      password: $('regPassword').value,
      level: $('startLevel').value,
      termsAccepted: $('termsAgree').checked
    }) });
    if (result.verificationRequired) showEmailVerification(result, 'register');
    else await startSession(result.user);
  } catch (error) { notify(error.message); }
  finally { button.disabled = false; }
}

async function sendResetLink() {
  const button = $('sendResetBtn');
  button.disabled = true;
  $('resetNotice').textContent = '';
  $('forgotRegisterBtn').classList.add('hidden');
  try {
    const result = await api('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: $('forgotEmail').value.trim() }) });
    $('resetNotice').textContent = result.message;
    if (!result.accountExists) $('forgotRegisterBtn').classList.remove('hidden');
  } catch (error) { $('resetNotice').textContent = error.message; }
  finally { button.disabled = false; }
}

async function resetPassword() {
  const password = $('resetPassword').value;
  if (password.length < 8) return notify('Şifre en az 8 karakter olmalı.');
  if (password !== $('resetPasswordAgain').value) return notify('Şifreler eşleşmiyor.');
  const button = $('resetBtn');
  button.disabled = true;
  try {
    const result = await api('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token: $('resetToken').value, password }) });
    history.replaceState({}, '', './');
    showAuth('login');
    notify(result.message);
  } catch (error) { notify(error.message); }
  finally { button.disabled = false; }
}

async function login() {
  const button = $('loginBtn');
  button.disabled = true;
  try {
    const result = await api('/auth/login', { method: 'POST', body: JSON.stringify({ email: $('loginEmail').value.trim(), password: $('loginPassword').value }) });
    if (result.verificationRequired) showEmailVerification(result, 'login');
    else await startSession(result.user);
  } catch (error) { notify(error.message); }
  finally { button.disabled = false; }
}

async function verifyEmail() {
  if (!pendingChallenge) return notify('Doğrulama isteği bulunamadı. Baştan giriş yap.');
  const button = $('verifyEmailBtn');
  button.disabled = true;
  $('emailVerifyNotice').textContent = '';
  try {
    const result = await api('/auth/verify-email', { method: 'POST', body: JSON.stringify({ challengeId: pendingChallenge.id, code: $('emailVerifyCode').value.trim() }) });
    pendingChallenge = null;
    await startSession(result.user);
  } catch (error) { $('emailVerifyNotice').textContent = error.message; }
  finally { button.disabled = false; }
}

async function resendEmailVerification() {
  if (!pendingChallenge) return notify('Doğrulama isteği bulunamadı. Baştan giriş yap.');
  const button = $('resendVerificationBtn');
  button.disabled = true;
  try {
    const result = await api('/auth/resend-verification', { method: 'POST', body: JSON.stringify({ challengeId: pendingChallenge.id }) });
    pendingChallenge = { id: result.challengeId, email: result.email };
    $('emailVerifyCode').value = '';
    $('emailVerifyNotice').textContent = 'Yeni doğrulama kodu gönderildi.';
  } catch (error) { $('emailVerifyNotice').textContent = error.message; }
  finally { button.disabled = false; }
}

async function logout() {
  try { await api('/auth/logout', { method: 'POST' }); }
  catch { /* Session cookie may already be expired. */ }
  state.user = null;
  state.words = {};
  state.learned.clear();
  state.statuses.clear();
  state.page = 'dashboard';
  storageRemove(screenStorageKey);
  history.replaceState(history.state, '', location.pathname);
  showAuth('login');
}

async function addWord() {
  const button = $('addWord');
  button.disabled = true;
  try {
    const result = await api('/words', { method: 'POST', body: JSON.stringify({
      level: state.currentLevel,
      word: $('newEnglish').value.trim(),
      translation: $('newTurkish').value.trim(),
      definition: $('newDefinition').value.trim(),
      example: $('newExample').value.trim(),
      synonyms: $('newSynonyms').value.trim()
    }) });
    state.words[state.currentLevel].push(result.word);
    state.index = state.words[state.currentLevel].length - 1;
    state.revealed = false;
    state.page = 'studyView';
    saveScreen();
    for (const id of ['newEnglish', 'newTurkish', 'newDefinition', 'newExample', 'newSynonyms']) $(id).value = '';
    renderDashboard();
    $('studyView').classList.remove('hidden');
    $('dashboard').classList.add('hidden');
    notify('Kelime veritabanına eklendi.');
  } catch (error) { notify(error.message); }
  finally { button.disabled = false; }
}

function wireEvents() {
  $('loginTab').onclick = () => switchAuth('login');
  $('registerTab').onclick = () => switchAuth('register');
  $('goRegister').onclick = event => { event.preventDefault(); switchAuth('register'); };
  $('loginBtn').onclick = login;
  $('registerBtn').onclick = register;
  $('verifyEmailBtn').onclick = verifyEmail;
  $('resendVerificationBtn').onclick = resendEmailVerification;
  $('emailVerifyBack').onclick = () => { pendingChallenge = null; showAuth(verificationReturnMode); };
  $('emailVerifyCode').oninput = event => { event.target.value = event.target.value.replace(/\D/g, '').slice(0, 6); };
  $('forgotLink').onclick = event => { event.preventDefault(); showForgot(); };
  $('backFromForgot').onclick = () => { history.replaceState({}, '', './'); showAuth('login'); };
  $('sendResetBtn').onclick = sendResetLink;
  $('forgotRegisterBtn').onclick = () => {
    $('regEmail').value = $('forgotEmail').value.trim();
    showAuth('register');
  };
  $('resetBtn').onclick = resetPassword;
  $('closeLegal').onclick = () => $('legalDialog').close();
  $('legalPrivacyTab').onclick = () => showLegal('privacy');
  $('legalTermsTab').onclick = () => showLegal('terms');
  document.querySelectorAll('[data-legal]').forEach(link => link.onclick = event => {
    event.preventDefault();
    showLegal(link.dataset.legal);
  });
  $('logoutBtn').onclick = logout;
  $('learnedTop').onclick = () => showPage('learnedView');
  $('startPractice').onclick = () => showPage('studyView');
  $('openStudy').onclick = () => showPage('studyView');
  $('backDashboard').onclick = () => showPage('dashboard');
  $('learnedBack').onclick = () => showPage('dashboard');
  $('studyToLearned').onclick = () => showPage('learnedView');
  $('learnedPractice').onclick = () => showPage('studyView');
  document.querySelectorAll('[data-progress-status]').forEach(button => {
    button.onclick = () => saveProgress(button.dataset.progressStatus);
  });
  $('nextWord').onclick = () => {
    if (state.index < wordsFor(state.currentLevel).length - 1) { state.index++; state.revealed = false; saveScreen(); renderStudy(); }
    else {
      const nextLevel = levels.indexOf(state.currentLevel) + 1;
      if (nextLevel < levels.length && nextLevel <= maxUnlockedIndex()) {
        state.currentLevel = levels[nextLevel]; state.index = 0; state.revealed = false; saveScreen(); renderStudy();
      } else {
        state.index = 0; state.revealed = false; saveScreen(); renderStudy(); notify('Bu seviyedeki kelimeleri gözden geçir veya yeni kelime ekle.');
      }
    }
  };
  $('prevWord').onclick = () => { if (state.index > 0) { state.index--; state.revealed = false; saveScreen(); renderStudy(); } };
  $('studySound').onclick = event => { event.stopPropagation(); const word = wordsFor(state.currentLevel)[state.index]; if (word) speakEnglish(word.word); };
  $('addWord').onclick = addWord;
  document.querySelectorAll('[data-password]').forEach(button => button.onclick = () => {
    const input = $(button.dataset.password);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.textContent = show ? 'Gizle' : 'Göster';
    button.setAttribute('aria-label', show ? 'Şifreyi gizle' : 'Şifreyi göster');
  });
  $('themeBtn').onclick = () => {
    const dark = document.documentElement.dataset.theme !== 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    storageSet('kelimerotasi_theme', dark ? 'dark' : 'light');
    $('themeBtn').textContent = dark ? '☀' : '☾';
  };
}

async function boot() {
  wireEvents();
  $('appLoading').classList.remove('hidden');
  if (storageGet('kelimerotasi_theme') === 'dark') {
    document.documentElement.dataset.theme = 'dark';
    $('themeBtn').textContent = '☀';
  }
  try { await populateCountryCodes(); }
  catch (error) { notify(error.message); }
  const resetToken = new URLSearchParams(location.search).get('resetToken');
  if (resetToken) { showForgot(resetToken); return; }
  try {
    const result = await api('/auth/me');
    await startSession(result.user);
  } catch { showAuth('login'); }
}

boot();
