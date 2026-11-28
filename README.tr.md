<div align="center">

# Çizbil ✏️

**Çizmesi bizden, bilmesi sizden.** fal modellerinin gizli bir kelimeyi parça parça çizdiği, oyuncuların resim tamamlanmadan kelimeyi bulmaya çalıştığı gerçek zamanlı bir tahmin oyunu.

**[▶ Canlı oyna: cizbil.ulasucrak.com](https://cizbil.ulasucrak.com)**

fal Generative Media Hackathon · Dev track · İstanbul, 28–29 Kasım 2026

[English README](README.md)

<img src="docs/hero.png" alt="Çizbil: AI gizli kelimeyi beş adımda çizer, oyuncular olabildiğince erken tahmin eder" width="900">

</div>

---

## Nedir?

Çizbil, üretken bir görsel modelini bir parti oyununun ressamı yapıyor. Kimsenin çizim bilmesi gerekmiyor: bir kelime seçiyorsunuz, yapay zekâ o kelimenin karalamasını planlıyor ve çizim herkesin ekranında beş adımda, en az ele veren parçadan en çok ele verene doğru ortaya çıkıyor. Ne kadar erken bilirseniz o kadar çok puan alırsınız.

Üretken medya burada süs değil. Modeller olmadan oyun yok: her çizimi bir dil modeli planlıyor, bir görsel modeli çiziyor, her yanlış tahminin ne kadar yakın olduğunu bir dil modeli ölçüyor, ipuçlarını bir ses modeli okuyor.

| | |
|---|---|
| **Problem** | Çizim oyunları ancak masada çizebilen biri varsa eğlenceli. Sınıfta kelime çalışması ise nadiren eğlenceli. |
| **Fikir** | Çizimi modele bırak, *çizimin hangi sırayla ortaya çıktığını* oyunun kendisi yap. |
| **Sonuç** | Üç modu, telefon desteği ve müfredata dayalı sınıf modu olan, yayında ve bitmiş bir web oyunu. |

## Oyun modları

| Mod | Oyuncu | Nasıl oynanır |
|---|---|---|
| **Düello (1v1)** | 2 | Her oyuncu gizli bir kelime seçer (ya da AI'ın üç önerisinden birini alır). AI iki kelimeyi aynı anda çizer, herkes rakibinin kelimesini tahmin eder. İlk bilen kazanır. Tek tur, 3 turluk ya da 5 turluk maç olarak oynanabilir. |
| **Parti (grup)** | 2–30 | Kelimeyi AI seçer, herkes aynı çizimi tahmin eder. 1. adımda bilen 400, 2. adımda 300, 3. adımda 200, sonrasında 100 puan alır. |
| **Eğitim (sınıf)** | Tek cihaz | Rakip yok, oda kurmak yok. Sınıfınızı (1–8) ve MEB müfredatından alınmış 22 konudan birini seçersiniz. Bilinen her kelimenin sonunda kısa bir "Biliyor musun?" bilgisi çıkar. |

### Turu ilginç yapanlar

- **Adım adım açılma.** Kelime başına 3 ile 6 adım, adım başına 6 ile 30 saniye; oda sahibi ayarlar. Adım başına sınırlı tahmin hakkı rastgele denemeyi önler.
- **Sıcak / soğuk.** Her yanlış tahmin gizli kelimeye *anlamca* yakınlığına göre puanlanır (soğuk, ılık, sıcak) ve bir önceki tahmininizle karşılaştırılır ("öncekinden daha sıcak").
- **Jokerler.** *Çift tahmin* o adımda bir hak daha verir, *+5 saniye* sonraki parçayı geciktirir, *Sesli ipucu* ile AI tek cümlelik bir ipucu yazar ve sesli okur.
- **QR ile katılma.** Oda sahibinin ekranında QR kod ve 5 harfli oda kodu çıkar. Arkadaşlar telefonla okutup katılır; kurulum ve hesap yok.
- **Telefona özel arayüz.** Telefonlar küçültülmüş masaüstü sayfası değil, kendi düzenini görür; ekran klavyesi açıkken de kullanılabilir kalır.
- **Küçük dokunuşlar.** On iki avatar karakteri, sentezlenmiş ses efektleri, geri sarılabilen adım geçmişi, sayfa yenilenince aynı koltuğa geri dönme.

<div align="center">
<img src="docs/duel-round.png" alt="Düello: her oyuncu rakibinin kelimesinin çizimini tahmin ediyor" width="860">
<br>
<img src="docs/home.png" alt="Ana sayfa" width="49%"> <img src="docs/duel-lobby.png" alt="Düello lobisi: QR kod, kelime seçimi ve ayarlar" width="49%">
<br>
<img src="docs/phone-lobby.png" alt="Telefonda lobi" width="24%"> <img src="docs/phone-round.png" alt="Telefonda tur ekranı" width="24%">
</div>

### Eğitim modu

22 konu Hayat Bilgisi, Fen Bilimleri, Sosyal Bilgiler, Matematik ve İngilizce derslerini kapsar; toplam 281 kelime vardır. Konu ve ünite adları resmî programı (Türkiye Yüzyılı Maarif Modeli) izler. Mod tek bir ortak bilgisayarda çalışır, Türkçe karakter kullanmadan yazılan cevapları kabul eder ve sonuç kartı ekrandayken sıradaki çizimi hazırlar; böylece "Sonraki kelime" hemen başlar.

<div align="center">
<img src="docs/edu-topics.png" alt="Eğitim modu: sınıf ve konu seçimi" width="49%"> <img src="docs/edu-round.png" alt="Eğitim modu: sıcak/soğuk geri bildirimli tur" width="49%">
</div>

---

## Üretken medya nasıl kullanılıyor

### Asıl numara: bir kez çiz, renge göre ayır

Bir tahmin oyunu oyuncuları adımlar arasında bekletemez ve resim gözlerinin önünde değişmemelidir. İlk sürümümüz bir görsel düzenleme modelinden her adımda önceki resme bir parça eklemesini istiyordu. Çalışıyordu ama yavaş ve kırılgandı ([önce neleri denedik](#önce-neleri-denedik) bölümüne bakın).

Yayındaki akış **kelime başına bir dil modeli çağrısı ve bir görsel çağrısı** ister:

1. **Planla.** Dil modeli (çoğunlukla Türkçe olan) kelimeyi çevirir, onun tek bir ikonik karalamasını tarif eder ve bu karalamayı en az ele verenden en çok ele verene sıralı N parçaya böler. Silueti ve en karakteristik özelliği son iki adıma saklaması söylenir.
2. **Çiz.** Tek bir görsel çağrısı *bitmiş* karalamayı çizer; planlanan her parça kendi düz çizgi rengindedir (kırmızı, mavi, yeşil, turuncu, mor, turkuaz), hiçbir yerde siyah yoktur.
3. **Ayır.** Sunucu resmi `sharp` ile yaklaşık 0,2 saniyede renk tonuna göre ayırır ve adımları siyah, birikimli katmanlar olarak üretir: `adım k = katman 1 ∪ … ∪ katman k`.
4. **Aç.** Adımların hepsi aynı anda hazırdır, tur düz bir zamanlayıcıyla akar. Oyuncular çizimi tahmin ederken hiçbir çizim modeli çağrılmaz.

<div align="center">
<img src="docs/pipeline.png" alt="Solda görsel modelinin döndürdüğü renk kodlu çizim, sağda ondan kesilen beş adım" width="900">
<br>
<sub>"kaplumbağa" ve "bisiklet" için gerçek çıktı. Solda görsel modelinin döndürdüğü resim, sağda oyuncuların gördüğü beş adım.</sub>
</div>

Her adım bitmiş resmin kendi piksellerinden oluştuğu için çizgiler adımlar arasında kayamaz ya da değişemez, parçalar olması gereken yerdedir ve açılma sırası kelimeyi ele veren bir dış hat yerine küçük, genel parçalarla (dört kısa bacak, iki daire) başlayabilir.

```mermaid
flowchart LR
    W[Gizli kelime] --> P["Parçaları ve açılma sırasını planla<br/>gemini-2.5-flash"]
    P --> D["Bir kez çiz, her parça ayrı renkte<br/>gpt-image-2.6 sunburst edit"]
    D --> S["Renk tonuna göre ayır, birikimli adımları kur<br/>sharp, kendi sunucumuzda"]
    S --> R[socket.io üzerinden zamanlı açılma]
    R --> G{Tahmin}
    G -- yanlış --> H["Sıcak / soğuk puanı<br/>gemini-2.5-flash"]
    G -- joker --> T["İpucu cümlesi + ses<br/>gemini-2.5-flash + MiniMax Speech-02"]
    D -. gecikirse ya da başarısızsa .-> F["Yedek çizim<br/>FLUX.2 klein 9B edit"]
    F --> S
```

### Hangi model hangi işi yapıyor ve neden

Bütün çağrılar `@fal-ai/client` ile fal üzerinden ve yalnızca sunucudan yapılır.

| Adım | fal endpoint'i | Neden bu |
|---|---|---|
| Kelime önerisi, çizim planı, sıcak/soğuk hakemi, ipucu metni | `openrouter/router` üzerinden `google/gemini-2.5-flash` | Bunlar kritik yol üzerindeki küçük, yapılandırılmış JSON işleri. Flash yaklaşık 2 saniyede ve bir sentin çok altında cevap veriyor. Plan her çizimden önce, hakem her yanlış tahminde çalıştığı için bu önemli. |
| Çizim | `openai/gpt-image-2.6/sunburst/edit`, kalite `low`, reasoning `low`, kare | Renk kodunu en güvenilir izleyen ve en temiz çizgiyi veren model buydu. Bir keçeli kalem karalaması için `low` kalite yeterli ve çağrıyı 10 saniye civarında tutuyor. Boş beyaz bir tuval üzerinde çağrılıyor; bu, arka planı saf beyaz tutuyor. |
| Çizim yedeği | `fal-ai/flux-2/klein/9b/edit` | Çizim başına yaklaşık 2 saniye, çizgi kalitesi daha zayıf. Yalnızca ana model 16 saniyede cevap vermezse ya da renk kodunu izlemeyen bir resim döndürürse başlatılır; kullanılabilir ilk resim kazanır. |
| Sesli ipucu (joker) | `fal-ai/minimax/speech-02-turbo`, Türkçe dil desteğiyle | Doğal Türkçe konuşma ve 10 saniyelik bir adımın içinde işe yarayacak kadar hızlı. |

### Maliyet ve hız

Hackathon sırasında gerçek oyun hattında ölçüldü:

| | |
|---|---|
| Plan (dil modeli) | genelde yaklaşık 2 sn |
| Çizim (tek görsel çağrısı) | 7–14 sn |
| Adımlara ayırma (yerel) | yaklaşık 0,2 sn |
| Kelime seçiminden tüm adımların hazır olmasına | genelde 13–17 sn; kayda geçen 8 çizimde ortanca 13,6 sn |
| Tur sırasında adımlar arası bekleme | yok, adımlar zaten hazır |
| Kelime başına model çağrısı | 1 dil modeli + 1 görsel (eski zincirde 1 dil modeli + 5 görsel) |
| Yanlış tahminin sıcak/soğuk puanı | yaklaşık 1–1,4 sn; tahmin ekrana düştükten sonra gelir |

fal'ın token fiyatlandırmasından yaptığımız tahmine göre bir çizim yaklaşık bir iki sent tutuyor; yani tam bir düello (iki kelime, birkaç tahmin, bir ipucu) birkaç sent aralığında kalıyor. Bunu hassas olarak ölçmedik.

Beklemeyi kısa hissettiren gecikme mühendisliği:

- **Önceden üretim.** Düelloda çizim, oyuncu kelimesini kilitlediği anda, diğer oyuncu hâlâ seçerken başlar. Eğitim modunda sıradaki kelime sonuç kartı ekrandayken çizilir.
- **Yedekli istekler.** Planlayıcı yavaş kalırsa (4,5 saniyeden uzun) aynı istek bir kez daha gönderilir ve ilk gelen cevap kullanılır. Görsel modeli yavaş kalırsa hızlı yedek model yarışa katılır.
- **Zarif hata yönetimi.** Planlayıcı bir kelimeyi müstehcen ya da nefret içerikli olarak işaretlerse oyuncudan başka bir kelime istenir; tur başlamışsa kelime otomatik değiştirilir. Ham model hataları oyunculara hiç gösterilmez.

### Önce neleri denedik

Seçmeden önce ölçtük: ilk sabah birkaç yüz fal çağrısıyla karşılaştırma yaptık.

| Yaklaşım | Sonuç |
|---|---|
| Eklemeli düzenleme zinciri (1. parçayı çiz, sonraki her parçayı önceki resmin üstüne ekle) | Kelime başına 38–54 sn, parçalar bazen yanlış yerde ve dış hat ilk sırada gelmek zorunda olduğu için kelime 2. adımda belli oluyordu. Piksel düzeyinde bir "çizgi koruması" eski çizgilerin değişmesini engelliyordu. Zincir repoda `DRAWING_PIPELINE=additive` ile hâlâ duruyor. |
| FLUX Kontext, Seedream, Qwen görsel düzenleme | Önceki çizgilere ekleme yapmak yerine onları yeniden çizdi. |
| Nano Banana edit | Çizimler iyi ama adım başına yaklaşık 20 sn; ayrıca beyaz arka plan yerine kâğıt fotoğrafı çizmeye meyilli. |
| Dil modelinin doğrudan SVG yazması | Anında açılma ve kusursuz çizgi kararlılığı, ama sert, geometrik çizimler. |
| Parça yerleşimini görsel dil modeliyle denetleme | Doğru çalıştı ama her adıma saniyeler ekledi. Çıkarıldı. |
| Görselden videoya "Canlandır" jokeri | Saniyelerle ölçülen bir tur için fazla yavaş. Çıkarıldı. |

Görsel dil modellerini oyuncu yerine koyduğumuz kör testte kelime, eklemeli zincirde ortalama 2,6. adımda, renk kodlu akışta 3,2. adımda bulundu. Yani yeni akış hem daha hızlı hem de daha iyi bir oyun.

---

## Mimari

```
Tarayıcı (Next.js 16, React 19)  ←── socket.io ──→  Node sunucusu (server.ts)
                                                      ├─ rooms.ts         odalar, oyuncular, modlar, maç ve eğitim akışı
                                                      ├─ round-engine.ts  çizim alanları, zamanlı açılma, tahmin, puan, jokerler
                                                      ├─ drawing-job.ts   bir kelime → adımlar, arka planda
                                                      ├─ layer-split.ts   renk kodlu resim → birikimli adımlar
                                                      └─ fal.ts           bütün fal çağrıları (yalnızca sunucu) + mock mod
```

- Arayüz için **Next.js 16 (App Router) + TypeScript**, aynı portta küçük bir özel sunucu üzerinden **socket.io**; tek süreç hem sayfaları hem gerçek zamanlı durumu sunar.
- **Doğrunun sahibi sunucudur.** Gizli kelimeler, zamanlayıcılar ve puanlama sunucudadır; istemciler ayıklanmış bir oda durumu alır. Bir oyuncunun kelimesi rakibine hiç gönderilmez, kelimenin uzunluğu da açıklanmaz.
- **`FAL_KEY` tarayıcıya hiç ulaşmaz.** Bütün fal çağrıları `src/server/fal.ts` içinde yapılır. Anahtar, git'e girmeyen `.env.local` dosyasından okunur.
- **Odalar bellekte tutulur.** Tek sunucu ve bir hackathon için doğru tercih; ölçeklemenin ilk adımı odaları Redis'e taşımak.

```
server.ts                    Next + socket.io özel sunucusu
src/
  shared/types.ts            İstemci ve sunucunun ortak tipleri ve socket olay sözleşmesi
  shared/curriculum.ts       Eğitim modu: 22 konu, kelimeler ve bilgi cümleleri
  server/                    fal.ts, drawing-job.ts, layer-split.ts, round-engine.ts, rooms.ts, socket.ts
  app/                       Ana sayfa, oda sayfası (lobi + tur), stiller
  components/                Çizim alanı, jokerler, avatarlar, QR; mobile/ (telefon düzeni), match/, edu/
tests/                       37 çevrimdışı test
scripts/                     Canlı akış kontrolleri ve model karşılaştırmaları
```

## Yerelde çalıştırma

Node.js 20 ya da üstü gerekir.

```bash
git clone https://github.com/ulasucrak/GenerativeMediaHackathon.git
cd GenerativeMediaHackathon
npm install
cp .env.example .env.local   # sonra fal anahtarınızı FAL_KEY'e yazın
npm run dev
```

`http://localhost:3000` adresini açın. Terminal ayrıca bir yerel ağ adresi yazar; QR kod bu adresi gösterir, böylece aynı Wi-Fi'daki telefonlar katılabilir. Telefonlar başka bir ağdaysa `PUBLIC_BASE_URL` değerini herkese açık bir adrese ya da tünel adresine ayarlayın.

**Anahtar yok mu? Mock mod.** `FAL_KEY` boşsa (ya da `FAL_MOCK=1` ise) hiçbir API çağrısı yapılmaz: yer tutucu çizimler ve sabit bir kelime listesiyle bütün oyun döngüsünü ücretsiz deneyebilirsiniz.

```bash
FAL_MOCK=1 npm run dev
```

**Tek bilgisayarda iki oyuncu:** oyuncu kimliği sekme başına tutulur. Odayı bir sekmede kurun, davet bağlantısını ikinci bir sekmede açın.

**Prod derlemesi:**

```bash
npm run build
npm start
```

### Testler ve araçlar

```bash
npm test                                           # 37 çevrimdışı test: katman ayırma, tahmin kuralları, kelime reddi, eğitim modu
npm run typecheck
npx tsx scripts/layers-report.ts kedi bisiklet     # canlı akış kontrolü, .logs/layers altına özet görsel yazar (FAL_KEY gerekir)
```

### Ayarlar

Bütün ayarlar ortam değişkenidir; sık kullanılanlar `.env.example` dosyasındadır.

| Değişken | Varsayılan | Ne işe yarar |
|---|---|---|
| `FAL_KEY` | boş | fal API anahtarı. Boşsa mock mod. |
| `FAL_MOCK` | boş | `1` ise anahtar olsa bile mock mod. |
| `PORT` | `3000` | Sunucu portu. |
| `PUBLIC_BASE_URL` | yerel ağ adresi | QR koda yazılan adres. |
| `FAL_LLM_MODEL` / `FAL_LLM_UNDERLYING` | `openrouter/router` / `google/gemini-2.5-flash` | Planlayıcı, hakem ve ipucu yazarı. |
| `FAL_LAYER_MODEL` | `openai/gpt-image-2.6/sunburst/edit` | Renk kodlu karalamayı çizer. |
| `FAL_LAYER_FALLBACK_MODEL` | `fal-ai/flux-2/klein/9b/edit` | Hızlı yedek çizici. |
| `LAYER_HEDGE_MS` | `16000` | Yedek çizicinin yarışa katıldığı an. |
| `LLM_HEDGE_MS` | `4500` | İkinci planlayıcı isteğinin gönderildiği an. |
| `FAL_TTS_MODEL` | `fal-ai/minimax/speech-02-turbo` | İpucu jokerinin sesi. |
| `DRAWING_PIPELINE` | `layers` | `additive` ya da `final` önceki akışlara geçirir. |

## Sırada ne var

- Adım görsellerini depolamaya yüklemek yerine oyun sunucusundan sunmak ve çizimi doğrudan cevabın içinde almak. Kelime başına yaklaşık 3 saniyelik, kaçınılabilir aktarım süresi ölçtük.
- Eş anlamlıları ve küçük yazım hatalarını aynı dil modeli hakemiyle doğru saymak.
- Parti modu için çok turlu skor tablosu, eğitim modu için öğretmenin hazırladığı kelime listeleri.
- Birden fazla sunucu çalışabilsin diye odaları Redis'e taşımak.

---

<div align="center">
fal Generative Media Hackathon'da (e2vc · fal · Terminal Istanbul) bir hafta sonunda geliştirildi.
</div>
