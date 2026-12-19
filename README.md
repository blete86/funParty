# Fun Party · Marcador PWA de juegos de cartas (100 % IndexedDB)

Aplicación Web Progresiva (**PWA**) **100 % serverless** alojada en **GitHub Pages** con almacenamiento local íntegro en **IndexedDB** (`fun-party`), soporte **Multi-IA** (**Google AI Studio / Gemini, Groq, NVIDIA NIM, Claude y ChatGPT**) y **sincronización cifrada Zero-Knowledge PC ↔ Móvil** sobre **Cloudflare Worker + KV (`FUNPARTY_KV`)**.

---

## Novedades principales v2.0

- **100 % Local en IndexedDB (Cero datos personales en GitHub / Online):** Ningún jugador, partida, estadística ni clave API sale a GitHub. El script `scripts/check-secrets.mjs` audita automáticamente cada compilación.
- **PWA completa e instalable (PC, Android y iOS):** Iconos dedicados (`192x192`, `512x512` maskable y `apple-touch-icon.png`), `manifest.webmanifest` con rutas relativas para GitHub Pages y Service Worker (`public/sw.js`) con caché offline.
- **Puntuación libre a cualquier jugador en cualquier momento:** Durante una partida puedes tocar cualquier jugador arriba (o usar las flechas `◀ ▶` del teclado) para puntuarle o anotarle `0` sin esperar a que le toque el turno sugerido.
- **Enrutador Multi-IA con las 5 APIs:** Guarda simultáneamente tus claves de **Google AI Studio (Gemini)**, **Groq**, **NVIDIA NIM**, **Claude** y **ChatGPT**, detecta los modelos vivos de tu cuenta (`GET /models`) y rota automáticamente si un proveedor se satura.
- **Sincronización Cifrada PC ↔ Móvil (`Ajustes › Nube`):**
  - **Cerradura 1 (Cloudflare Edge):** Token `X-Sync-Token` validado en tiempo constante contra tu secreto `SYNC_SECRET`.
  - **Cerradura 2 (Dispositivo Local):** `PBKDF2-SHA256` (250.000 iteraciones) + `AES-256-GCM` en tu navegador. Cloudflare KV (`FUNPARTY_KV`) solo almacena texto cifrado indescifrable (con respaldo automático `_prev`) y actúa además como puente CORS para **NVIDIA NIM**.

## Desarrollo y compilación local

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # tests unitarios (motor de puntuación, voz y Multi-IA)
npm run typecheck    # verificación TypeScript estricta
npm run build        # compila la PWA estática en dist/
```

## Despliegue en GitHub Pages

1. Sube el contenido de esta carpeta a tu repositorio en GitHub.
2. En **Settings → Pages → Build and deployment → Source**, elige **GitHub Actions**.
3. Al hacer `push` a `main`, el workflow `.github/workflows/deploy.yml` compila la PWA, verifica que no existan claves y la publica en `https://<tu-usuario>.github.io/<tu-repo>/`.
