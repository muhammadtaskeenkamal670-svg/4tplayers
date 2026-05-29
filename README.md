# 4Tplayers - Local Backend

This repository contains a static frontend and a simple Express backend for local development.

## Setup

1. Install dependencies:

```bash
npm install
```

2. Start the server:

```bash
npm start
```

The server serves the static files and exposes a small API under `/api/*`.

## Notes
- This backend uses a simple `db.json` file for persistence. It is intended for local development only.
- Passwords are hashed with `bcryptjs`.
- Payment processing is now integrated with Stripe Checkout in test mode.
- Add a `.env` file based on `.env.example` and set your Stripe secrets:
  - `STRIPE_SECRET_KEY`
  - `STRIPE_WEBHOOK_SECRET`
  - `BASE_URL`
- The publishable key is stored in the frontend (`app.js`) for Stripe Checkout redirection.
- `.gitignore` is configured to ignore `.env` and `node_modules/`.
- For production, replace file-based storage with a proper database and integrate a real payment provider and secure webhook handling.
