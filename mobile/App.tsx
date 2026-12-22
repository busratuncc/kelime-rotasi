import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import { useAudioPlayer } from 'expo-audio';
import * as Linking from 'expo-linking';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

type Level = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
type Page = 'auth' | 'verify' | 'home' | 'study' | 'learned' | 'forgot' | 'privacy' | 'terms';
type User = { id: number; name: string; email: string; phone: string; startLevel: Level };
type Word = { id: number; level: Level; word: string; translation: string; definition: string; example: string; synonyms: string[] };
type ProgressStatus = 'review' | 'learned' | 'memorized';
type Country = [string, string, string];

const levels: Level[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const levelNames = ['Başlangıç', 'Temel', 'Orta altı', 'Orta üstü', 'İleri', 'Yetkin'];
const progressStatusOptions: Array<[ProgressStatus, string]> = [['review', 'Tekrar et'], ['learned', 'Öğrendim'], ['memorized', 'Ezberledim']];
const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:3000').replace(/\/$/, '');
const colors = { bg: '#101913', card: '#19271f', line: '#2d3c32', text: '#f1f7f2', muted: '#a5b2a8', green: '#82d9a8', deep: '#214b37', lime: '#c8f16c', red: '#ff9a8d' };
const privacyText = `GİZLİLİK VE AYDINLATMA METNİ\n\nTaslak — uygulamayı yayıma almadan önce köşeli parantezli alanları doldurun.\n\nVeri sorumlusu: [Ad soyad veya kurum unvanı]\nİletişim: [iletişim e-postası]\n\nHesap oluştururken ad, e-posta, telefon numarası ve şifre alınır. Şifrenin kendisi değil, bcrypt ile oluşturulmuş özeti saklanır. Seviye seçimin, öğrendiğin kelimeler ve eklediğin özel kelimeler hesabını ve ilerlemeni sunmak için işlenir. Oturum için güvenli, HttpOnly çerez (webde) ve cihazın güvenli deposu (mobilde) kullanılır. E-posta doğrulaması açıldığında tek kullanımlık doğrulama kodları kısa süreli saklanır ve kullanıldığında silinir.\n\nBilgiler kayıt ve kullanım ekranlarından doğrudan alınır. Amaçlar üyelik ve öğrenme hizmetini sunmak, ilerlemeyi saklamak ve hesap güvenliğini sağlamaktır. Uygulamayı işleten veri sorumlusu, her amaç için geçerli hukuki sebebi ve saklama sürelerini son yayımdan önce netleştirmelidir.\n\nVeriler PostgreSQL veritabanında tutulur. Uygulama bir sunucuda barındırılırsa sunucu/veritabanı sağlayıcısı; parola sıfırlama e-postası etkinleştirilirse SMTP sağlayıcısı verileri işleyebilir. Sağlayıcı adları, konumları ve yurt dışı aktarım durumu işletmeci tarafından eklenmelidir.\n\nKVKK’nın 11. maddesindeki hakların için yukarıdaki iletişim adresinden veri sorumlusuna başvurabilirsin. Veri sorumlusu kimliği, iletişim kanalı ve gerçek sağlayıcı bilgileri eklenmeden bu metin nihai değildir.`;
const termsText = `KULLANIM KOŞULLARI\n\n1. Hizmet\nKelime Rotası, A1–C2 düzeylerinde İngilizce kelime öğrenme, örnekleri inceleme, telaffuz dinleme ve kişisel ilerlemeyi kaydetme amacıyla sunulur.\n\n2. Hesap ve güvenlik\nKayıt sırasında doğru bilgileri ver ve şifreni koru. Hesabındaki işlemlerden sen sorumlusun.\n\n3. Kullanıcı kelimeleri\nEklediğin kelime, açıklama, örnek ve eş anlamlılar hesabında saklanır. Yalnızca kullanmaya hakkın olan içerikleri ekle; hukuka aykırı veya başkalarının haklarını ihlal eden içerik ekleme.\n\n4. Kabul edilebilir kullanım\nUygulamayı bozmak, güvenlik önlemlerini aşmak veya başkalarının hesaplarına erişmek için kullanamazsın.\n\n5. İçerik ve erişilebilirlik\nKelime açıklamaları eğitim amacı taşır ve her bağlamdaki tüm anlamları kapsamayabilir. Hizmet bakım sırasında geçici olarak kullanılamayabilir.\n\n6. Hesap kapatma ve iletişim\nHesabını kapatma veya verilerinin silinmesi için veri sorumlusu iletişim adresine başvurabilirsin: [iletişim e-postası].`;

async function request<T>(path: string, options: { method?: string; body?: unknown; nativeAuth?: boolean } = {}): Promise<T> {
  const token = await SecureStore.getItemAsync('kelime-rotasi-token');
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Native-App': 'kelime-rotasi' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_URL}/api${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Sunucu hatası (${response.status}).`);
  return payload as T;
}

export default function App() {
  const [page, setPage] = useState<Page>('auth');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [dark, setDark] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [countryCode, setCountryCode] = useState('+90');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [startLevel, setStartLevel] = useState<Level>('A1');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [countries, setCountries] = useState<Country[]>([['🇹🇷', 'Türkiye', '+90'], ['🇺🇸', 'ABD', '+1'], ['🇬🇧', 'Birleşik Krallık', '+44']]);
  const [countryPicker, setCountryPicker] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');
  const [words, setWords] = useState<Record<Level, Word[]>>({ A1: [], A2: [], B1: [], B2: [], C1: [], C2: [] });
  const [statuses, setStatuses] = useState<Record<number, ProgressStatus>>({});
  const pronunciationPlayer = useAudioPlayer(null);
  const [currentLevel, setCurrentLevel] = useState<Level>('A1');
  const [wordIndex, setWordIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customEnglish, setCustomEnglish] = useState('');
  const [customTurkish, setCustomTurkish] = useState('');
  const [customDefinition, setCustomDefinition] = useState('');
  const [customExample, setCustomExample] = useState('');
  const [customSynonyms, setCustomSynonyms] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [showRegisterRedirect, setShowRegisterRedirect] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetAgain, setResetAgain] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [verificationEmail, setVerificationEmail] = useState('');

  const palette = dark ? colors : { ...colors, bg: '#f4f7f2', card: '#ffffff', line: '#e0e8e0', text: '#19251f', muted: '#68756c', green: '#176b4b', deep: '#dff2e6' };
  const currentWords = words[currentLevel] || [];
  const currentWord = currentWords[wordIndex];
  const learned = useMemo(() => new Set(Object.entries(statuses).filter(([, status]) => status === 'learned' || status === 'memorized').map(([id]) => Number(id))), [statuses]);
  const learnedAtLevel = currentWords.filter(word => learned.has(word.id)).length;
  const filteredCountries = useMemo(() => countries.filter(([, label, code]) => `${label} ${code}`.toLocaleLowerCase().includes(countrySearch.toLocaleLowerCase())), [countries, countrySearch]);

  useEffect(() => {
    fetch(`${API_URL}/countries.json`).then(response => response.ok ? response.json() : []).then(data => { if (Array.isArray(data) && data.length) setCountries(data); }).catch(() => {});
    const handleUrl = (url: string | null) => {
      if (!url) return;
      const parsed = Linking.parse(url);
      const incoming = parsed.queryParams?.token;
      if (typeof incoming === 'string' && incoming) { setResetToken(incoming); setPage('forgot'); setMessage(''); }
    };
    Linking.getInitialURL().then(handleUrl).catch(() => {});
    const subscription = Linking.addEventListener('url', event => handleUrl(event.url));
    (async () => {
      const savedToken = await SecureStore.getItemAsync('kelime-rotasi-token');
      if (!savedToken) return;
      try {
        const me = await request<{ user: User }>('/auth/me');
        setToken(savedToken);
        await enterApp(me.user, savedToken);
      } catch { await SecureStore.deleteItemAsync('kelime-rotasi-token'); }
    })();
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!user) return;
    const screen = { userId: String(user.id), page: page === 'study' || page === 'learned' ? page : 'home', level: currentLevel, index: wordIndex, revealed };
    SecureStore.setItemAsync('kelime-rotasi-screen', JSON.stringify(screen)).catch(() => {});
  }, [user, page, currentLevel, wordIndex, revealed]);

  async function loadData(authToken: string) {
    const [wordSets, progress] = await Promise.all([
      Promise.all(levels.map(async level => {
        const result = await request<{ words: Word[] }>(`/words/${level}`);
        return [level, result.words] as const;
      })),
      request<{ learned: Array<{ id: number; status?: ProgressStatus }> }>('/progress'),
    ]);
    const nextWords = Object.fromEntries(wordSets) as Record<Level, Word[]>;
    setWords(nextWords);
    setStatuses(Object.fromEntries(progress.learned.map(item => [Number(item.id), item.status || 'learned'])) as Record<number, ProgressStatus>);
  }

  async function enterApp(nextUser: User, nextToken: string) {
    let saved: { userId?: string; page?: Page; level?: Level; index?: number; revealed?: boolean } | null = null;
    try { saved = JSON.parse((await SecureStore.getItemAsync('kelime-rotasi-screen')) || 'null'); } catch { saved = null; }
    setUser(nextUser);
    setToken(nextToken);
    const restore = saved?.userId === String(nextUser.id);
    const restoredLevel = restore && saved?.level && levels.includes(saved.level) ? saved.level : nextUser.startLevel || 'A1';
    setCurrentLevel(restoredLevel);
    setWordIndex(restore && Number.isFinite(saved?.index) ? Math.max(0, Number(saved?.index)) : 0);
    setRevealed(restore && saved?.revealed === true);
    setPage(restore && (saved?.page === 'study' || saved?.page === 'learned') ? saved.page : 'home');
    await loadData(nextToken);
  }

  async function submitAuth() {
    if (authMode === 'register' && !termsAccepted) { setMessage('Kullanım Koşullarını kabul etmelisin.'); return; }
    setBusy(true); setMessage('');
    try {
      const result = authMode === 'login'
        ? await request<{ verificationRequired?: boolean; challengeId?: string; email?: string; user?: User; token?: string }>('/auth/login', { method: 'POST', nativeAuth: true, body: { email: email.trim(), password } })
        : await request<{ verificationRequired?: boolean; challengeId?: string; email?: string; user?: User; token?: string }>('/auth/register', { method: 'POST', nativeAuth: true, body: { name: name.trim(), email: email.trim(), phone: `${countryCode} ${phone.trim()}`, password, level: startLevel, termsAccepted } });
      if (result.verificationRequired && result.challengeId && result.email) {
        setChallengeId(result.challengeId); setVerificationEmail(result.email); setVerificationCode(''); setPage('verify');
        setMessage('');
        return;
      }
      if (!result.user || !result.token) throw new Error('Mobil oturum anahtarı alınamadı. Sunucu güncellemesi gerekiyor.');
      await SecureStore.setItemAsync('kelime-rotasi-token', result.token);
      await enterApp(result.user, result.token);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Giriş yapılamadı.'); }
    finally { setBusy(false); }
  }

  async function verifyEmail() {
    if (!challengeId) { setPage('auth'); setMessage('Doğrulama isteği bulunamadı. Baştan giriş yap.'); return; }
    setBusy(true); setMessage('');
    try {
      const result = await request<{ user: User; token?: string }>('/auth/verify-email', { method: 'POST', nativeAuth: true, body: { challengeId, code: verificationCode.trim() } });
      if (!result.token) throw new Error('Mobil oturum anahtarı alınamadı.');
      await SecureStore.setItemAsync('kelime-rotasi-token', result.token);
      setChallengeId(''); setVerificationCode('');
      await enterApp(result.user, result.token);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Kod doğrulanamadı.'); }
    finally { setBusy(false); }
  }

  async function resendEmailVerification() {
    if (!challengeId) { setPage('auth'); return; }
    setBusy(true); setMessage('');
    try {
      const result = await request<{ challengeId: string; email: string }>('/auth/resend-verification', { method: 'POST', nativeAuth: true, body: { challengeId } });
      setChallengeId(result.challengeId); setVerificationEmail(result.email); setVerificationCode('');
      setMessage('Yeni doğrulama kodu gönderildi.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Yeni kod gönderilemedi.'); }
    finally { setBusy(false); }
  }

  async function logout() {
    try { await request('/auth/logout', { method: 'POST' }); } catch { /* Local token is still removed. */ }
    await SecureStore.deleteItemAsync('kelime-rotasi-token');
    await SecureStore.deleteItemAsync('kelime-rotasi-screen');
    setToken(null); setUser(null); setWords({ A1: [], A2: [], B1: [], B2: [], C1: [], C2: [] }); setStatuses({}); setPage('auth');
  }

  async function refreshWords(level = currentLevel) {
    const result = await request<{ words: Word[] }>(`/words/${level}`);
    setWords(previous => ({ ...previous, [level]: result.words }));
    return result.words;
  }

  function speakEnglish(text: string) {
    try {
      pronunciationPlayer.replace({ uri: `${API_URL}/api/pronunciation?word=${encodeURIComponent(text)}` });
      pronunciationPlayer.play();
    } catch { /* Pronunciation failures stay quiet. */ }
  }

  async function saveProgress(status: ProgressStatus) {
    if (!currentWord) return;
    try {
      await request(`/progress/${currentWord.id}`, { method: 'PUT', body: { status } });
      setStatuses(previous => ({ ...previous, [currentWord.id]: status }));
      setRevealed(false);
      setWordIndex(index => Math.min(index + 1, currentWords.length - 1));
    } catch (error) { setMessage(error instanceof Error ? error.message : 'İlerleme kaydedilemedi.'); }
  }

  async function addWord() {
    if (!customEnglish.trim() || !customTurkish.trim()) { setMessage('İngilizce kelime ve Türkçe anlam gerekli.'); return; }
    setBusy(true); setMessage('');
    try {
      const result = await request<{ word: Word }>('/words', { method: 'POST', body: {
        level: currentLevel, word: customEnglish.trim(), translation: customTurkish.trim(),
        definition: customDefinition.trim(), example: customExample.trim(), synonyms: customSynonyms.trim(),
      } });
      const updated = await refreshWords(currentLevel);
      setWordIndex(updated.findIndex(word => word.id === result.word.id));
      setRevealed(false); setCustomOpen(false);
      setCustomEnglish(''); setCustomTurkish(''); setCustomDefinition(''); setCustomExample(''); setCustomSynonyms('');
      setPage('study');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Kelime eklenemedi.'); }
    finally { setBusy(false); }
  }

  async function sendReset() {
    setBusy(true); setMessage(''); setShowRegisterRedirect(false);
    try {
      const result = await request<{ accountExists: boolean; message: string }>('/auth/forgot-password', { method: 'POST', nativeAuth: true, body: { email: forgotEmail.trim() } });
      setMessage(result.message);
      setShowRegisterRedirect(!result.accountExists);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Sıfırlama e-postası gönderilemedi.'); }
    finally { setBusy(false); }
  }

  async function updatePassword() {
    if (resetPassword.length < 8) { setMessage('Şifre en az 8 karakter olmalı.'); return; }
    if (resetPassword !== resetAgain) { setMessage('Şifreler eşleşmiyor.'); return; }
    setBusy(true); setMessage('');
    try {
      await request('/auth/reset-password', { method: 'POST', body: { token: resetToken, password: resetPassword } });
      setResetToken(''); setResetPassword(''); setResetAgain(''); setPage('auth'); setAuthMode('login'); setMessage('Parolan güncellendi. Yeni parolanla giriş yapabilirsin.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Parola güncellenemedi.'); }
    finally { setBusy(false); }
  }

  const unlockedIndex = useMemo(() => {
    if (!user) return 0;
    let index = levels.indexOf(user.startLevel);
    for (let i = index; i < levels.length - 1; i++) {
      const levelWords = words[levels[i]] || [];
      const learnedCount = levelWords.filter(word => learned.has(word.id)).length;
      if (levelWords.length && learnedCount / levelWords.length >= 0.8) index = i + 1;
      else break;
    }
    return index;
  }, [user, words, learned]);

  function goToStudy(level = currentLevel) {
    setCurrentLevel(level); setWordIndex(0); setRevealed(false); setPage('study'); setMessage('');
  }

  const actionButton = (label: string, onPress: () => void, secondary = false, disabled = false) => (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.button, secondary && { backgroundColor: palette.card, borderColor: palette.line, borderWidth: 1 }, disabled && { opacity: 0.5 }]}>
      {disabled ? <ActivityIndicator color={palette.text} /> : <Text style={[styles.buttonText, secondary && { color: palette.text }]}>{label}</Text>}
    </Pressable>
  );

  const input = (label: string, value: string, onChangeText: (value: string) => void, options: { secure?: boolean; keyboard?: 'default' | 'email-address' | 'phone-pad' | 'number-pad'; placeholder?: string } = {}) => (
    <View style={styles.field}>
      <Text style={[styles.label, { color: palette.text }]}>{label}</Text>
      <View style={[styles.inputWrap, { backgroundColor: palette.card, borderColor: palette.line }]}>
        <TextInput value={value} onChangeText={onChangeText} placeholder={options.placeholder || label} placeholderTextColor={palette.muted} autoCapitalize={options.keyboard === 'email-address' ? 'none' : 'sentences'} keyboardType={options.keyboard || 'default'} secureTextEntry={options.secure && !showPassword} style={[styles.input, { color: palette.text }]} />
        {options.secure ? <Pressable onPress={() => setShowPassword(value => !value)}><Text style={[styles.inlineAction, { color: palette.green }]}>{showPassword ? 'Gizle' : 'Göster'}</Text></Pressable> : null}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {page === 'auth' && <ScrollView contentContainerStyle={styles.authContainer} keyboardShouldPersistTaps="handled">
          <View style={[styles.authPanel, { backgroundColor: palette.card, borderColor: palette.line }]}>
            <View style={styles.brandRow}><View style={[styles.brandMark, { backgroundColor: palette.green }]}><Text style={styles.brandArrow}>↗</Text></View><Text style={[styles.brand, { color: palette.text }]}>kelime rotası</Text><Pressable onPress={() => setDark(value => !value)} style={styles.themeButton}><Text>{dark ? '☀' : '☾'}</Text></Pressable></View>
            <Text style={[styles.authTitle, { color: palette.text }]}>{authMode === 'login' ? 'Tekrar hoş geldin' : 'Hesabını oluştur'}</Text>
            <Text style={[styles.subtitle, { color: palette.muted }]}>{authMode === 'login' ? 'Kelime pratiğine kaldığın yerden devam et.' : 'Başlangıç seviyeni seç ve hemen öğrenmeye başla.'}</Text>
            <View style={styles.authTabs}>{(['login', 'register'] as const).map(mode => <Pressable key={mode} onPress={() => { setAuthMode(mode); setMessage(''); }} style={[styles.authTab, authMode === mode && { backgroundColor: palette.bg }]}><Text style={{ color: authMode === mode ? palette.text : palette.muted, fontWeight: '700' }}>{mode === 'login' ? 'Giriş yap' : 'Kayıt ol'}</Text></Pressable>)}</View>
            {authMode === 'register' ? input('Adın', name, setName, { placeholder: 'Ad soyad' }) : null}
            {input('E-posta', email, setEmail, { keyboard: 'email-address', placeholder: 'ornek@email.com' })}
            {authMode === 'register' ? <View style={styles.field}><Text style={[styles.label, { color: palette.text }]}>Telefon numarası</Text><View style={styles.phoneLine}><Pressable onPress={() => setCountryPicker(true)} style={[styles.countryButton, { backgroundColor: palette.card, borderColor: palette.line }]}><Text numberOfLines={1} style={{ color: palette.text }}>{countryCode}⌄</Text></Pressable><View style={[styles.inputWrap, styles.phoneInput, { backgroundColor: palette.card, borderColor: palette.line }]}><TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="5xx xxx xx xx" placeholderTextColor={palette.muted} style={[styles.input, { color: palette.text }]} /></View></View></View> : null}
            {input('Şifre', password, setPassword, { secure: true, placeholder: 'En az 8 karakter' })}
            {authMode === 'register' ? <View style={styles.field}><Text style={[styles.label, { color: palette.text }]}>İngilizce seviyen</Text><View style={styles.levelPickers}>{levels.map((level, index) => <Pressable key={level} onPress={() => setStartLevel(level)} style={[styles.levelPill, { backgroundColor: startLevel === level ? palette.green : palette.bg }]}><Text style={{ color: startLevel === level ? '#122017' : palette.text, fontWeight: '700' }}>{level}</Text><Text style={{ color: startLevel === level ? '#233a2b' : palette.muted, fontSize: 9 }}>{levelNames[index]}</Text></Pressable>)}</View></View> : <Pressable onPress={() => { setPage('forgot'); setResetToken(''); setMessage(''); }} style={styles.forgotLink}><Text style={{ color: palette.green, fontWeight: '700' }}>Şifremi unuttum</Text></Pressable>}
            {authMode === 'register' ? <Pressable onPress={() => setTermsAccepted(value => !value)} style={styles.termsRow}><View style={[styles.checkbox, { borderColor: termsAccepted ? palette.green : palette.line, backgroundColor: termsAccepted ? palette.green : 'transparent' }]}><Text style={{ color: '#15251a', fontWeight: '900' }}>{termsAccepted ? '✓' : ''}</Text></View><Text style={[styles.smallText, { color: palette.muted }]}>Kullanım Koşullarını kabul ediyorum. <Text onPress={() => setPage('terms')} style={{ color: palette.green, fontWeight: '700' }}>Koşulları oku</Text> · <Text onPress={() => setPage('privacy')} style={{ color: palette.green, fontWeight: '700' }}>Gizlilik</Text></Text></Pressable> : <View style={styles.legalInline}><Text onPress={() => setPage('privacy')} style={{ color: palette.green }}>Gizlilik ve Aydınlatma</Text><Text style={{ color: palette.muted }}> · </Text><Text onPress={() => setPage('terms')} style={{ color: palette.green }}>Kullanım Koşulları</Text></View>}
            {message ? <Text style={[styles.message, { color: palette.red }]}>{message}</Text> : null}
            {actionButton(authMode === 'login' ? 'Giriş yap' : 'Ücretsiz hesap oluştur', submitAuth, false, busy)}
          </View>
        </ScrollView>}

        {page === 'verify' && <ScrollView contentContainerStyle={styles.authContainer} keyboardShouldPersistTaps="handled"><View style={[styles.authPanel, { backgroundColor: palette.card, borderColor: palette.line }]}><Pressable onPress={() => { setChallengeId(''); setPage('auth'); setMessage(''); }}><Text style={{ color: palette.green, fontWeight: '700' }}>← Geri dön</Text></Pressable><Text style={[styles.authTitle, { color: palette.text, marginTop: 24 }]}>E-postanı doğrula</Text><Text style={[styles.subtitle, { color: palette.muted }]}>{verificationEmail} adresine gönderilen 6 haneli kodu yaz.</Text>{input('Doğrulama kodu', verificationCode, value => setVerificationCode(value.replace(/\D/g, '').slice(0, 6)), { keyboard: 'number-pad', placeholder: '000000' })}{message ? <Text style={[styles.message, { color: palette.red }]}>{message}</Text> : null}{actionButton('E-postayı doğrula', verifyEmail, false, busy)}<View style={{ height: 12 }} />{actionButton('Yeni kod gönder', resendEmailVerification, true, busy)}</View></ScrollView>}

        {page === 'home' && <ScrollView contentContainerStyle={styles.pageContent}>
          <View style={styles.topRow}><View><Text style={[styles.eyebrow, { color: palette.green }]}>İNGİLİZCE KELİME PRATİĞİ</Text><Text style={[styles.heading, { color: palette.text }]}>Merhaba, {user?.name.split(' ')[0]} 👋</Text></View><View style={styles.topActions}><Pressable onPress={() => setDark(value => !value)} style={[styles.smallIcon, { borderColor: palette.line }]}><Text>{dark ? '☀' : '☾'}</Text></Pressable><Pressable onPress={logout} style={[styles.smallAction, { borderColor: palette.line }]}><Text style={{ color: palette.text }}>Çıkış</Text></Pressable></View></View>
          <Pressable onPress={() => setPage('learned')} style={[styles.learnedTop, { backgroundColor: palette.card, borderColor: palette.line }]}><Text style={{ color: palette.text }}>Öğrendiklerim <Text style={{ color: palette.green, fontWeight: '800' }}>{learned.size}</Text></Text><Text style={{ color: palette.green }}>→</Text></Pressable>
          <Text style={[styles.subtitle, { color: palette.muted }]}>Bugün birkaç kelime öğrenmeye ne dersin?</Text>
          <View style={styles.levelsRow}>{levels.map((level, index) => <Pressable key={level} onPress={() => { if (index <= unlockedIndex) { setCurrentLevel(level); setWordIndex(0); } }} disabled={index > unlockedIndex} style={[styles.levelCard, { backgroundColor: palette.card, borderColor: currentLevel === level ? palette.green : palette.line, opacity: index > unlockedIndex ? 0.45 : 1 }]}><Text style={{ color: palette.text, fontWeight: '800', fontSize: 16 }}>{level}</Text><Text style={{ color: palette.muted, fontSize: 10 }}>{index > unlockedIndex ? '🔒 Kilitli' : levelNames[index]}</Text></Pressable>)}</View>
          <View style={[styles.hero, { backgroundColor: dark ? palette.deep : '#1b704f' }]}><Text style={[styles.heroTag, { color: dark ? palette.green : '#dcf5e5' }]}>{currentLevel} · {levelNames[levels.indexOf(currentLevel)].toUpperCase()}</Text><Text style={styles.heroTitle}>Bir kelimeyle devam et.</Text><Text style={styles.heroCopy}>Anlamı, açıklaması, örnek cümlesi ve eş anlamlıları tek kartta.</Text>{actionButton('Kelime öğrenmeye başla  →', () => goToStudy(currentLevel))}</View>
          <View style={[styles.progressCard, { backgroundColor: palette.card, borderColor: palette.line }]}><View style={styles.rowBetween}><Text style={[styles.cardTitle, { color: palette.text }]}>Seviye ilerlemesi</Text><Text style={{ color: palette.green, fontWeight: '800' }}>{words[currentLevel]?.length ? Math.round(learnedAtLevel / words[currentLevel].length * 100) : 0}%</Text></View><View style={[styles.progressTrack, { backgroundColor: palette.bg }]}><View style={[styles.progressFill, { width: `${words[currentLevel]?.length ? Math.round(learnedAtLevel / words[currentLevel].length * 100) : 0}%` }]} /></View><Text style={[styles.smallText, { color: palette.muted }]}>{learnedAtLevel} / {words[currentLevel]?.length || 0} kelime öğrenildi</Text></View>
          {actionButton('Öğrendiklerim listesi', () => setPage('learned'), true)}
        </ScrollView>}

        {page === 'study' && <ScrollView contentContainerStyle={styles.pageContent}>
          <View style={styles.rowBetween}><Pressable onPress={() => setPage('home')}><Text style={{ color: palette.green, fontWeight: '700' }}>← Ana sayfa</Text></Pressable><Pressable onPress={() => setPage('learned')}><Text style={{ color: palette.green, fontWeight: '700' }}>Öğrendiklerim</Text></Pressable></View>
          <Text style={[styles.eyebrow, { color: palette.green, marginTop: 26 }]}>KELİME ÇALIŞMA SAYFASI</Text><Text style={[styles.heading, { color: palette.text }]}>{currentLevel} kelimeleri</Text><Text style={[styles.subtitle, { color: palette.muted }]}>{currentWord ? `${learned.size} kelime öğrenildi` : 'Bu seviyede kelime bulunamadı. Yeni kelime ekleyebilirsin.'}</Text>
          {currentWord ? <View style={[styles.wordCard, { backgroundColor: palette.card, borderColor: palette.green }]}>
            <View style={styles.rowBetween}><Text style={{ color: palette.muted }}>{currentLevel} · {String(wordIndex + 1).padStart(2, '0')}</Text><Pressable onPress={() => { void speakEnglish(currentWord.word); }} style={[styles.soundButton, { backgroundColor: palette.bg }]}><Text style={{ color: palette.text, fontSize: 17 }}>🔊</Text></Pressable></View>
            <View style={styles.wordReveal}><Text style={[styles.wordText, { color: palette.text }]}>{currentWord.word}</Text><Text style={[styles.translation, { color: palette.green }]}>{currentWord.translation}</Text>
              <View style={[styles.detailsBox, { borderTopColor: palette.line }]}><Text style={[styles.detailLabel, { color: palette.green }]}>AÇIKLAMA</Text><Text style={[styles.definition, { color: palette.text }]}>{currentWord.definition}</Text><Text style={[styles.detailLabel, { color: palette.green }]}>GERÇEK KULLANIM ÖRNEĞİ</Text><Text style={[styles.detailText, { color: palette.muted }]}>{currentWord.example}</Text><Text style={[styles.detailLabel, { color: palette.green }]}>EŞ ANLAMLILAR</Text><Text style={[styles.detailText, { color: palette.muted }]}>{currentWord.synonyms?.length ? currentWord.synonyms.join(', ') : 'Bu kelime için yakın eş anlamlı eklenmemiş.'}</Text></View>
            </View>
            <View style={styles.progressChoices}>{progressStatusOptions.map(([status, label]) => {
              const selected = (statuses[currentWord.id] || 'review') === status;
              return <Pressable key={status} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => saveProgress(status)} style={[styles.progressChoice, { borderColor: selected ? palette.green : palette.line, backgroundColor: selected ? palette.deep : palette.bg }]}><Text style={{ color: selected ? palette.green : palette.text, fontWeight: '800', fontSize: 12 }}>{label}</Text></Pressable>;
            })}</View>
          </View> : null}
          <View style={styles.studyControls}><Pressable disabled={wordIndex === 0} onPress={() => { setWordIndex(index => Math.max(0, index - 1)); setRevealed(false); }} style={[styles.controlButton, { borderColor: palette.line, opacity: wordIndex === 0 ? 0.45 : 1 }]}><Text style={{ color: palette.text }}>← Önceki</Text></Pressable><Pressable onPress={() => { if (wordIndex < currentWords.length - 1) { setWordIndex(index => index + 1); setRevealed(false); } else setMessage('Bu seviyenin son kelimesi.'); }} style={[styles.controlButton, { backgroundColor: palette.green, borderColor: palette.green }]}><Text style={{ color: '#122017', fontWeight: '800' }}>Sonraki →</Text></Pressable></View>
          {message ? <Text style={[styles.message, { color: palette.red }]}>{message}</Text> : null}
          {actionButton('＋ Kendi kelimeni ekle', () => { setMessage(''); setCustomOpen(true); }, true)}
        </ScrollView>}

        {page === 'learned' && <ScrollView contentContainerStyle={styles.pageContent}><View style={styles.rowBetween}><Pressable onPress={() => setPage('home')}><Text style={{ color: palette.green, fontWeight: '700' }}>← Ana sayfa</Text></Pressable>{actionButton('Kelime çalış', () => goToStudy(currentLevel))}</View><Text style={[styles.eyebrow, { color: palette.green, marginTop: 28 }]}>KİŞİSEL KELİME DEFTERİN</Text><Text style={[styles.heading, { color: palette.text }]}>Kelime durumlarım</Text><Text style={[styles.subtitle, { color: palette.muted }]}>{learned.size} kelime öğrendim veya ezberledim</Text>{progressStatusOptions.map(([status, label]) => {
          const items = levels.flatMap(level => words[level].filter(word => statuses[word.id] === status).map(word => ({ word, level })));
          return <View key={status} style={[styles.statusGroup, { backgroundColor: palette.card, borderColor: palette.line }]}><View style={styles.rowBetween}><Text style={[styles.cardTitle, { color: palette.text }]}>{label}</Text><Text style={{ color: palette.green, fontWeight: '800' }}>{items.length}</Text></View>{items.length ? items.map(({ word, level }) => <View key={word.id} style={[styles.learnedItem, { backgroundColor: palette.bg, borderColor: palette.line }]}><View><Text style={[styles.learnedWord, { color: palette.text }]}>{word.word}</Text><Text style={{ color: palette.muted }}>{level} · {word.translation}</Text></View></View>) : <Text style={[styles.emptyState, { color: palette.muted, padding: 12 }]}>Bu listede henüz kelime yok.</Text>}</View>;
        })}</ScrollView>}

        {page === 'forgot' && <ScrollView contentContainerStyle={styles.authContainer} keyboardShouldPersistTaps="handled"><View style={[styles.authPanel, { backgroundColor: palette.card, borderColor: palette.line }]}><Pressable onPress={() => { setPage('auth'); setResetToken(''); setMessage(''); setShowRegisterRedirect(false); }}><Text style={{ color: palette.green, fontWeight: '700' }}>← Girişe dön</Text></Pressable><Text style={[styles.authTitle, { color: palette.text }]}>{resetToken ? 'Yeni şifre belirle' : 'Şifreni sıfırla'}</Text><Text style={[styles.subtitle, { color: palette.muted }]}>{resetToken ? 'Yeni şifren en az 8 karakter olmalı.' : 'Hesabına bağlı e-posta adresine tek kullanımlık bağlantı gönderelim.'}</Text>{resetToken ? <>{input('Yeni şifre', resetPassword, setResetPassword, { secure: true })}{input('Yeni şifreyi tekrar yaz', resetAgain, setResetAgain, { secure: true })}{actionButton('Şifreyi güncelle', updatePassword, false, busy)}</> : <>{input('E-posta', forgotEmail, setForgotEmail, { keyboard: 'email-address', placeholder: 'ornek@email.com' })}{actionButton('Sıfırlama bağlantısı gönder', sendReset, false, busy)}</>}{message ? <Text style={[styles.message, { color: palette.red }]}>{message}</Text> : null}{showRegisterRedirect && !resetToken ? <View style={{ marginTop: 12 }}>{actionButton('Kayıt ol', () => { setEmail(forgotEmail.trim()); setPage('auth'); setAuthMode('register'); setMessage(''); setShowRegisterRedirect(false); }, true)}</View> : null}</View></ScrollView>}

        {(page === 'privacy' || page === 'terms') && <ScrollView contentContainerStyle={styles.pageContent}><Pressable onPress={() => setPage(authMode === 'register' ? 'auth' : 'auth')}><Text style={{ color: palette.green, fontWeight: '700' }}>← Geri</Text></Pressable><Text style={[styles.heading, { color: palette.text, marginTop: 24 }]}>{page === 'privacy' ? 'Gizlilik ve Aydınlatma' : 'Kullanım Koşulları'}</Text><Text style={[styles.legalText, { color: palette.muted }]}>{page === 'privacy' ? privacyText : termsText}</Text></ScrollView>}
      </KeyboardAvoidingView>

      <Modal visible={countryPicker} transparent animationType="slide" onRequestClose={() => setCountryPicker(false)}><View style={styles.modalBackdrop}><View style={[styles.modalCard, { backgroundColor: palette.card }]}><View style={styles.rowBetween}><Text style={[styles.cardTitle, { color: palette.text }]}>Ülke kodu</Text><Pressable onPress={() => { setCountryPicker(false); setCountrySearch(''); }}><Text style={{ color: palette.green, fontWeight: '700' }}>Kapat</Text></Pressable></View><TextInput value={countrySearch} onChangeText={setCountrySearch} placeholder="Ülke ara" placeholderTextColor={palette.muted} style={[styles.input, styles.countrySearch, { color: palette.text, borderColor: palette.line }]} /><FlatList data={filteredCountries} keyExtractor={item => `${item[1]}-${item[2]}`} keyboardShouldPersistTaps="handled" renderItem={({ item }) => <Pressable style={styles.countryRow} onPress={() => { setCountryCode(item[2]); setCountryPicker(false); setCountrySearch(''); }}><Text style={{ color: palette.text }}>{item[0]} {item[1]}</Text><Text style={{ color: palette.green }}>{item[2]}</Text></Pressable>} /></View></View></Modal>

      <Modal visible={customOpen} transparent animationType="slide" onRequestClose={() => setCustomOpen(false)}><View style={styles.modalBackdrop}><ScrollView contentContainerStyle={[styles.modalScroll, { backgroundColor: palette.card }]} keyboardShouldPersistTaps="handled"><View style={styles.rowBetween}><Text style={[styles.cardTitle, { color: palette.text }]}>Kelime ekle · {currentLevel}</Text><Pressable onPress={() => setCustomOpen(false)}><Text style={{ color: palette.green }}>Kapat</Text></Pressable></View>{input('İngilizce kelime', customEnglish, setCustomEnglish)}{input('Türkçe anlamı', customTurkish, setCustomTurkish)}{input('Açıklama (isteğe bağlı)', customDefinition, setCustomDefinition)}{input('İngilizce örnek cümle (isteğe bağlı)', customExample, setCustomExample)}{input('Eş anlamlılar, virgülle ayır (isteğe bağlı)', customSynonyms, setCustomSynonyms)}{actionButton('Veritabanına ekle', addWord, false, busy)}</ScrollView></View></Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 }, flex: { flex: 1 }, authContainer: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  authPanel: { width: '100%', maxWidth: 500, alignSelf: 'center', padding: 22, borderRadius: 25, borderWidth: 1 },
  brandRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 32 }, brandMark: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }, brandArrow: { color: '#102117', fontWeight: '900', fontSize: 20 }, brand: { marginLeft: 10, fontSize: 17, fontWeight: '900' }, themeButton: { marginLeft: 'auto', padding: 10 },
  authTitle: { fontSize: 27, fontWeight: '900', letterSpacing: -0.7 }, subtitle: { marginTop: 7, marginBottom: 20, fontSize: 14, lineHeight: 20 }, authTabs: { flexDirection: 'row', padding: 4, borderRadius: 13, backgroundColor: '#101913', marginBottom: 22 }, authTab: { flex: 1, alignItems: 'center', paddingVertical: 11, borderRadius: 10 },
  field: { marginBottom: 14 }, label: { fontSize: 12, fontWeight: '800', marginBottom: 7 }, inputWrap: { minHeight: 48, borderWidth: 1, borderRadius: 12, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 }, input: { flex: 1, minHeight: 46, paddingVertical: 9, fontSize: 14 }, inlineAction: { fontSize: 12, fontWeight: '800', paddingLeft: 7 }, phoneLine: { flexDirection: 'row', gap: 8 }, countryButton: { width: 76, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, phoneInput: { flex: 1 }, levelPickers: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, levelPill: { minWidth: 66, alignItems: 'center', paddingHorizontal: 8, paddingVertical: 8, borderRadius: 11 },
  forgotLink: { alignSelf: 'flex-end', marginBottom: 14 }, termsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginVertical: 11 }, checkbox: { width: 20, height: 20, borderRadius: 5, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }, smallText: { flex: 1, fontSize: 12, lineHeight: 18 }, legalInline: { flexDirection: 'row', justifyContent: 'center', marginVertical: 14, fontSize: 12 },
  button: { minHeight: 47, backgroundColor: colors.green, borderRadius: 13, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15, marginTop: 9 }, buttonText: { color: '#132119', fontWeight: '900', fontSize: 14 }, message: { fontSize: 13, lineHeight: 19, marginVertical: 10 },
  pageContent: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 40 }, topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 }, smallIcon: { width: 38, height: 38, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, smallAction: { paddingHorizontal: 13, height: 38, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, eyebrow: { fontSize: 10, fontWeight: '900', letterSpacing: 1.4, marginBottom: 8 }, heading: { fontSize: 29, fontWeight: '900', letterSpacing: -0.7 }, learnedTop: { borderWidth: 1, borderRadius: 13, padding: 14, marginTop: 22, flexDirection: 'row', justifyContent: 'space-between' }, levelsRow: { flexDirection: 'row', gap: 7, marginVertical: 19 }, levelCard: { minWidth: 54, padding: 9, borderWidth: 1, borderRadius: 12, alignItems: 'center', flex: 1 }, hero: { padding: 20, borderRadius: 23, marginTop: 3 }, heroTag: { fontSize: 10, fontWeight: '800', letterSpacing: 0.7 }, heroTitle: { fontSize: 23, fontWeight: '900', color: '#f5fff7', marginTop: 13 }, heroCopy: { fontSize: 13, lineHeight: 19, color: '#e0eee5', marginTop: 7, marginBottom: 5 }, progressCard: { padding: 16, borderWidth: 1, borderRadius: 18, marginVertical: 17 }, rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }, cardTitle: { fontSize: 15, fontWeight: '900' }, progressTrack: { height: 8, borderRadius: 8, overflow: 'hidden', marginVertical: 12 }, progressFill: { height: 8, borderRadius: 8, backgroundColor: colors.green },
  wordCard: { padding: 19, borderWidth: 1, borderRadius: 23, minHeight: 390, justifyContent: 'space-between', marginTop: 18 }, soundButton: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, wordReveal: { alignItems: 'center', paddingVertical: 35 }, wordText: { fontSize: 43, fontWeight: '900', textAlign: 'center' }, translation: { fontSize: 17, fontWeight: '800', marginTop: 10, textAlign: 'center' }, detailsBox: { width: '100%', borderTopWidth: 1, marginTop: 20, paddingTop: 16 }, definition: { textAlign: 'left', fontSize: 14, lineHeight: 21 }, detailLabel: { alignSelf: 'flex-start', fontSize: 10, fontWeight: '900', letterSpacing: 0.8, marginTop: 13 }, detailText: { alignSelf: 'flex-start', textAlign: 'left', fontSize: 13, lineHeight: 19, marginTop: 4 }, progressChoices: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 }, progressChoice: { paddingVertical: 10, paddingHorizontal: 11, borderWidth: 1, borderRadius: 11 }, studyControls: { flexDirection: 'row', justifyContent: 'space-between', gap: 9, marginVertical: 15 }, controlButton: { minHeight: 44, paddingHorizontal: 13, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  statusGroup: { padding: 14, borderRadius: 16, borderWidth: 1, marginTop: 12 }, learnedItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderRadius: 13, borderWidth: 1, marginTop: 9 }, learnedWord: { fontSize: 15, fontWeight: '900', marginBottom: 4 }, emptyState: { padding: 24, textAlign: 'center', lineHeight: 22 }, legalText: { fontSize: 14, lineHeight: 23, marginTop: 20 }, modalBackdrop: { flex: 1, backgroundColor: '#0009', justifyContent: 'flex-end', padding: 14 }, modalCard: { maxHeight: '80%', padding: 18, borderRadius: 22 }, modalScroll: { maxHeight: '92%', padding: 18, borderRadius: 22 }, countrySearch: { borderWidth: 1, borderRadius: 10, marginVertical: 12, paddingHorizontal: 12 }, countryRow: { paddingVertical: 13, borderBottomColor: colors.line, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', justifyContent: 'space-between' },
});
