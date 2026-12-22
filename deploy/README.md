# VPS dağıtımı: mevcut Caddy sitesine ayrı alt yol

Kelime Rotası `https://akilliotoservis.com.tr/kelime-rotasi/` altında çalışır. Mevcut site kök URL’de (`/`) kalır. Uygulama, kendi PostgreSQL veritabanı ve container’larıyla ayrı çalışır. Var olan kök uygulamanın dosyaları, container’ları ve route’ları değiştirilmez.

Bu sunucudaki Caddy container’ı `akilli-oto-servis-prod_default` Docker ağına bağlıdır. `docker-compose.caddy.yml`, sadece Kelime Rotası API container’ını bu ağa takar; DB bu ağa eklenmez.

## Ayrı uygulama stack’i

VPS’te Docker Compose kurulu olmalıdır:

```sh
git clone https://github.com/busratuncc/kelime-rotasi.git /opt/kelime-rotasi
cd /opt/kelime-rotasi
cp .env.example .env
```

`.env` içinde güçlü, benzersiz `POSTGRES_PASSWORD` ve en az 32 karakterlik rastgele `JWT_SECRET` belirleyin:

```env
APP_BIND=127.0.0.1
APP_PORT=3001
COOKIE_SECURE=true
PUBLIC_APP_URL=https://akilliotoservis.com.tr/kelime-rotasi
```

Parola sıfırlama ve e-posta doğrulaması için `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER=resend` kullanılır. `SMTP_PASS` Resend API anahtarı, `SMTP_FROM` ise Resend’te doğrulanmış gönderen adresi olmalıdır. Sunucudaki çalışan Oto Servis yapılandırmasıyla aynı SMTP hesabı kullanılabilir; gönderen adını Kelime Rotası olarak ayarlayın. `EMAIL_VERIFICATION_REQUIRED=true` yapıp `docker compose -p kelime-rotasi -f docker-compose.yml -f deploy/docker-compose.caddy.yml up -d --force-recreate app` çalıştırın. `.env` dosyasını Git’e eklemeyin.

```sh
docker compose -p kelime-rotasi \
  -f docker-compose.yml -f deploy/docker-compose.caddy.yml \
  up --build -d
docker compose -p kelime-rotasi \
  -f docker-compose.yml -f deploy/docker-compose.caddy.yml ps
curl http://127.0.0.1:3001/api/health
```

Kelime Rotası kendi `kelime-rotasi_default` ağı ve `postgres_data` volume’ünde kalır. Yalnızca API container’ı Caddy’nin mevcut ağına eklenir. PostgreSQL için internete port açılmaz. Düzenli yedek alın; `down -v` veriyi siler.

## Caddy’ye yalnızca alt yol ekleme

Mevcut dosya `/etc/akilli-oto-servis/preview.Caddyfile` konumundadır. Önce yedek alın. `akilliotoservis.com.tr { ... }` bloğuna aşağıdaki kuralları, var olan `import preview_routes` satırından hemen önce ekleyin:

```caddyfile
    @kelimeRotasiRoot path /kelime-rotasi
    redir @kelimeRotasiRoot /kelime-rotasi/ 308

    handle_path /kelime-rotasi/* {
        reverse_proxy kelime-rotasi-app:3000
    }
```

`handle_path` yalnızca `/kelime-rotasi/` önekini kaldırıp isteği yeni container’a yollar. Mevcut `/` ve diğer uygulama route’ları aynı kalır. IP adresi için olan site bloğuna veya `preview_routes` içeriğine bu kuralı eklemeyin.

Önce yapılandırmayı doğrulayın, sonra Caddy’yi yeniden yükleyin:

```sh
docker exec akilli-oto-servis-prod-web-1 \
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker exec akilli-oto-servis-prod-web-1 \
  caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
```

Ardından `https://akilliotoservis.com.tr/kelime-rotasi/api/health` yanıtını kontrol edin. `mobile/.env` içindeki `EXPO_PUBLIC_API_URL` değeri de `https://akilliotoservis.com.tr/kelime-rotasi` olmalı; mobil APK bu adresle yeniden derlenmelidir.

## Değişiklik sınırı

- Kök site için var olan `handle`, `reverse_proxy`, belge kökü ve container’lara dokunmayın.
- Yalnızca yukarıdaki path matcher’ı ekleyin; Caddy konfigürasyonunu değiştirmeden önce yedeğini alın.
- `.env` değerleri, parola veya JWT anahtarını Git’e veya sohbet çıktısına koymayın.
