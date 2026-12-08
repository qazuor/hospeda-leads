# Hospeda CRM seller videos

Training videos for sellers. Playwright drives the real CRM against a disposable demo database and records CDP screencast frames plus an edit log (captions, framed regions, touches, page changes). Remotion builds the video from that log: phone frame, one continuous eased camera, a finger that travels to every touch, captions, cover and closing card.

- Production rules (validated by the owner): `REGLAS.md`.
- Scripts, one per video: `guiones/`.
- Overall plan and story: `../docs/plan-videos-vendedores.md`.

Raw captures and renders live outside the repository under `$HOSPEDA_MARKETING_ASSETS_DIR/video-lab/crm/` (default root `/home/qazuor/projects/WEBS/marketing`). Edit-ready frames and props go to `video-lab/public/crm/<video>/`.

## Layout

- `record/lib/take.ts`: recording helpers. `start`, `say(text, region)`, `look`, `tap`, `type`, `go(via, ready)`, `clear`, `hold`, `close`. Each logs what the edit needs.
- `config/videos.ts`: the catalog (id, device, chapter, title, closing sentence). `config/device.ts`: phone and desktop profiles.
- `record/record-vNN.mts` (and `vNNm` for phone versions): one recording script per video, written from `guiones/vNN.md`.
- `src/edit/timeline.ts`: pure timing logic (camera plan, finger, captions, page fades). Covered by `timeline.spec.ts`, which runs in the repo's `npm test`.
- `src/edit/*.tsx`: phone and browser frames, tutorial screen (finger on the phone, cursor on desktop), cover and closing card.
- `demo/seed.ts <checkpoint>`: demo data at a story checkpoint (`0`, `9`). It refuses any database other than local `crm_video` on port 5492.

## Local setup

Use an already migrated, disposable PostgreSQL database named `crm_video` on port `5492`; the pipeline never starts services. Run the built CRM against it (`npm run build && npm start` at the repo root with `PORT` and `DATABASE_URL` exported, `BREVO_API_KEY` empty). Takes that send an email (video 7 on) need Brevo simulated instead: start the server with `BREVO_API_KEY=video-demo-fake-key NODE_OPTIONS="--import <absolute path>/videos/demo/brevo-mock.mjs"`. The preload refuses any database but `crm_video` and answers Brevo's send endpoint locally; without it the fake key is rejected and nothing is sent. Export in your shell, never in a file in this folder:

- `DATABASE_URL`: local connection URL to `crm_video`.
- `CRM_VIDEO_DATABASE=1`: explicit opt-in required by the seed.
- `JWT_SECRET`: the same secret the local CRM uses, to sign the demo session.
- `CRM_URL`: local CRM origin, e.g. `http://localhost:3101`; recording refuses other hosts.
- `CRM_VIDEO_SEED` (video 9 only): path to the output of `npm run seed -- 7`. The take reads Sofía's script token and the text she sent in video 7 from it, and runs the user script the CRM serves on a simulated WhatsApp Web (`demo/whatsapp-web.ts`).
- `CRM_VIDEO_SEED` also feeds video 13: the output of `npm run seed -- 12`, from which the take reads Martín's (admin) session cookie to switch users.
- `CRM_VIDEO_R2_DIR` (checkpoint 13, video 14): folder for the demo material files. Serve it with `node videos/demo/r2-stub.mjs` (port `CRM_VIDEO_R2_PORT`, default 3109) and start the CRM with fake `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` and `R2_ENDPOINT=http://127.0.0.1:3109`, so files preview and download without a real bucket. Also start it with `PUBLIC_APP_URL=https://crm.hospeda.com.ar`, so the material link inside the email reads like the real one (the take never opens it).
- `HOSPEDA_EARNINGS_START_DATE` (checkpoint 14, video 15): set it (for example `2026-01-01`) for both the seed and the CRM. Without it the seed files no earnings and «Mis ganancias» says real earnings are not on yet. The seed processes Laura's two payments with its own clock moved to each credit day, so the CRM's ledger files «pago 1» and «pago 2» in their months instead of today with «Retroactivo».

```bash
cd videos
npm install
npm run -s seed -- 0 > /tmp/seed.json
export CRM_VIDEO_COOKIE="$(jq -r .cookie /tmp/seed.json)"
npm run record:v01
npm run check:motion -- "$HOSPEDA_MARKETING_ASSETS_DIR/video-lab/public/crm/v01/remotion-props.json"
npm run render -- V01         # --preview writes v01-preview.mp4; --frames=0-300 renders a range
```

The seed is destructive only for rows with the fixed demo identities and names. Never point it at production or valuable data. Recording blocks outbound WhatsApp, Instagram and Brevo calls.

Before sending a render, follow the checklist at the end of `REGLAS.md`.
