# Langos AI — Backend API (`LangoAiBackend`)

[![License](https://img.shields.io/badge/License-Source%20Available%20(Non--Commercial)-orange.svg)](./LICENSE)
[![Commercial License](https://img.shields.io/badge/Production%20Rights-Commercial%20License%20Required-red.svg)](./LICENSE)
[![Express](https://img.shields.io/badge/Express-5-black.svg)](https://expressjs.com)

REST API and AI orchestration backend for **Langos AI** — handling AI tutoring, lesson generation, spaced repetition (SRS), speech-to-text/text-to-speech, user progression, and Razorpay + PayPal subscription billing.

Pairs with the frontend repository: **[LangoAiWeb](https://github.com/ihazratummar/LangoAiWeb)**.

> [!IMPORTANT]
> **Copyright & Commercial Licensing Notice**
>
> Copyright © 2025–2026 **Hazrat Ummar Shaikh**. All Rights Reserved.
>
> - **Personal / Educational / Non-Commercial Use:** Permitted **only with visible credit** to **Hazrat Ummar Shaikh** (https://github.com/ihazratummar).
> - **Production / Commercial Use:** Requires purchasing a commercial/production license from the author. See [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE).

---

## Tech Stack

- **Runtime & Framework:** Node.js, Express `5`, TypeScript
- **Database:** MongoDB via Mongoose `9`
- **Authentication:** Clerk (`@clerk/clerk-sdk-node`, `@clerk/express`) + `x-api-key` origin middleware
- **AI & Voice:** OpenAI (`gpt-4o`, Whisper STT, `tts-1-hd`) + optional ElevenLabs (`eleven_multilingual_v2`) with automatic OpenAI TTS fallback
- **Billing & Geo-Pricing:** Razorpay, PayPal REST API, `geoip-lite`
- **Security & Docs:** Helmet, CORS, `express-rate-limit`, Sentry (`@sentry/node`), Scalar OpenAPI (`/api/docs`)

---

## API Endpoints Summary

Interactive OpenAPI documentation is served at **`GET /api/docs`** (and raw spec at **`GET /api/docs/json`**).

| Prefix | Purpose |
| :--- | :--- |
| `/health` | Service health check and uptime |
| `/api/user` | Stats, leaderboard, profile updates, daily token claim, ad reward, referrals, account deletion |
| `/api/chat` | AI tutor conversations (`LEARN`, `PRACTICE`, `CHAT`), history, delete |
| `/api/lessons` | AI lesson generation, listing, retrieval, completion, deletion |
| `/api/syllabus` | Structured curriculum retrieval |
| `/api/vocabulary` | Vocabulary list, due SRS reviews, and review grading |
| `/api/alphabet` | Script character list, details, and completion |
| `/api/voice` | Audio upload & speech-to-text transcription |
| `/api/audio` | Neural text-to-speech synthesis |
| `/api/payment` | Geo-aware pricing, Razorpay & PayPal checkout/webhooks, subscription management |

---

## Getting Started

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy the example file and fill in your credentials:

```bash
cp .env.example .env
```

Key variables in `.env` (see [`.env.example`](./.env.example) for the complete documented list):

| Variable | Required | Description |
| :--- | :---: | :--- |
| `PORT` | No | Server port (defaults to `5001`) |
| `MONGO_URI` | Yes | MongoDB connection string |
| `DB_NAME` | No | Database name (defaults to `langos_dev` / `langos_prod` by `NODE_ENV`) |
| `API_SECRET_KEY` | Yes | Shared secret validating `x-api-key` from the frontend |
| `APP_URL` | Yes | Frontend URL (used for CORS & PayPal metadata) |
| `ALLOWED_ORIGINS` | Yes | Comma-separated allowed CORS origins |
| `OPENAI_API_KEY` | Yes | OpenAI key for chat, lessons, Whisper STT, and TTS |
| `ELEVENLABS_API_KEY` | No | Optional ElevenLabs key(s) for voice synthesis |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Yes | Clerk publishable key |
| `CLERK_SECRET_KEY` | Yes | Clerk secret key |
| `RAZORPAY_*` / `PAYPAL_*` | No | Required only if enabling subscription billing |
| `SENTRY_DSN` | No | Optional Sentry error tracking DSN |

### 3. Run Locally

```bash
npm run dev
```

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Run server in watch mode via `tsx` |
| `npm run build` | Compile TypeScript (`tsc`) into `dist/` |
| `npm start` | Run compiled production build (`node dist/index.js`) |
| `npm run swagger` | Regenerate `src/docs/swagger_output.json` |

---

## Attribution & License

Any developer using, studying, or adapting this code for non-commercial or educational purposes **must** retain all copyright headers, [`LICENSE`](./LICENSE), and [`NOTICE`](./NOTICE), and include visible attribution:

> Built with **Langos AI** by **Hazrat Ummar Shaikh** (https://github.com/ihazratummar)

Production deployment or commercial usage requires purchasing rights from **Hazrat Ummar Shaikh** ([github.com/ihazratummar](https://github.com/ihazratummar)).
