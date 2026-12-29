# Variables de Entorno y Troubleshooting de ContaWave

Referencia detallada complementaria para [SKILL.md](../SKILL.md).

---

## 1. Matriz de Variables de Entorno

### Backend (`backend/`)

| Variable                 | Requerida en Prod    | Default en Dev                | Dónde se lee                                                                                                                             | Notas                                                                                                      |
| :----------------------- | :------------------- | :---------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`               | Sí (`production`)    | `development`                 | `shared/infrastructure/database/database.module.ts`, `auth/infrastructure/auth.module.ts`, `shared/infrastructure/mail/email.service.ts` | Activa `migrationsRun: true`, desactiva `synchronize`, exige `JWT_SECRET` y suprime URLs de reset en logs. |
| `PORT`                   | No                   | `3001`                        | `main.ts`                                                                                                                                | El servidor hace bind en `0.0.0.0`.                                                                        |
| `JWT_SECRET`             | **Sí**               | `supersecretjwtkey1234!`      | `auth/infrastructure/auth.module.ts`, `auth/infrastructure/http/strategies/jwt.strategy.ts`                                              | Sin esta variable en producción, NestJS lanza error al iniciar.                                            |
| `JWT_ACCESS_EXPIRES_IN`  | No                   | `15m`                         | `auth/infrastructure/auth.module.ts`                                                                                                     | TTL del access token JWT en memoria.                                                                       |
| `REFRESH_TOKEN_TTL_DAYS` | No                   | `30`                          | `auth/application/services/refresh-token.service.ts`, `auth/infrastructure/http/helpers/auth-cookie.helper.ts`                           | Ventana deslizante (días) de la cookie `HttpOnly` `cw_refresh`.                                            |
| `GOOGLE_CLIENT_ID`       | Recomendada          | —                             | `auth/infrastructure/adapters/google-token-verifier.adapter.ts`                                                                          | Web Application Client ID de GCP para verificar `id_token` (no requiere Client Secret).                    |
| `CORS_ORIGIN`            | **Sí** (con cookies) | `http://localhost:3000`       | `main.ts`                                                                                                                                | Origen(es) permitidos (separados por coma) para CORS estricto con `credentials: true`.                     |
| `APP_URL`                | Recomendada          | `http://localhost:3000`       | `auth/application/services/auth.service.ts`, `main.ts`                                                                                   | Base URL para el enlace `/reset-password?token=...` y fallback de `CORS_ORIGIN`.                           |
| `DATABASE_URL`           | Opcional\*           | —                             | `shared/infrastructure/database/database.module.ts`                                                                                      | Alternativa a host/port/user/pass/name. Si incluye `sslmode=require`, habilita SSL automáticamente.        |
| `DATABASE_SSL`           | Opcional             | `false`                       | `shared/infrastructure/database/database.module.ts`                                                                                      | Si es `'true'`, configura `ssl: { rejectUnauthorized: false }`.                                            |
| `DATABASE_HOST`          | Sí\*                 | `localhost` (`db` en Compose) | `shared/infrastructure/database/database.module.ts`, `shared/infrastructure/database/data-source.ts`                                     | Necesaria para TypeORM CLI (`data-source.ts`), que no lee `DATABASE_URL`.                                  |
| `DATABASE_PORT`          | Sí\*                 | `5432`                        | `shared/infrastructure/database/database.module.ts`, `shared/infrastructure/database/data-source.ts`                                     | En host con Compose customizado, usar el valor de `POSTGRES_PORT`.                                         |
| `DATABASE_USER`          | Sí\*                 | `postgres`                    | `shared/infrastructure/database/database.module.ts`, `shared/infrastructure/database/data-source.ts`                                     | Usuario PostgreSQL.                                                                                        |
| `DATABASE_PASSWORD`      | Sí\*                 | `postgres_password`           | `shared/infrastructure/database/database.module.ts`, `shared/infrastructure/database/data-source.ts`                                     | Contraseña PostgreSQL.                                                                                     |
| `DATABASE_NAME`          | Sí\*                 | `sistema_contable`            | `shared/infrastructure/database/database.module.ts`, `shared/infrastructure/database/data-source.ts`                                     | Base de datos objetivo.                                                                                    |

_\* En producción se requiere `DATABASE_URL` o el conjunto completo `DATABASE_HOST/PORT/USER/PASSWORD/NAME`._

### Frontend (`frontend/`)

| Variable                       | Momento                        | Default                     | Dónde se lee                                          | Notas                                                                            |
| :----------------------------- | :----------------------------- | :-------------------------- | :---------------------------------------------------- | :------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_API_URL`          | **Build time** (y runtime dev) | `http://localhost:3001/api` | `frontend/src/services/api.ts`, `frontend/Dockerfile` | Debe pasarse como `--build-arg` al construir `frontend/Dockerfile`.              |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | **Build time** (y runtime dev) | —                           | `GoogleSignInButton.tsx`, `frontend/Dockerfile`       | Web Application Client ID de GCP; debe pasarse como `--build-arg` en producción. |
| `PORT`                         | Runtime                        | `3000`                      | `frontend/Dockerfile`, `frontend/package.json`        | `frontend/package.json` fija `-p 3000` en `dev` y `start`.                       |
| `NEXT_DIST_DIR`                | Build/Runtime                  | `.next`                     | `frontend/next.config.js`                             | Permite aislar directorios `.next` si hace falta.                                |
| `NEXT_ALLOWED_DEV_ORIGINS`     | Runtime (dev)                  | —                           | `frontend/next.config.js`                             | Lista separada por comas de orígenes LAN permitidos en `next dev`.               |

### Docker Compose (`docker-compose.yml` raíz)

| Variable        | Default | Uso                                                                                                                        |
| :-------------- | :------ | :------------------------------------------------------------------------------------------------------------------------- |
| `FRONTEND_PORT` | `3000`  | Puerto expuesto en host y usado en `NEXT_PUBLIC_API_URL` dentro de Compose (`http://localhost:${BACKEND_PORT:-3001}/api`). |
| `BACKEND_PORT`  | `3001`  | Puerto expuesto en host para la API.                                                                                       |
| `POSTGRES_PORT` | `5432`  | Puerto expuesto en host para PostgreSQL.                                                                                   |

---

## 2. Problemas Frecuentes y Soluciones

1. **Error de tipos o módulo faltante en `frontend` tras editar `shared/`:**
   - **Causa:** `frontend` en Docker Compose solo compila `@sistema-contable/shared` al iniciar el contenedor.
   - **Solución:** `docker compose restart frontend` (o en local `npm run shared:build`).

2. **`docker compose up -d --build frontend` no aplica cambios de `command:` o caché:**
   - **Causa:** `Dockerfile.dev` solo copia manifiestos (`package.json`, `tsconfig.json`), por lo que la imagen no cambia si solo editaste código.
   - **Solución:** `docker compose restart frontend` o `docker compose up -d --force-recreate frontend`.

3. **El frontend en producción apunta a `http://localhost:3001/api`:**
   - **Causa:** `NEXT_PUBLIC_API_URL` se pasó solo como variable de entorno en runtime y no como `--build-arg` en `docker build` (o antes de `npm run build --workspace=frontend`).
   - **Solución:** Reconstruir la imagen con `--build-arg NEXT_PUBLIC_API_URL=https://tu-api/api`.

4. **`migration:generate` o `migration:run` falla por conexión si usas `DATABASE_URL` o Docker:**
   - **Causa:** `backend/src/shared/infrastructure/database/data-source.ts` ignora `DATABASE_URL` y usa `DATABASE_HOST` (`localhost` por defecto).
   - **Solución:** Exporta `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USER`, `DATABASE_PASSWORD`, `DATABASE_NAME` (o créalos en `backend/.env`), o ejecuta dentro del contenedor: `docker compose exec backend npm run migration:run`.

5. **Dependencias faltantes en imagen Docker de producción:**
   - **Causa:** `Dockerfile` usa `npm ci --omit=dev` con los `package.json` del monorepo (`root`, `shared`, `backend`/`frontend`).
   - **Solución:** Verificar que toda dependencia usada en runtime esté en `dependencies` (no `devDependencies`) del workspace correspondiente y regenerar `package-lock.json` con `npm install` limpio (prohibido usar `overrides` o `--legacy-peer-deps`).

6. **NestJS 12 falla al arrancar en monorepo (`No driver (HTTP) has been selected`):**
   - **Causa:** `@nestjs/core` puede quedar hoisted en `node_modules/` raíz mientras `@nestjs/platform-express` queda anidado en `backend/node_modules/`, impidiendo que `loadAdapter()` lo resuelva vía `import()` dinámico.
   - **Solución:** Pasar `new ExpressAdapter()` explícitamente en `backend/src/main.ts` (`NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter())`) y fijar `app.set('query parser', 'extended')` para compatibilidad de `periodIds[]` en Express 5.

7. **Jest 30 falla en `backend` con `Must use import to load ES Module: .../@nestjs/common/index.js`:**
   - **Causa:** NestJS 12 publica ESM (`"type": "module"`).
   - **Solución:** Ejecutar Jest en `backend` con `node --experimental-vm-modules ../node_modules/jest/bin/jest.js` (ya configurado en `backend/package.json`) y limitar `transform` de `ts-jest` a `'^.+\\.ts$'`.

8. **Errores de TypeScript 6.0 con módulos CommonJS (`TS2349` / `Cannot redefine property` en `jest.spyOn`):**
   - **Causa:** TypeScript 6.0 activa `esModuleInterop: true` por defecto y congela namespace imports (`import * as ...`).
   - **Solución:** Usar default imports (`import bcrypt from 'bcrypt'`, `import cookieParser from 'cookie-parser'`, `import request from 'supertest'`). En `tsconfig.json`, declarar `types` explícitamente y definir `rootDir` para `ts-jest`.

9. **Tests de `frontend` en Happy DOM fallan con `jest.spyOn(window, 'confirm' | 'alert' | 'print')`:**
   - **Causa:** `@happy-dom/jest-environment` no define `window.confirm`, `window.alert` ni `window.print` por defecto.
   - **Solución:** Asignar mocks directamente (`window.confirm = jest.fn()`) o con `Object.defineProperty(window, ...)` en lugar de `jest.spyOn`.

10. **`next dev` / `next build` ensucia `frontend/next-env.d.ts` o `frontend/AGENTS.md`:**
    - **Causa:** Next.js 16.5 reescribe comillas/rutas en `frontend/next-env.d.ts` y `next dev` agrega el bloque `nextjs-agent-upgrade` en `frontend/AGENTS.md`.
    - **Solución:** Revertir `frontend/next-env.d.ts` (y `frontend/AGENTS.md` si no se pidió) antes de commitear y verificar con `npm run check:guardrails`.
