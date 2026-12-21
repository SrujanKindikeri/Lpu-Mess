# Mess Meal Coupon

A mobile-first, Vercel-ready web application for displaying student mess meal coupons and approval tickets.

## Project Structure

- `index.html` — Main HTML entry point preserving the existing Mess Meal Coupon UI.
- `src/styles/main.css` — Preserved styles, layout, gradient cards, maroon approval frame, and continuous `ACCEPTED` animation.
- `src/scripts/app.js` — Meal ticket navigation, live local date/time updates, visibility/refresh handling, and browser history support.
- `src/services/mealVerification.js` — Verification service layer prepared for future backend API integration.
- `public/assets/student-avatar.jpg` — Extracted student profile image for CDN caching.
- `vercel.json` — Vercel build, SPA fallback routing, asset caching, and security headers configuration.

## Local Development

```bash
npm install
npm run dev
```

## Production Build

```bash
npm run build
npm run preview
```

The production build outputs static assets to `dist/`.

## Security & Backend Integration

Currently, when `VITE_API_BASE_URL` is unset, `src/services/mealVerification.js` generates a **demo-only** 8-digit verification code on the frontend. A frontend-generated code is **not** genuine meal authorization.

To connect a real backend:
1. Set `VITE_API_BASE_URL` in your Vercel project environment variables (see `.env.example`).
2. Implement the backend endpoints expected by `src/services/mealVerification.js`:
   - `POST /api/meals/redeem` — Server-side meal window validation, duplicate redemption prevention, and server-generated verification code.
   - `GET /api/meals/status` — API-based approval status lookup.

## Deploying to Vercel

### Option 1: Vercel CLI
```bash
npm i -g vercel
vercel
vercel --prod
```

### Option 2: Vercel Dashboard (Git)
1. Push this repository to GitHub, GitLab, or Bitbucket.
2. Import the repository in the Vercel Dashboard.
3. Confirm the detected settings (also defined in `vercel.json`):
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. Click **Deploy**.
