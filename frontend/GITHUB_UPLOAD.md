# Upload ZeroHand frontend to GitHub

This folder is a standalone React + TypeScript + Vite frontend. `node_modules/` and `dist/` are intentionally ignored.

## Option 1: Push from your computer

Create a new empty repository on GitHub named `zero-hand-frontend`. Do not initialize it with a README.

```bash
cd "C:\Users\theja\Documents\Default Project"
git init
git add .
git commit -m "Build ZeroHand emergency handover frontend"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/zero-hand-frontend.git
git push -u origin main
```

Replace `YOUR_USERNAME` with your GitHub username.

## Option 2: Upload with GitHub web UI

1. Extract `zero-hand-frontend.zip`.
2. Create a new GitHub repository.
3. Click **uploading an existing file**.
4. Drag in every extracted file and folder except `node_modules/`, `dist/`, and `.env`.
5. Commit.

## Run locally

```bash
npm install
npm run dev
```

No API keys are needed. Copy `.env.example` to `.env` only if you want optional LLM refinement.

## Build

```bash
npm run build
```

The production output is written to `dist/`.

## Optional GitHub Pages

If you deploy this repo with GitHub Pages, set the Vite base path in `vite.config.ts`:

```ts
export default defineConfig({
  base: '/zero-hand-frontend/',
  plugins: [react()],
})
```

Then run `npm run build` and publish the `dist/` folder. For a user/organization page at `username.github.io`, use `base: '/'` instead.
