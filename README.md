# Kelime Rotası

A1–C2 seviyelerinde İngilizce kelime öğrenmek için ücretsiz bir web uygulaması. Uygulama Express API ve PostgreSQL kullanır; Docker Compose ikisini birlikte çalıştırır.

## Başlatma

1. Docker Desktop'ı açın.
2. Bu klasörde terminal açıp PowerShell'de Copy-Item .env.example .env komutuyla ayar dosyası oluşturun.
3. `.env` içindeki `POSTGRES_PASSWORD` ve `JWT_SECRET` değerlerini değiştirin. `JWT_SECRET` için uzun, rastgele bir değer kullanın.
4. Çalıştırın:

   ```sh
   docker compose up --build
   ```

5. Tarayıcıda `http://localhost:3000` adresini açın.

`COOKIE_SECURE=false`, yerel HTTP geliştirmesi içindir. HTTPS arkasında yayımlarken `COOKIE_SECURE=true` yapın.

## İçerik

- A1, A2, B1, B2, C1 ve C2 düzeylerinde 252 başlangıç kelimesi
- Kelime kartlarında Türkçe açıklama, örnek İngilizce cümle ve varsa eş anlamlılar
- Hesaba bağlı öğrenilen kelimeler ve seviye ilerlemesi
- Kullanıcıya özel kelime ekleme; ekleme kotası yoktur
- İngilizce sesli telaffuz ve koyu/açık tema

## Veritabanı ve güvenlik

PostgreSQL verisi `postgres_data` adlı Docker volume'ünde kalıcı saklanır. Hesap parolaları bcrypt ile hashlenir; oturum imzalı, HttpOnly çerezle tutulur. Kelime ilerlemesi ve kullanıcıya özel kelimeler API üzerinden veritabanına yazılır.

Yereldeki veritabanı volume'ünü koruyarak uygulamayı durdurmak için `docker compose down` kullanın. `docker compose down -v` veritabanı verisini siler.

Kelime tanımları `data/words.json` içindedir ve ilk açılışta veritabanına aktarılır. Sonraki başlangıçlarda mevcut kayıtların üzerine yazılmaz.

