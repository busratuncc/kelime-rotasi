# VPS dağıtımı: mevcut siteyi koruyarak alt yola ekleme

Kelime Rotası `https://akilliotoservis.com.tr/kelime-rotasi/` altında çalışacak şekilde hazırlanır. Mevcut site kök URL’de (`/`) kalır. Nginx yapılandırmasına yalnızca `/kelime-rotasi` için iki konum kuralı eklenir; kök site kuralını değiştirmeyin veya uygulamayı `/` konumuna proxy etmeyin.

Bu yöntem, mevcut domain için HTTPS’i sonlandıran web sunucusunun Nginx olması ve VPS’teki uygulama portuna erişebilmesi koşuluyla çalışır. Kök site başka sunucudaysa bu iki kural o sunucunun reverse proxy’sine eklenmelidir; yalnızca DNS kaydı değiştirmek alt yolu yönlendirmez.

## Uygulama sunucusu

VPS’te Docker Engine ve Docker Compose kurulu olmalıdır:

```sh
git clone https://github.com/busratuncc/kelime-rotasi.git
cd kelime-rotasi
cp .env.example .env
```

`.env` içinde güçlü, benzersiz `POSTGRES_PASSWORD` ve en az 32 karakterlik rastgele `JWT_SECRET` belirleyin. Aşağıdaki üretim değerlerini girin:

```env
APP_BIND=127.0.0.1
APP_PORT=3001
COOKIE_SECURE=true
PUBLIC_APP_URL=https://akilliotoservis.com.tr/kelime-rotasi
```

Parola sıfırlama için `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` ve `SMTP_FROM` ayarlarını da doldurun. `.env` dosyasını Git’e eklemeyin.

```sh
docker compose up --build -d
docker compose ps
curl http://127.0.0.1:3001/api/health
```

Kelime Rotası yalnızca VPS’in loopback arayüzündeki 3001 portunda dinler. PostgreSQL internete port açmaz; verisi `postgres_data` volume’ünde kalır. Düzenli yedek alın; `docker compose down -v` veriyi siler.

## Mevcut HTTPS siteye alt yol ekleme

`akilliotoservis.com.tr` için var olan Nginx `server` bloğuna yalnızca aşağıdaki kuralları ekleyin. Bu kurallar `/` isteğini değiştirmez:

```nginx
location = /kelime-rotasi {
    return 301 /kelime-rotasi/;
}

location ^~ /kelime-rotasi/ {
    proxy_pass http://127.0.0.1:3001/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

`proxy_pass` sonundaki `/`, `/kelime-rotasi/` önekini uygulama servisine iletmeden çıkarır. Böylece uygulama kendi içinde `/api` ve statik dosyaları işler. Nginx yapılandırmasını yeniden yüklemeden önce `nginx -t` ile doğrulayın.

Mobil uygulama için `mobile/.env` içindeki `EXPO_PUBLIC_API_URL=https://akilliotoservis.com.tr/kelime-rotasi` olmalı; APK bu adresle yeniden derlenmelidir. Bu değer pakete yazılır ve gizli bilgi değildir.

## Güvenli sınır

- Kök site için var olan `location /`, belge kökü, uygulama servisi ve veritabanına dokunmayın.
- Önce yalnızca `kelime-rotasi` servisinin çalıştığını ve `/kelime-rotasi/api/health` yanıtını kontrol edin.
- Gerçek alan adı ve SSH hedefi netleşmeden Nginx veya VPS yapılandırmasını değiştirmeyin.
- Gizlilik metnindeki veri sorumlusu ve sağlayıcı bilgilerini yayından önce tamamlayın.
