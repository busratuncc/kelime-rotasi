# Kelime Rotası

A1–C2 seviyelerinde İngilizce kelime öğrenmek için ücretsiz bir web uygulaması. Express API ve PostgreSQL kullanır; Docker Compose ikisini birlikte çalıştırır.

## Başlatma

1. Docker Desktop'ı açın.
2. PowerShell'de `Copy-Item .env.example .env` komutuyla ayar dosyası oluşturun.
3. `.env` içindeki `POSTGRES_PASSWORD` ve `JWT_SECRET` değerlerini değiştirin. `JWT_SECRET` uzun ve rastgele olmalıdır.
4. Çalıştırın:

   ```sh
   docker compose up --build
   ```

5. Tarayıcıda `http://localhost:3000` adresini açın.

Yerel HTTP kullanırken `COOKIE_SECURE=false` kalır. HTTPS arkasında yayımlarken `COOKIE_SECURE=true` yapın.

## Parola sıfırlama

Sıfırlama bağlantısı e-postayla gönderilir, 30 dakika geçerlidir ve tek kullanımlıktır. Kayıt ve her girişte e-posta kodu doğrulamasını açmak için `EMAIL_VERIFICATION_REQUIRED=true` yapın. E-posta gönderimini açmak için `.env` dosyasındaki `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` ve `SMTP_FROM` değerlerini doldurun. Bu alanlar boşken ekran SMTP ayarının gerektiğini bildirir. Doğrulama kodları 10 dakika geçerlidir ve beş hatalı denemeden sonra yeniden kod istenir.

## İçerik

- A1, A2, B1, B2, C1 ve C2 düzeylerinde 252 başlangıç kelimesi
- Kelime kartlarında Türkçe açıklama, örnek İngilizce cümle ve varsa eş anlamlılar
- Hesaba bağlı öğrenilen kelimeler ve seviye ilerlemesi
- Kullanıcıya özel kelime ekleme; uygulama kotası yoktur
- İngilizce sesli telaffuz ve koyu/açık tema
- Gizlilik ve Aydınlatma Metni ile Kullanım Koşulları ekranları

## Veritabanı ve güvenlik

PostgreSQL verisi `postgres_data` adlı Docker volume'ünde kalıcı saklanır. Hesap parolaları bcrypt ile hashlenir; oturum imzalı HttpOnly çerezle tutulur. Kelime ilerlemesi ve özel kelimeler veritabanına yazılır.

`docker compose down` uygulamayı durdurur ve veriyi korur. `docker compose down -v` veritabanı verisini siler.

Kelime tanımları `data/words.json` içindedir ve ilk açılışta veritabanına aktarılır. Sonraki başlangıçlarda mevcut kayıtların üzerine yazılmaz.

## Hukuki metin taslağı

Gizlilik ve Aydınlatma Metni, veri sorumlusunun kimliği/iletişim bilgisi ile gerçek barındırma ve e-posta sağlayıcısı bilgileri eklenmeden tamamlanmış sayılmaz. Bu alanları yayımdan önce uygulama sahibinin doldurması gerekir.

## Android ve iOS mobil uygulaması

`mobile/` klasöründe React Native ve Expo ile hazırlanmış yerel mobil uygulama bulunur. Ekranlar Android/iOS bileşenleriyle çizilir; WebView kullanmaz. Hesap, kelime ve ilerleme verileri aynı Express/PostgreSQL API’sine kaydedilir.

Yerel Android emülatöründe geliştirme için `mobile/.env.example` dosyasını `.env` olarak kopyalayın, `EXPO_PUBLIC_API_URL` değerini emülatördeki API adresine ayarlayın ve `cd mobile && npm install && npm run android` çalıştırın.

Kurulabilir Android APK’sı veya iOS uygulaması üretmek için `EXPO_PUBLIC_API_URL` değerini API’nizin HTTPS adresine ayarlayın. Var olan bir sitenin altında çalıştırırken örnek adres `https://alanadiniz.com/kelime-rotasi` olur. Bu değer pakete yazılır ve gizli bilgi olmamalıdır. `cd mobile` içinde Expo hesabıyla `npm install -g eas-cli`, `eas login` ve ilk kurulumda `eas build:configure` çalıştırın. Android APK için `eas build --platform android --profile preview`; iOS için `eas build --platform ios --profile production` kullanın.

Yerel Android emülatöründe API `http://10.0.2.2:3000` adresinde olmalıdır. Fiziksel cihazda geliştirme yaparken `.env` içindeki adresi bilgisayarın yerel ağ IP’siyle değiştirin. Üretim sürümü için API’yi alan adında HTTPS arkasında yayınlayın. VPS dağıtım adımları `deploy/README.md` içindedir.
