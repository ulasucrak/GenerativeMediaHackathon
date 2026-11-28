# Tur Demo — Oyun Tasarımı ve Çalışma Notları

> Bu dosya projenin "hafızası". Yerelde çalışan bir Claude oturumu (ya da takım arkadaşı)
> projeye buradan başlar. Her karar değiştiğinde güncellenir.

## Çalışma kuralları (çakışmama)

- `main` branch'inde takım arkadaşının ayrı demosu var ("Çöp Adam Düellosu"). **Ona dokunulmaz.**
- Bu demo yalnızca `claude/happy-hypatia-trz6n9` branch'inde, yalnızca `tur-demo/` klasöründe geliştirilir.
  Kök dizindeki dosyalara (Ulaş'ın kodu) dokunulmaz, böylece branch'ler birleşirken git çakışması olmaz.
- `main`'e push yok, PR yok. İki demo hazır olunca karşılaştırılıp ortak özellik listesiyle tek proje kurulacak.
- Kod sıfırdan yazılır (Ulaş'ın altyapısı yeniden kullanılmaz, karşılaştırma bağımsız olsun diye).

## Hackathon

Generative Media Hackathon: Terminal İstanbul × fal × e2vc. fal.ai kullanımı zorunlu.

## Oyun özeti

gartic.io / Gartic Phone esinli, web'de çalışan çok oyunculu bir tahmin oyunu.
Oyuncular gizli kelime seçer, yapay zekâ (fal) her kelimeyi round round **gittikçe detaylanan ve kolaylaşan**
çizimlerle resmeder, oyuncular rakibin kelimesini tahmin eder.

### Hiyerarşi

**Maç** (BO3, ilk 2 turu alan kazanır) → **Tur** (her oyuncu bir kelime) → **Round** (detay seviyesi)

### Akış

1. **Lobi:** Oda kurulur, kod + QR gösterilir. Diğer oyuncular QR okutarak ya da kod girerek katılır (en az 2 kişi).
   Oda ayarları: tahmin süresi (5/10/15 sn...), kelime seçme süresi, round sayısı, mod (şimdilik BO3).
2. **Tur intro:** Ortada büyük "Tur 1" yazısı, eşleşen oyuncular ve 0-0 skor.
   Ardından "Tur 1 Başladı" yazısı yukarı kayar.
3. **Kelimeni Seç:** Altında azalan kırmızı süre çubuğu. Her oyuncu bir kelime yazar ve **kilitler**
   (örn. "sinema", "cyborg"). Kelimeler her turda anlık girilir, önceden belirlenmez.
   Kilitlenen kelimenin çizim zinciri hemen arka planda üretilmeye başlar.
4. **Round intro:** "Tur 1" altında ortada "Round 1" ve hazırlık çubuğu (1-2 sn), sonra animasyonla
   üst bara geçer. Round numarası ve süre çubuğu oradan takip edilir.
5. **Çizim:** Ekran oyuncu sayısı kadar bölünür (2 kişide ikiye). Görseller gelene kadar her panelde
   "kalemle çiziliyor" yükleme animasyonu döner. **Bütün görseller hazır olunca aynı anda** açılır.
6. **Tahmin:** Üstteki çubuk sarıdan kırmızıya döner. Kısıtlı sürede oyuncular chat'e tahmin yazar
   (şimdilik sınırsız tahmin hakkı). Herkes rakibinin kelimesini tahmin eder.
7. **Tur sonu:** İlk doğru tahmini yapan turu kazanır, o an perdeler kapanır.
   "Tur 1 Bitti", oyuncu isimleri/profilleri ve güncel skor (1-0) gösterilir.
   - Round'lar bitti ve kimse bilemediyse **tur berabere, puan yok.** BO3'ün sonsuza uzamaması için
     maç en fazla 5 tur sürer, sonra skor üstünlüğüne bakılır.
8. Bir oyuncu 2 tura ulaşana kadar yeni turlar oynanır, sonra maç sonu ekranı gelir.

### Round'lar: Detay Merdiveni (TASLAK, prompt denemesiyle netleşecek)

Her round, önceki round'un görselinin üzerine ekleme yapar (image-edit zinciri) ve tahmini kolaylaştırır.

| Round | Eklenen | Örnek: sinema |
|---|---|---|
| R1 Çizgi | Kelimeyle *ilişkili* tek nesne, ince siyah çizgi, renksiz | koltuk sırası |
| R2 Gölge | Gölge/hacim ve ikinci bir ilişkili nesne | gölgeli koltuklar, bilet |
| R3 Ortam | Mekân ve arka plan | karanlık salon, perde |
| R4 Renk | Tam renk | kırmızı koltuklar, parlak perde |
| R5 İşaret | Bir bölgeye ok/daire ve yanında büyütülmüş detay | film şeridi, patlamış mısır |

**Karar:** Akışı yazmadan önce bu merdiven 4-5 kelimeyle (sinema, cyborg, ...) gerçek fal çağrılarıyla
denenecek. Sonuçlara göre round sayısı ve kuralları netleşecek. Deneme scripti: `tur-demo/experiments/`.

### Teknik kurgu (taslak)

- **Sanat yönetmeni LLM'i (fal üzerinden):** Kelime kilitlenince kelimeye özel N adımlık bir JSON plan çıkarır.
  Her round için kelimeye göre ne çizileceğini söyler.
- **Round şablonları:** Her round'un kuralları sabit bir prompt şablonunda durur
  ("Bu Round 2/5. Yalnızca gölge ekle, renk yok, yazı/harf yok...").
- **Görsel zinciri:** R1 boş tuvale ya da text-to-image ile çizilir, R2..RN önceki görsel üzerine edit edilir.
- **Ön üretim:** Zincir, kelime kilitlendiği an arka planda başlar, böylece round'lar arasında bekleme olmaz.
  Bir edit adımı yaklaşık 10-15 sn sürer, kalem animasyonu bu süreyi örter.
- **Tahmin eşleştirme:** Küçük harfe çevirme, Türkçe karakter normalizasyonu. İleride eş anlamlılar ve
  "çok yakın!" uyarısı eklenebilir.

### Ek mekanikler

**Harf sayısı: KALDIRILDI** (takım kararı). Panelde harf kalıbı gösterilmez, harf açılmaz.

**Sıcak / Soğuk:** Yanlış her tahmine bir sıcaklık etiketi döner. Etiketi yalnızca tahmin eden kişi görür,
chat'te tahminin yanında durur (sunucu ayrı kanaldan yalnızca ona yollar; testlerde sızıntı kontrol ediliyor).
5 kademe ve puan eşikleri (0-100): 🧊 Buz gibi <20 · ❄️ Soğuk 20+ · 🌤️ Ilık 45+ · 🔥 Sıcak 72+ · 🌋 Çok sıcak 92+.
- Gerçek modda `openrouter/router` + `google/gemini-2.5-flash` 0-100 puan verir (~1,3 sn, kelime+tahmin önbellekli).
  `flash-lite` tutarsız ("tiyatro" → buz), kullanılmıyor.
- Mock modda yazım benzerliği (Levenshtein) kullanılır.
- Fikir (yapılmadı): kelime kilitlenince 30-40 yakın kelimeyi önceden üretip anında cevaplamak.

**Jokerler** (oyuncu başına, maç boyunca her biri 1 kez; round sırasında; başarısız olursa hak geri verilir):
- **🔍 Büyüteç:** nano-banana mevcut çizime kelimeyi ele veren bir detayın büyütülmüş hâlini ekler, yalnızca
  kullanana gösterilir (panel köşesinde küçük resim, tıklayınca büyür). ~15 sn.
  (Önce "Göz at: sonraki round'u önden gör" denendi; zincir round'ların hemen önünde gittiği için görsel tam
  herkese açılacağı anda geliyordu, işe yaramadı.)
- **🔊 Sesli ipucu: KALDIRILDI** (takım kararı). Önceden ElevenLabs TTS ile Türkçe ipucu okuyordu.
- **🎬 Canlandır:** Mevcut çizim `fal-ai/wan/v2.2-5b/image-to-video` ile kısa videoya döner (~23 sn), yalnızca kullananın
  panelinde oynar. Ölçülen alternatifler: Hailuo-02-fast 70 sn, LTX-13B-distilled 121 sn, Kling 1.6 274 sn.
- Ulaş'ın "Çift tahmin" jokeri alınmadı: tahmin hakkı sınırsız olduğu için anlamı yok.

## fal modelleri (bu anahtarla denendi)

| İş | Model | Süre |
|---|---|---|
| LLM (plan, sıcak/soğuk) | `openrouter/router` → `google/gemini-2.5-flash` | ~1,3 sn |
| Çizim zinciri + Büyüteç | `google/nano-banana-2.1/edit` (gpt-image-2.6 de denendi) | adım ~10-18 sn |
| TTS (Türkçe, şu an kullanılmıyor) | `fal-ai/elevenlabs/tts/multilingual-v2` (alternatif `fal-ai/minimax/speech-02-turbo`) | ~2-3 sn |
| Video (Canlandır) | `fal-ai/wan/v2.2-5b/image-to-video` | ~23 sn |

Not (bulut ortamı): Node'un `fetch`'i proxy'yi kendiliğinden kullanmıyor, scriptler `NODE_USE_ENV_PROXY=1` ile çalıştırılmalı.
Bulutta `FAL_KEY` ortamda tanımlı değil, proxy anahtarı `queue.fal.run` isteklerine kendisi ekliyor.
Yerelde `.env` içine `FAL_KEY` yazılır.

## Detay Merdiveni denemesi: sonuçlar (F0.5)

Script: `experiments/ladder.mjs`, karşılaştırma görseli: `experiments/sheet.png`.
4 kelime gpt-image ile, 2 kelime nano-banana ile denendi (sinema, cyborg, deniz feneri, kahve).

- **Merdiven çalışıyor.** Edit zinciri sahneyi tutarlı koruyor, her round belirgin şekilde kolaylaşıyor
  (çizgi → gölge → ortam → renk → işaret).
- **nano-banana-2.1 daha iyi:** daha hızlı (adım 13-17 sn, gpt'de 17-24 sn) ve R2'de daha temiz kurşun kalem görünümü veriyor.
  gpt-image R2'de "gölge" komutunu siyah leke/arka plan olarak yorumlayabiliyor.
- **R1 bazen fazla kolay:** "kahve" için kahve çekirdeği, "sinema" için film makarası seçildi.
  Sanat yönetmeni promptu R1'de daha dolaylı/kısmi bir nesne seçmeye zorlanmalı.
- **R5 hedefi bazen boş:** "boş perde" gibi bir hedef seçilince büyüteç boş kalıyor. Kural: R5 detayı somut,
  ayırt edici bir nesne olmalı.
- **Süre riski:** Tüm zincir 70-110 sn sürüyor. R1 kilitten yaklaşık 13 sn sonra hazır oluyor, sonraki round'lar adım başı
  ~15 sn gecikmeyle geliyor. Tahmin süresi 10 sn olunca zincir round'ları biraz geriden takip eder.
  Kalem animasyonu bu bekleyişi örter. Daha hızlı model ya da düşük çözünürlük de denenebilir.

## Çizim stratejisi kararı

- **chain (varsayılan):** Kelime kilitlendiği an zincir başlar ve durmadan ilerler; gösterilen round'u beklemez.
  Gerçek fal ölçümü (sim): R1 kilitten ~11-17 sn sonra, sonraki adımlar ~14-19 sn arayla hazır.
  Birisi bilince kalan adımlar iptal edilir (fal kuyruğuna cancel gider).
- **reverse (`DRAW_STRATEGY=reverse`):** Önce renkli final sahne, diğer round'lar ondan paralel sadeleştirilir.
  Görsel tutarlılığı çok daha iyi (`experiments/sheet-rev.png`), ama R1 kilitten 30-57 sn sonra hazır.
  Uzun kelime seçme süreli bir "zor mod" için uygun.
- Model: `google/nano-banana-2.1/edit` (karar verildi).

## Durum

- [x] F0: Kurgu netleştirme, bu doküman
- [x] F0.5: Detay merdiveni prompt denemesi (fal), sonuçlar yukarıda
- [x] F1: Sunucu: Maç/Tur/Round durum makinesi, oda, socket, mock + fal AI katmanı (testler + iki botla sim, gerçek fal ile de denendi)
- [x] F2: Arayüz: intro'lar, süre çubukları, bölünmüş ekran, kalem animasyonu, chat + sıcaklık, jokerler, perde, skor, mobil
- [x] F3: fal: sanat yönetmeni promptu, zincir, sıcak/soğuk, ipucu+TTS, büyüteç, video
- [x] F4 (bulut): Playwright ile masaüstü + telefon tam maç, mock ve gerçek fal (`scripts/e2e.mjs`)
- [ ] F4 (yerel): gerçek telefonla aynı Wi-Fi'da QR testi
- [ ] F5: Ulaş'ın demosuyla karşılaştırma ve birleştirme

## Mock mod

`FAL_KEY` yoksa (ya da `AI_MODE=mock`) yapay zekâ kapalıdır: görseller "Yapay zekâ kapalı · FAL_KEY yok" yazan
yer tutucu kartlardır, sıcak/soğuk yalnızca yazım benzerliğine bakar. Bu durum lobide kırmızı uyarı, oyunda
üst barda "AI kapalı" rozeti ve sunucu terminalinde uyarıyla gösterilir. Gerçek oyun için `tur-demo/.env`
içine `FAL_KEY=...` yazılıp sunucu yeniden başlatılmalı.

## Ertelenenler / ekstralar

- Oyun adı: arayüzde geçici olarak "Çiz&Bil" yazıyor

- BO5 ve puan tabanlı modlar
- Tahmin hakkı sınırı ayarı
- 2'den fazla oyuncu için panel ızgarası ve kimin neyi tahmin edeceği kuralı
