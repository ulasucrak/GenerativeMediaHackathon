# Tur Demo

AI'ın round round detaylandırarak çizdiği kelimeleri tahmin ettiğin çok oyunculu web oyunu.
Tasarım, kararlar ve deneme sonuçları: [GAME_DESIGN.md](GAME_DESIGN.md)

## Çalıştırma

```bash
cd tur-demo
npm install
npm run dev                 # http://localhost:3000 (AI anahtarı yoksa mock mod)
```

**Yapay zekâyı açmak:** `tur-demo/.env` dosyasına `FAL_KEY=...` yaz (https://fal.ai/dashboard/keys), sonra:

```bash
npm run check-fal           # anahtar çalışıyor mu? (tek ucuz çağrı)
npm run dev                 # terminalde "AI: fal (nano-banana-2.1, chain)" görünmeli
```

Terminalde `AI: mock` ya da lobide kırmızı "Yapay zekâ kapalı" uyarısı görüyorsan anahtar okunmamıştır.

`.env` (tur-demo/ içinde, git'e girmez):

```
FAL_KEY=...                 # varsa gerçek fal kullanılır (https://fal.ai/dashboard/keys)
AI_MODE=                    # mock | fal (boşsa FAL_KEY'e göre)
DRAW_STRATEGY=chain         # chain | reverse
PUBLIC_BASE_URL=            # QR'ın göstereceği adres (tünel vb.), boşsa LAN IP
PORT=3000
TIMING_SCALE=1              # intro/bitiş sürelerini ölçekler (test için 0.1)
MOCK_STAGE_MS=2500          # mock modda bir görselin üretim süresi
```

Bulut oturumunda Node fetch'in proxy'yi kullanması için: `NODE_USE_ENV_PROXY=1 FAL_KEY=proxy-injected`.

## Test

```bash
npm test                    # kelime yardımcıları + durum makinesi (tam maç, hızlandırılmış)
npm run typecheck
# Soket üzerinden iki botla tam BO3 maç:
PORT=3101 TIMING_SCALE=0.15 MOCK_STAGE_MS=150 AI_MODE=mock npm run dev   # ayrı terminalde
npm run sim -- http://localhost:3101

# Tarayıcıyla uçtan uca (masaüstü host + iPhone emülasyonu, tam BO3 maç, ekran görüntüleri e2e-shots/):
PORT=3200 AI_MODE=mock TIMING_SCALE=0.6 MOCK_STAGE_MS=4000 npm run dev   # ayrı terminalde
node scripts/e2e.mjs http://localhost:3200 e2e-shots
# Gerçek fal ile (jokerler dahil, ~4 dk, kredi harcar):
E2E_REAL=1 E2E_TIMEOUT=150000 node scripts/e2e.mjs http://localhost:3300 e2e-real
```

Playwright yerelde kurulu değilse: `npx playwright install chromium` ve `NODE_PATH=$(npm root -g)` yerine
proje içine `npm i -D playwright`.

## Yapı

```
shared/protocol.ts     istemci ↔ sunucu sözleşmesi (fazlar, RoomState, socket olayları)
server/index.ts        tek port: HTTP + socket.io + Vite (dev) / dist (prod), /api/info
server/game.ts         Room: Maç/Tur/Round durum makinesi, zamanlayıcılar, tahmin, skor
server/rooms.ts        oda kodu üretimi, boş odaların temizliği
server/socket.ts       socket olayları → Room metotları
server/words.ts        normalizasyon, harf kalıbı, kelime doğrulama, sıcaklık kademeleri
server/ai/types.ts     DrawingJob (chain / parallel), AiService arayüzü
server/ai/mock.ts      ücretsiz mock: yer tutucu SVG'ler, yazım benzerliği
server/ai/fal.ts       fal: sanat yönetmeni LLM'i, nano-banana merdiveni, sıcak/soğuk LLM puanı
scripts/sim.ts         iki botla uçtan uca maç
experiments/           Detay Merdiveni prompt denemeleri (ladder = ileri zincir, reverse = geri sadeleştirme)
scripts/e2e.mjs        Playwright: iki tarayıcıyla tam maç + ekran görüntüleri
src/net.ts             socket bağlantısı, sekme başına kimlik, useGame hook'u
src/App.tsx            ana sayfa (oda kur / katıl), /r/KOD yönlendirmesi
src/Room.tsx           isim ekranı, lobi (QR, oyuncular, ayarlar)
src/Game.tsx           oyun: üst bar, intro'lar, kelime seçimi, paneller, chat, jokerler, perde
src/ui.tsx             avatar, süre çubuğu, kalem animasyonu, sıcaklık etiketi, toast
src/styles.css         "kâğıt ve marker" tema, mobil düzen
```
