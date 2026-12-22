# VPS dağıtımı

Bu dağıtım Docker Compose ile Express API ve PostgreSQL’i çalıştırır. Alan adının DNS A kaydı VPS’in IPv4 adresine yönlenmelidir. VPS’te Docker Engine ve Docker Compose eklentisi kurulu olmalıdır.

## Uygulamayı başlatma

```sh
git clone https://github.com/busratuncc/kelime-rotasi.git
cd kelime-rotasi
cp .env.example .env
```

`.env` içinde güçlü ve benzersiz `POSTGRES_PASSWORD` ile en az 32 karakterlik rastgele `JWT_SECRET` belirleyin. Ardından aşağıdaki üretim değerlerini girin:

```env
APP_PORT=3000
COOKIE_SECURE=true
PUBLIC_APP_URL=https://ALANADINIZ
```

Parola sıfırlama e-postaları için `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` ve `SMTP_FROM` değerlerini de girin. `.env` dosyasını Git’e eklemeyin.

```sh
docker compose up --build -d
docker compose ps
curl http://127.0.0.1:3000/api/health
```

PostgreSQL için Compose içindeki `postgres_data` volume’u kalıcıdır. Düzenli yedek alın; `docker compose down -v` bu veriyi siler.

## HTTPS ters proxy

İnternete yalnızca HTTPS reverse proxy’yi açın. App servisini internete açık bırakmayın; Compose portunu loopback’e bağlayın:

```yaml
ports:
  - "127.0.0.1:3000:3000"
```

Nginx sunucu bloğunda alan adını kullanın ve trafiği yerel API’ye aktarın:

```nginx
server {
    listen 80;
    server_name ALANADINIZ;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Sunucuda TLS sertifikası kurduktan sonra HTTPS’i zorunlu kılın. Mobil uygulamadaki `mobile/.env` dosyasında `EXPO_PUBLIC_API_URL=https://ALANADINIZ` ayarlayın ve APK’yı yeniden oluşturun. Mobil uygulamanın API adresi derleme sırasında pakete dahil edilir.

## İlk kurulum notları

- Gerçek alan adını `ALANADINIZ` yerine yazın; örnekteki değerleri çalıştırmayın.
- `COOKIE_SECURE=true` HTTPS arkasında web oturumu çerezini korur. Mobil uygulama API isteklerinde ayrıca Bearer oturum anahtarı kullanır.
- Gizlilik metnindeki veri sorumlusu, iletişim ve sağlayıcı bilgilerini uygulama yayımlanmadan önce tamamlayın.
- İlk çalıştırmada başlangıç kelimeleri otomatik eklenir. Var olan kelime ve kullanıcı verileri sonraki başlangıçlarda korunur.
