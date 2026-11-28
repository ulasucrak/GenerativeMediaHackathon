# Tur Demo

AI'ın round round detaylandırarak çizdiği kelimeleri tahmin ettiğin çok oyunculu web oyunu.
Tasarım, kararlar ve deneme sonuçları: [GAME_DESIGN.md](GAME_DESIGN.md)

## Çalıştırma

```bash
cd tur-demo
npm install
npm run dev                 # http://localhost:3000 (AI anahtarı yoksa mock mod)
```

`.env` (tur-demo/ içinde, git'e girmez):

```
FAL_KEY=...                 # varsa gerçek fal kullanılır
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
```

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
src/                   React istemci (F2)
```
