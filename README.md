# Çöp Adam Düellosu ✏️

fal Generative Media Hackathon (Dev track) projesi.

İki oyuncu QR kodla aynı odaya katılır, her biri gizli bir kelime seçer. fal modelleri rakibin kelimesini **çöp adam tarzında, parça parça** çizer: LLM kelimeyi parçalara böler, image-edit modeli ilk parçayı boş beyaz bir kâğıda çizer, sonra her yeni parçayı önceki çizimin üstüne ekler. Aşamalar iki ekranda senkron açılır; rakibinin kelimesini ilk bilen kazanır.

- **Düello (1v1):** her oyuncu rakibinin kelimesini tahmin eder, ilk doğru tahmin kazanır.
- **Parti (çok oyunculu):** kelimeyi AI seçer, herkes tahmin eder, erken bilen daha çok puan alır.
- **Jokerler:** Çift tahmin (kural), Canlandır (çizimi kısa videoya çevirir), Sesli ipucu (TTS).

## Stack

- **Next.js 16 (App Router) + TypeScript**: arayüz
- **socket.io**: gerçek zamanlı oda ve tur senkronu, Next ile aynı portta custom server (`server.ts`)
- **@fal-ai/client**: yalnızca sunucu tarafında, `FAL_KEY` tarayıcıya hiç gitmez
- **qrcode**: odaya katılım QR kodu

## Kurulum

```bash
npm install
cp .env.example .env.local   # FAL_KEY'i ekle (boş bırakırsan MOCK mod)
npm run dev
```

Sunucu açılınca terminalde iki adres yazar:

- `http://localhost:3000`: bilgisayardan
- `http://<LAN-IP>:3000`: aynı Wi-Fi'daki telefonlar (QR kod bu adresi gösterir)

Telefon farklı bir ağdaysa `PUBLIC_BASE_URL`'i bir tünel adresine (ör. ngrok, cloudflared) ayarla.

**MOCK mod:** `FAL_KEY` yoksa (ya da `FAL_MOCK=1` ise) hiçbir API çağrısı yapılmaz, yer tutucu çizimler ve sabit kelime listesi kullanılır. Arayüzü ücretsiz denemek için:

```bash
FAL_MOCK=1 npm run dev
```

**Tek bilgisayarda iki oyuncu:** oyuncu kimliği sekme başına tutulur. Odayı bir sekmede kur, oda linkini ikinci bir sekmede aç, farklı bir isimle katıl.

### Prod

```bash
npm run build
npm start
```

## Klasör yapısı

```
server.ts                  Next + socket.io custom server, .env yükleme, LAN IP
src/
  shared/types.ts          İstemci/sunucu ortak tipler ve socket event sözleşmesi
  server/
    fal.ts                 fal çağrıları: kelime önerisi, parçalara bölme, çizim, edit, video, ses (+ mock)
    drawing-job.ts         Bir kelimenin çizim zincirini arka planda üretir (tur öncesi başlayabilir)
    assets/                İlk aşama için boş beyaz tuval
    round-engine.ts        Tur motoru: board'lar, senkron aşama açma, tahmin, puan, jokerler
    rooms.ts               Bellek içi oda yönetimi, oyuncular, tur başlatma
    socket.ts              socket.io event handler'ları
  app/
    page.tsx               Ana sayfa: oda kur / katıl
    room/[code]/page.tsx   Lobi (QR, kelime seçimi) + oyun ekranı
    api/info/route.ts      QR için public base URL
  components/              Board (çizim + tahmin + jokerler), QrCode
  lib/socket.ts            Tarayıcı socket singleton'ı, localStorage yardımcıları
```

## Tur akışı

1. `lobby` → oyuncular katılır (düelloda 2 kişi)
2. `picking` → düelloda herkes kelime seçer (AI 3 öneri sunar), partide AI seçer
3. `generating` → 1. aşamalar hazır olana kadar beklenir. Düelloda çizim zinciri oyuncu kelimesini seçtiği anda arka planda başlar (`drawing-job.ts`), böylece tur başlayınca ilk çizim genelde hazırdır
4. `revealing` → her `REVEAL_INTERVAL_MS`'de tüm board'larda bir aşama açılır, arka planda sonraki aşamalar üretilir
5. `finished` → doğru tahmin geldiğinde ya da aşamalar bitince kelimeler açıklanır

## Ortam değişkenleri

`.env.example` dosyasına bak. Varsayılan modeller:

- Kelime önerisi ve parçalara bölme: `openrouter/router` üzerinden `google/gemini-2.5-flash`
- Tüm çizim aşamaları: `openai/gpt-image-2.6/sunburst/edit` (quality `low`, adım başı ~12 sn, önceki çizgileri koruyor). Yedek: `google/nano-banana-2.1/edit`

Hepsi env'den değiştirilebilir (`FAL_LLM_MODEL`, `FAL_EDIT_MODEL`, ...). Ayrıca `REVEAL_INTERVAL_MS` (varsayılan 8000) ve `STAGES_PER_WORD` (varsayılan 5).

## Yapılacaklar

- [ ] Parça promptlarını iyileştirme (LLM parçaların konumunu da söylesin, çizimler daha tutarlı olsun)
- [ ] Çizim alanını tldraw/Excalidraw ile zenginleştirme
- [ ] Yanlış tahmin cezası / bekleme süresi
- [ ] Kelime eş anlamlıları ve yazım toleransı
- [ ] Parti modunda çok turlu skor tablosu
- [ ] Odaları Redis'e taşıma (birden fazla instance için)
