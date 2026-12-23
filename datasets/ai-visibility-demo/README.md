# AI Visibility Open Demo Dataset

**Synthetic demo data only.** This dataset is generated exclusively from Ansvisor's fictional **Brewline Coffee** demo fixtures (`server/src/lib/demo/brewline.js`, `server/src/lib/demo/answer-script.js` and `server/src/lib/demo/random.js`). It contains zero customer data, zero production telemetry, and zero real company names or domains. Every brand, competitor, publisher, review site, and forum uses RFC 2606 `.example` domains.

## Contents

- `ai-visibility-demo.csv` — 120 aggregate rows covering 30 consecutive days (`2026-10-02` to `2026-10-31`) across 4 AI platforms (`chatgpt-web`, `gemini-web`, `google-aimode`, `google-aio`), aggregated over 12 synthetic prompts and 5 fictional brands (Brewline Coffee plus 4 competitors).

## How to build

Run the generator from the repository root with Node.js 20+:

```bash
node scripts/open-dataset.mjs
```

To write to a custom path instead of overwriting the checked-in CSV:

```bash
node scripts/open-dataset.mjs --output /tmp/ai-visibility-demo.csv
```

The script requires no environment variables, no database connection, and no network access.

## Determinism

The dataset uses seeded pseudorandom generation (`mulberry32` seeded with SHA-256 hashes from `server/src/lib/demo/random.js`) and a fixed calendar end date (`2026-10-31`). Running `node scripts/open-dataset.mjs` repeatedly on any machine produces byte-for-byte identical output.

## Column dictionary

| Column | Type | Description |
| --- | --- | --- |
| `date` | date (`YYYY-MM-DD`) | UTC date of the daily aggregate row. |
| `platform` | string | AI platform identifier (`chatgpt-web`, `gemini-web`, `google-aimode`, `google-aio`). |
| `brand` | string | Primary demo brand name (`Brewline Coffee`). |
| `brand_domain` | string | Primary demo brand RFC 2606 domain (`brewline.example`). |
| `prompt_count` | integer | Number of tracked synthetic prompts in the demo set (`12`). |
| `answers_count` | integer | Number of simulated answers evaluated for this date and platform (`12`). |
| `brand_mentioned_count` | integer | Number of answers mentioning Brewline Coffee. |
| `mention_rate_pct` | number | Mention rate: share of answers mentioning Brewline Coffee (`brand_mentioned_count / answers_count * 100`). This is not Ansvisor's 0–100 Visibility score, which blends mentions, citations and position. |
| `brand_mentions` | integer | Count of Brewline Coffee mentions (one per answer mentioning the brand). |
| `competitor_mentions` | integer | Total count of competitor brand mentions across the day's answers. |
| `total_brand_mentions` | integer | Sum of `brand_mentions` and `competitor_mentions`. |
| `share_of_voice_pct` | number | Brewline Coffee share of all brand mentions (`brand_mentions / total_brand_mentions * 100`). |
| `avg_brand_position` | number \| empty | Mean 1-based ranking position in answers where Brewline Coffee is mentioned; empty when `brand_mentioned_count` is `0`. |
| `sentiment_positive` | integer | Count of Brewline Coffee mentions with positive sentiment. |
| `sentiment_neutral` | integer | Count of Brewline Coffee mentions with neutral sentiment. |
| `sentiment_negative` | integer | Count of Brewline Coffee mentions with negative sentiment. |
| `citations_total` | integer | Total number of cited URLs across the day's answers (sum of the five source-class columns). |
| `citations_brand` | integer | Citations pointing to `brewline.example`. |
| `citations_competitor` | integer | Citations pointing to competitor `.example` domains. |
| `citations_editorial` | integer | Citations pointing to editorial/news publishers (`beanbulletin.example`, `roastnotes.example`, `dailybrewnews.example`). |
| `citations_review` | integer | Citations pointing to review/comparison sites (`cupcompare.example`). |
| `citations_forum` | integer | Citations pointing to forum discussions (`brewersforum.example`). |
| `northbound_mention_rate_pct` | number | Mention rate: share of answers mentioning Northbound Roasters (`northboundroasters.example`). |
| `kettle_mention_rate_pct` | number | Mention rate: share of answers mentioning Kettle & Crate (`kettleandcrate.example`). |
| `ritual_mention_rate_pct` | number | Mention rate: share of answers mentioning Morning Ritual Co. (`morningritual.example`). |
| `daybreak_mention_rate_pct` | number | Mention rate: share of answers mentioning Daybreak Beans (`daybreakbeans.example`). |

## Licence

This synthetic dataset is licensed under **Creative Commons Attribution 4.0 International (CC BY 4.0)**. You are free to share and adapt the data for any purpose with appropriate attribution to Ansvisor.
