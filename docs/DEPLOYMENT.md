# ReliefMesh AI — Deployment Guide (`DEPLOYMENT.md`)

## 1. Vercel Deployment Architecture

ReliefMesh AI is engineered for seamless deployment on **Vercel** using `vercel.json`:

- **Static SPA Output:** Vite compiles the React 19 frontend and PWA service worker into `dist/`.
- **Serverless API Functions:** Every file in `api/*.ts` (`alerts.ts`, `coordinate.ts`, `facilities.ts`, `health.ts`, `orders.ts`, `regions.ts`, `route.ts`, `simulation.ts`, `state.ts`, `v1.ts`, `weather.ts`) uses the standard Node.js `(req, res)` signature and is deployed as a Vercel Serverless Function with `maxDuration: 30` seconds.
- **URL Rewrites:**
  - `/api/v1/(.*)` → `/api/v1`
  - `/api/(.*)` → `/api/$1`
  - `/(.*)` → `/index.html`

---

## 2. Step-by-Step Vercel Setup

1. Push the repository to GitHub (`https://github.com/B-JASWANTH-REDDY/ReliefMesh`).
2. In the **Vercel Dashboard**, click **Add New → Project** and import the repository.
3. Verify build settings (auto-detected from `vercel.json`):
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. Configure **Environment Variables** in Vercel Project Settings:
   - `GEMINI_API_KEY`: Your server-side Google Gemini API key.
   - `GEMINI_MODEL`: `gemini-4-hydrogen` (optional).
   - *(Optional)* If targeting an external Firebase project instead of `firebase-applet-config.json`, set `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, and `VITE_FIREBASE_DATABASE_ID`.
5. Add your Vercel production and preview domains (e.g., `your-app.vercel.app`) to **Firebase Console → Authentication → Settings → Authorized domains** so Google Sign-In popups succeed.
6. Click **Deploy**.

---

## 3. Deploying Cloud Firestore Rules & Indexes

Whenever `firestore.rules` or `firestore.indexes.json` is updated:

```bash
# 1. Lint security rules first
npm run lint:rules

# 2. Deploy rules and composite indexes to Firebase
npx firebase deploy --only firestore:rules,firestore:indexes
```

---

## 4. Rollback Procedure

- **Vercel Instant Rollback:** In the Vercel Dashboard → **Deployments**, select the last known healthy production deployment and click **Instant Rollback**.
- **Firestore Rules Rollback:** In the Firebase Console → **Firestore Database → Rules**, select the previous release timestamp from the version history panel and click **Restore**.
