# Variables de Entorno y Troubleshooting de ContaWave

Referencia detallada complementaria para [SKILL.md](../SKILL.md).

---

## 1. Matriz de Variables de Entorno

### Backend (`backend/`)

| Variable                 | Requerida en Prod    | Default en Dev                | Dónde se lee                                                                                                                             | Notas                                                                                                      |
| :----------------------- | :------------------- | :---------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`               | Sí (`production`)    | `development`                 | `shared/infrastructure/database/database.module.ts`, `auth/infrastructure/auth.module.ts`, `shared/infrastructure/mail/email.service.ts` | Activa `migrationsRun: true`, desactiva `synchronize`, exige `JWT_SECRET` y suprime URLs de reset en logs. |
| `PORT`                   | No                   | `3001`                        | `main.ts`                                                                                                                                | El servidor hace bind en `0.0.0.0`.                                                                        |
| `JWT_SECRET`             | **Sí**               | `supersecretjwtkey1234!`      | `auth/infrastructure/auth.module.ts`, `auth/infrastructure/http/jwt.strategy.ts`                                                         | Sin esta variable en producción, NestJS lanza error al iniciar.                                            |
| `JWT_ACCESS_EXPIRES_IN`  | No                   | `15m`                         | `auth/infrastructure/auth.module.ts`                                                                                                     | TTL del access token JWT en memoria.                                                                       |
| `REFRESH_TOKEN_TTL_DAYS` | No                   | `30`                          | `auth/application/refresh-token.service.ts`, `auth/infrastructure/http/auth-cookie.helper.ts`                                            | Ventana deslizante (días) de la cookie `HttpOnly` `cw_refresh`.                                            |
| `GOOGLE_CLIENT_ID`       | Recomendada          | —                             | `auth/infrastructure/google-token-verifier.service.ts`                                                                                   | Web Application Client ID de GCP para verificar `id_token` (no requiere Client Secret).                    |
| `CORS_ORIGIN`            | **Sí** (con cookies) | `http://localhost:3000`       | `main.ts`                                                                                                                                | Origen(es) permitidos (separados por coma) para CORS estricto con `credentials: true`.                     |
| `APP_URL`                | Recomendada          | `http://localhost:3000`       | `auth/application/auth.service.ts`, `main.ts`                                                                                            | Base URL para el enlace `/reset-password?token=...` y fallback de `CORS_ORIGIN`.                           |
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

5. **Dependencias faltantes en imagen Docker de producción (`multer`, `uuid`, etc.):**
   - **Causa:** `Dockerfile` usa `npm install --legacy-peer-deps --only=production` con los `package.json` del monorepo (`root`, `shared`, `backend`/`frontend`).
   - **Solución:** Verificar que toda dependencia usada en runtime esté en `dependencies` (no `devDependencies`) del workspace correspondiente y en `overrides` del root `package.json` si hay conflictos transitivos, y regenerar `package-lock.json`.
