<div align="center">

# Çizbil ✏️

**The AI draws, you guess.** A real-time drawing guessing game where fal models sketch a secret word stroke group by stroke group, and players race to name it before the picture is complete.

*"Çizmesi bizden, bilmesi sizden."* (We draw, you guess.)

**[▶ Play it live: cizbil.ulasucrak.com](https://cizbil.ulasucrak.com)**

fal Generative Media Hackathon · Dev track · Istanbul, 28–29 November 2026

[Türkçe README](README.tr.md)

<img src="docs/hero.png" alt="Çizbil: the AI draws a secret word in five steps, players guess as early as they can" width="900">

</div>

---

## What it is

Çizbil ("çiz" = draw, "bil" = guess) turns a generative image model into the artist of a party game. Nobody needs to be able to draw: you pick a word, the AI plans a doodle of it, and the doodle appears on everyone's screen in five steps, from the least revealing part to the most revealing one. The earlier you guess, the more points you get.

Generative media is not decoration here. Without the models there is no game: an LLM plans every drawing, an image model draws it, an LLM judges how close each wrong guess is, and a speech model reads hints aloud.

| | |
|---|---|
| **Problem** | Drawing games are fun only if someone at the table can draw, and classroom vocabulary practice is rarely fun at all. |
| **Idea** | Let the model draw, and make *the order in which the drawing appears* the game. |
| **Result** | A finished, deployed web game with three modes, phone support and a curriculum-based classroom mode. |

## Game modes

| Mode | Players | How it works |
|---|---|---|
| **Düello (1v1)** | 2 | Each player picks a secret word (or takes one of three AI suggestions). The AI draws both words at the same time; each player guesses the other one's word. First correct guess wins. Can be a single round, or a best-of-3 or best-of-5 match. |
| **Parti (group)** | 2–30 | The AI picks the word and everyone guesses the same drawing. Step 1 is worth 400 points, step 2 300, step 3 200, later steps 100. |
| **Eğitim (classroom)** | 1 device | No opponent, no room to set up. Pick a grade (1–8) and one of 22 topics taken from the Turkish national curriculum (MEB). Each solved word ends with a short "Did you know?" fact. |

### What makes a round interesting

- **Step-by-step reveal.** 3 to 6 steps per word and 6 to 30 seconds per step, set by the host. A limited number of guesses per step keeps players from spamming.
- **Hot / cold feedback.** Every wrong guess is rated for closeness *in meaning* to the secret word (cold, warm, hot) and compared with your previous guess ("warmer than before").
- **Jokers.** *Çift tahmin* gives one more guess on the current step, *+5 saniye* delays the next part, *Sesli ipucu* has the AI write a one-sentence hint and read it aloud.
- **Join by QR.** The host's screen shows a QR code and a 5-letter room code. Friends scan it with their phone; there is nothing to install and no account.
- **Built for phones.** Phones get their own layout (not a shrunk desktop page) that stays usable while the on-screen keyboard is open.
- **Small touches.** Twelve avatar characters, synthesized sound effects, a step history you can flip back through, reconnecting to your seat after a refresh.

<div align="center">
<img src="docs/duel-round.png" alt="A duel in progress: each player guesses the drawing of the other player's word" width="860">
<br>
<img src="docs/home.png" alt="Home page" width="49%"> <img src="docs/duel-lobby.png" alt="Duel lobby with QR code, word pick and settings" width="49%">
<br>
<img src="docs/phone-lobby.png" alt="Phone lobby" width="24%"> <img src="docs/phone-round.png" alt="Phone round screen" width="24%">
</div>

### Classroom mode

The 22 topics cover Hayat Bilgisi, Fen Bilimleri, Sosyal Bilgiler, Matematik and English, with 281 words in total. Topic and unit names follow the official programme (Türkiye Yüzyılı Maarif Modeli). The mode runs on one shared computer, accepts answers typed without Turkish characters, and prepares the next drawing while the result card is still on screen, so "Next word" starts at once.

<div align="center">
<img src="docs/edu-topics.png" alt="Classroom mode: grade and topic selection" width="49%"> <img src="docs/edu-round.png" alt="Classroom mode: a round with hot/cold feedback" width="49%">
</div>

---

## How generative media is used

### The core trick: draw once, split by color

A guessing game cannot make players wait between steps, and the picture must never change under their eyes. Our first version asked an image-edit model to add one part at a time to the previous picture. It worked, but it was slow and fragile (see [what we tried first](#what-we-tried-first)).

The pipeline we shipped needs **one LLM call and one image call per word**:

1. **Plan.** An LLM translates the (usually Turkish) word, describes one iconic doodle of it, and cuts that doodle into N parts ordered from least to most revealing. It is told to keep the silhouette and the most characteristic feature for the last two steps.
2. **Draw.** A single image call draws the *finished* doodle, with every planned part in its own flat line color (red, blue, green, orange, purple, turquoise) and no black anywhere.
3. **Split.** The server separates the picture by hue with `sharp` in about 0.2 s and renders the stages as cumulative layers in black: `stage k = layer 1 ∪ … ∪ layer k`.
4. **Reveal.** The stages are ready all at once, so the round runs on a plain timer. No model is called while players are guessing the drawing.

<div align="center">
<img src="docs/pipeline.png" alt="Left: the color-coded drawing the image model returns. Right: the five stages cut from it." width="900">
<br>
<sub>Real output for "kaplumbağa" (turtle) and "bisiklet" (bicycle). Left: what the image model returns. Right: the five stages the players see.</sub>
</div>

Because every stage is made of the finished picture's own pixels, lines cannot move or change between steps, parts sit where they belong, and the reveal order can start with small generic pieces (four stubby legs, two circles) instead of an outline that gives the word away.

```mermaid
flowchart LR
    W[Secret word] --> P["Plan parts and reveal order<br/>gemini-2.5-flash"]
    P --> D["Draw once, one color per part<br/>gpt-image-2.6 sunburst edit"]
    D --> S["Split by hue, build cumulative stages<br/>sharp, on our server"]
    S --> R[Timed reveal over socket.io]
    R --> G{Guess}
    G -- wrong --> H["Hot / cold score<br/>gemini-2.5-flash"]
    G -- joker --> T["Hint sentence + speech<br/>gemini-2.5-flash + MiniMax Speech-02"]
    D -. late or failed .-> F["Fallback draw<br/>FLUX.2 klein 9B edit"]
    F --> S
```

### Which model does which job, and why

Every call goes through fal with `@fal-ai/client`, from the server only.

| Step | fal endpoint | Why this one |
|---|---|---|
| Word suggestions, drawing plan, hot/cold judge, hint text | `openrouter/router` with `google/gemini-2.5-flash` | These are small structured-JSON tasks on the critical path. Flash answers in about 2 s for a fraction of a cent, which matters because the plan runs before every drawing and the judge runs on every wrong guess. |
| The drawing | `openai/gpt-image-2.6/sunburst/edit`, quality `low`, reasoning `low`, square | It was the model that followed the color code most reliably and gave the cleanest line art. `low` quality is all a marker doodle needs and keeps the call around 10 s. It is called on a blank white canvas, which keeps the background pure white. |
| Drawing fallback | `fal-ai/flux-2/klein/9b/edit` | About 2 s per drawing with weaker linework. It is started only if the main model has not answered after 16 s or returned a picture that ignored the color code, and whichever usable picture arrives first wins. |
| Spoken hint (joker) | `fal-ai/minimax/speech-02-turbo` with Turkish language boost | Natural Turkish speech, fast enough to be useful inside a 10-second step. |

### Cost and speed

Measured on the real game path during the hackathon:

| | |
|---|---|
| Plan (LLM) | about 2 s typical |
| Drawing (one image call) | 7–14 s |
| Split into stages (local) | about 0.2 s |
| Word picked to all stages ready | 13–17 s typical, 13.6 s median over 8 logged drawings |
| Waiting between steps during a round | none, the stages already exist |
| Model calls per word | 1 LLM + 1 image (the old chain needed 1 LLM + 5 image calls) |
| Hot/cold rating of a wrong guess | about 1–1.4 s, shown after the guess is already on screen |

By our estimate from fal's token pricing a drawing costs about one to two cents, so a full duel (two words, some guesses, a hint) stays in the range of a few cents. We did not meter this precisely.

Latency engineering that makes the wait feel short:

- **Pre-generation.** In a duel the drawing starts the moment a player locks a word, while the other player is still choosing. In classroom mode the next word is drawn while the result card is showing.
- **Hedged requests.** If the planner is slow (over 4.5 s) a second identical request is sent and the first answer wins. If the image model is slow, the fast fallback model joins the race.
- **Graceful failure.** If the planner flags a word as explicit or hateful, the player is asked for another word; if the round has already started, the word is swapped automatically. Raw model errors never reach players.

### What we tried first

We benchmarked before choosing, with a few hundred fal calls on the first morning.

| Approach | Result |
|---|---|
| Additive edit chain (draw part 1, then edit each next part onto the previous image) | 38–54 s per word, parts sometimes misplaced, and the outline had to come first, which made the word obvious by step 2. A pixel-level "stroke guard" kept old lines from changing. The chain is still in the repo behind `DRAWING_PIPELINE=additive`. |
| FLUX Kontext, Seedream, Qwen image edit | Redrew earlier strokes instead of adding to them. |
| Nano Banana edit | Good drawings but about 20 s per step, and it tended to draw a photo of paper instead of a white background. |
| LLM writes SVG directly | Instant reveal and perfect stroke stability, but stiff geometric drawings. |
| Vision LLM checking part placement | Correct, but added seconds to every step. Dropped. |
| Image-to-video "animate" joker | Too slow for a round measured in seconds. Dropped. |

A blind test with vision LLMs as stand-in players named the word at step 2.6 on average with the additive chain and at step 3.2 with the color-coded pipeline, so the new pipeline is both faster and a better game.

---

## Architecture

```
Browser (Next.js 16, React 19)  ←── socket.io ──→  Node server (server.ts)
                                                     ├─ rooms.ts         rooms, players, modes, match and classroom flow
                                                     ├─ round-engine.ts  boards, timed reveal, guesses, scoring, jokers
                                                     ├─ drawing-job.ts   one word → stages, in the background
                                                     ├─ layer-split.ts   color-coded picture → cumulative stages
                                                     └─ fal.ts           every fal call (server only) + mock mode
```

- **Next.js 16 (App Router) + TypeScript** for the UI, and **socket.io** on the same port through a small custom server, so one process serves pages and real-time state.
- **The server owns the truth.** Secret words, timers and scoring live on the server; clients receive a redacted room state. A player's own word is never sent to the opponent, and word length is not revealed.
- **`FAL_KEY` never reaches the browser.** All fal calls are made in `src/server/fal.ts`. The key is read from `.env.local`, which is gitignored.
- **Rooms are in memory**, which is right for a single instance and a hackathon; moving them to Redis is the first step for scaling out.

```
server.ts                    Next + socket.io custom server
src/
  shared/types.ts            Types and socket event contract shared by client and server
  shared/curriculum.ts       Classroom mode: 22 topics, words and facts
  server/                    fal.ts, drawing-job.ts, layer-split.ts, round-engine.ts, rooms.ts, socket.ts
  app/                       Home page, room page (lobby + round), styles
  components/                Board, jokers, avatars, QR; mobile/ (phone layout), match/, edu/
tests/                       37 offline tests
scripts/                     Live pipeline checks and model benchmarks
```

## Run it locally

Requires Node.js 20 or newer.

```bash
git clone https://github.com/ulasucrak/GenerativeMediaHackathon.git
cd GenerativeMediaHackathon
npm install
cp .env.example .env.local   # then put your fal key in FAL_KEY
npm run dev
```

Open `http://localhost:3000`. The terminal also prints a LAN address; the QR code points there so phones on the same Wi-Fi can join. If the phones are on another network, set `PUBLIC_BASE_URL` to a public or tunnel address.

**No key? Use mock mode.** With an empty `FAL_KEY` (or `FAL_MOCK=1`) no API call is made: placeholder drawings and a fixed word list let you try the whole game loop for free.

```bash
FAL_MOCK=1 npm run dev
```

**Two players on one computer:** player identity is kept per tab. Create the room in one tab and open the invite link in a second one.

**Production build:**

```bash
npm run build
npm start
```

### Tests and tools

```bash
npm test                                           # 37 offline tests: layer split, guess rules, word rejection, classroom mode
npm run typecheck
npx tsx scripts/layers-report.ts kedi bisiklet     # live pipeline check, writes a contact sheet to .logs/layers (needs FAL_KEY)
```

### Configuration

All settings are environment variables; `.env.example` lists the common ones.

| Variable | Default | Purpose |
|---|---|---|
| `FAL_KEY` | empty | fal API key. Empty means mock mode. |
| `FAL_MOCK` | empty | `1` forces mock mode even with a key. |
| `PORT` | `3000` | Server port. |
| `PUBLIC_BASE_URL` | LAN address | Address encoded in the QR code. |
| `FAL_LLM_MODEL` / `FAL_LLM_UNDERLYING` | `openrouter/router` / `google/gemini-2.5-flash` | Planner, judge and hint writer. |
| `FAL_LAYER_MODEL` | `openai/gpt-image-2.6/sunburst/edit` | Draws the color-coded doodle. |
| `FAL_LAYER_FALLBACK_MODEL` | `fal-ai/flux-2/klein/9b/edit` | Fast fallback drawer. |
| `LAYER_HEDGE_MS` | `16000` | When the fallback drawer joins the race. |
| `LLM_HEDGE_MS` | `4500` | When a second planner request is sent. |
| `FAL_TTS_MODEL` | `fal-ai/minimax/speech-02-turbo` | Voice of the hint joker. |
| `DRAWING_PIPELINE` | `layers` | `additive` or `final` switch to the earlier pipelines. |

## What's next

- Serve stage images from the game server instead of uploading them to storage, and fetch the drawing inline. We measured about 3 s of avoidable transfer time per word.
- Accept synonyms and near-misspellings as correct using the same LLM judge.
- Multi-round scoreboards for party mode and teacher-made word lists for classroom mode.
- Rooms in Redis, so more than one server instance can run.

---

<div align="center">
Built in one weekend at the fal Generative Media Hackathon (e2vc · fal · Terminal Istanbul).
</div>
