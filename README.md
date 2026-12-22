# Mess Meal Coupon

A mobile-first, Vercel-ready web application for displaying student mess meal coupons with an intermediate camera QR scanner and server-side validation integration.

## User Flow

1. **Meal Selection (`#menuScreen`)**: Student selects **Breakfast**, **Lunch**, or **Dinner**.
2. **QR Scanner (`#scannerScreen`)**: Opens the rear-facing camera QR scanner (with flashlight/torch toggle where supported, permission/error handling, and Back navigation).
3. **Server-Side QR Validation**: Sends `{ studentId, meal, qrPayload, scannedAt }` to `POST /api/meals/validate-qr`. Invalid, expired, or already-redeemed QR codes are rejected with an error message on the scanner screen.
4. **Meal Approval Slip (`#receiptScreen`)**: Opens only after server-side approval, displaying the selected meal, student details, dark green `#002B04` approval frame, `ACCEPTED` animation, live local date & time (without seconds), and server-generated verification code.

## Project Structure

- `index.html` — Main HTML entry point with Meal Selection, QR Scanner, and Meal Approval Slip screens.
- `src/styles/main.css` — Preserved UI styles, `#002B04` approval frame, `ACCEPTED` animation, and QR scanner overlay styles.
- `src/scripts/app.js` — Screen navigation, live local date/time updates, visibility/refresh handling, and browser history support.
- `src/scripts/qrScanner.js` — `getUserMedia` camera controller, rear camera selection, torch toggle, `jsqr` frame decoding, and track cleanup.
- `src/services/mealVerification.js` — Backend API client (`POST /api/meals/validate-qr`, `GET /api/meals/status`) enforcing server-side validation.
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

- Camera access requires a secure HTTPS context (provided automatically by Vercel production hosting, and `localhost` for local testing).
- The frontend **never** approves a meal merely because a QR code was detected, and **never** generates client-side authorization codes.
- Configure `VITE_API_BASE_URL` in your Vercel project environment variables (see `.env.example`) to point to your backend API:
  - `POST /api/meals/validate-qr` — Validates `{ studentId, meal, qrPayload, scannedAt }`, prevents duplicate meal redemption, and returns `{ approved: true, code: "<server-code>", status: "APPROVED" }` or `{ approved: false, message: "..." }`.
  - `GET /api/meals/status` — Queries server-side approval status for `{ studentId, meal, code }`.

## Deploying to Vercel

1. Push this repository to GitHub, GitLab, or Bitbucket.
2. Import the repository in the Vercel Dashboard (`vercel.json` configures Vite, `npm run build`, and `dist/`).
3. Set `VITE_API_BASE_URL` in Vercel Project Settings → Environment Variables.
4. Deploy over HTTPS.
