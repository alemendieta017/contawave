---
name: contawave-deployment
description: >-
  Runbook completo para desplegar ContaWave en desarrollo y producción, gestionar
  contenedores Docker, configurar variables de entorno, ejecutar/generar migraciones
  TypeORM y sembrar escenarios de base de datos. Activar siempre que una tarea
  implique levantar el entorno, modificar Dockerfiles/docker-compose, tocar
  variables de entorno, crear o correr migraciones TypeORM, ejecutar seeds/db:reset
  o preparar despliegues a producción.
---

# ContaWave Deployment, Migrations & Seeding

Guía operativa del monorepo **ContaWave** (`shared/`, `backend/`, `frontend/`).

> [!CAUTION]
> **Nunca ejecutes `db:seed`, `db:reset` ni `db:drop` contra producción.** `run-seeder.ts` ejecuta `TRUNCATE TABLE ... RESTART IDENTITY CASCADE` sobre todas las tablas antes de sembrar.

---

## 1. Arquitectura de Despliegue del Monorepo

- **Workspaces npm:** `shared` (`@sistema-contable/shared`), `backend` (`@sistema-contable/backend`), `frontend` (`@sistema-contable/frontend`).
- **Node.js:** Los Dockerfiles usan `node:24-alpine` (mínimo v18+ en local).
- **Dependencia crítica de build:** `@sistema-contable/shared` debe compilarse **antes** de construir o iniciar `backend` y `frontend` (`npm run shared:build`).

---

## 2. Entorno de Desarrollo

### Opción A: Full Stack con Docker Compose (Recomendado)

`docker-compose.yml` levanta `db` (`postgres:16-alpine`), `backend` (`backend/Dockerfile.dev`) y `frontend` (`frontend/Dockerfile.dev`) con bind-mount `.:/app`.

- **Puertos por defecto:** Frontend `3000`, Backend `3001`, PostgreSQL `5432`.
- **Levantar stack completo:**
  ```bash
  docker compose up -d
  ```
- **Puertos personalizados** (vía CLI o `.env` en la raíz):
  ```bash
  FRONTEND_PORT=4000 BACKEND_PORT=4001 POSTGRES_PORT=5433 docker compose up -d
  ```
  O con archivo de entorno alternativo:
  ```bash
  docker compose --env-file .env.custom up -d
  ```

#### Ciclo de vida en Docker Dev (`--build` vs `restart` vs `--force-recreate`)

En desarrollo, `Dockerfile.dev` solo instala dependencias; el código vive montado en `.:/app`:

- **Cambios en `backend/`:** Watch automático (`nest start --watch`).
- **Cambios en `frontend/`:** Hot reload (`next dev`). Si el file watcher se traba o editas `frontend/next.config.js`:
  ```bash
  docker compose restart frontend
  ```
- **Cambios en `shared/`:** `backend` corre `watch` de `shared` en segundo plano, pero `frontend` solo compila `shared` **una vez al arrancar**. Reinicia `frontend` tras modificar `shared/`:
  ```bash
  docker compose restart frontend
  ```
- **Cambios en `package.json` o `Dockerfile.dev`:** Aquí sí cambia la imagen:
  ```bash
  docker compose up -d --build
  ```
  _(Nota: `--build` sin cambios en manifiestos sale `CACHED` y **no reinicia** el contenedor; usa `restart` o `docker compose up -d --force-recreate <servicio>` para recrearlo)._

### Opción B: Procesos Locales (Solo DB en Docker)

```bash
docker compose up -d db
npm install --legacy-peer-deps
npm run shared:build
npm run backend:dev    # En terminal 1 (puerto 3001)
npm run frontend:dev   # En terminal 2 (puerto 3000)
```

---

## 3. Entorno de Producción

### Opción A: Imágenes Docker Multi-Stage

**Importante:** El contexto de build de ambos `Dockerfile` **debe ser la raíz del monorepo (`.`)**, no la subcarpeta del servicio.

1. **Backend (`backend/Dockerfile`):**
   ```bash
   docker build -f backend/Dockerfile -t contawave-backend .
   ```
   - Compila `shared` y `backend`, instala solo `--only=production` y ejecuta `npm run start:prod` (`node dist/main`) en `0.0.0.0:${PORT:-3001}`.
2. **Frontend (`frontend/Dockerfile`):**
   ```bash
   docker build \
     -f frontend/Dockerfile \
     --build-arg NEXT_PUBLIC_API_URL=https://api.tudominio.com/api \
     --build-arg NEXT_PUBLIC_GOOGLE_CLIENT_ID=<google-client-id>.apps.googleusercontent.com \
     -t contawave-frontend .
   ```
   - **Crítico:** `NEXT_PUBLIC_API_URL` y `NEXT_PUBLIC_GOOGLE_CLIENT_ID` se incrustan en tiempo de **build** (`next build`). Pasarlas solo en runtime al contenedor no actualiza el bundle del cliente.

### Opción B: Build y Ejecución Directa (Node.js)

```bash
npm install --legacy-peer-deps
npm run build   # Ejecuta shared:build -> backend build -> frontend build
NODE_ENV=production JWT_SECRET="<secreto-seguro>" npm run start:prod --workspace=backend
NODE_ENV=production npm run start --workspace=frontend
```

### Checklist Obligatorio de Producción

Al desplegar con `NODE_ENV=production` (`backend/src/auth/infrastructure/auth.module.ts`, `backend/src/shared/infrastructure/database/database.module.ts`, `backend/src/shared/infrastructure/mail/email.service.ts`):

1. **`JWT_SECRET` es obligatorio:** Si falta en `NODE_ENV=production`, el backend falla al arrancar.
2. **Conexión DB:** Definir `DATABASE_URL` (soporta `sslmode=require`) o las variables discretas `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USER`, `DATABASE_PASSWORD`, `DATABASE_NAME` (+ `DATABASE_SSL=true` si aplica).
3. **Migraciones automáticas:** En producción `DatabaseModule` fija `synchronize: false` y `migrationsRun: true`, ejecutando automáticamente las migraciones compiladas en `dist/shared/infrastructure/database/migrations/*.js` al iniciar.
4. **`APP_URL` y `CORS_ORIGIN`:** Configurar con la URL pública del frontend (ej. `https://app.contawave.com`, o lista separada por comas en `CORS_ORIGIN`) para CORS con `credentials: true` (cookies `HttpOnly`) y enlaces de recuperación de contraseña (default: `http://localhost:3000`).
5. **`GOOGLE_CLIENT_ID` y `NEXT_PUBLIC_GOOGLE_CLIENT_ID`:** Configurar el Web Application Client ID de Google Cloud (sin Client Secret) tanto en runtime del backend como en `--build-arg` del frontend.
6. **Email Service:** `ConsoleEmailService` suprime enlaces sensibles en logs cuando `NODE_ENV=production`; si necesitas envío real de correos, implementa `EmailPort` y registra un adaptador SMTP/transaccional en `AuthModule`.
7. **Monedas iniciales:** `CurrenciesModule.onApplicationBootstrap()` siembra automáticamente `PYG`, `USD`, `ARS`, `BRL`, `EUR` y `MXN` si faltan.

Consulta la tabla completa de variables y troubleshooting en [env-and-troubleshooting.md](./references/env-and-troubleshooting.md).

---

## 4. Migraciones TypeORM

Scripts definidos en `backend/package.json` usando `backend/src/shared/infrastructure/database/data-source.ts` (que descubre automáticamente todas las `@Entity` en `backend/src/<contexto>/infrastructure/persistence/entities/*.entity.{js,ts}`):

- **Generar migración tras modificar entidades (`@Entity`):**
  ```bash
  npm run migration:generate --workspace=backend
  ```
  _(Genera `backend/src/shared/infrastructure/database/migrations/<timestamp>-SchemaUpdate.ts`. Renombra el archivo de forma descriptiva si corresponde y verifica que implemente `up` y `down` reversibles)._
- **Crear migración vacía manualmente:**
  ```bash
  npm run typeorm --workspace=backend -- migration:create src/shared/infrastructure/database/migrations/NombreDescriptivo
  ```
- **Ejecutar migraciones pendientes:**
  ```bash
  npm run migration:run --workspace=backend
  ```
- **Revertir la última migración:**
  ```bash
  npm run migration:revert --workspace=backend
  ```
- **Ver estado de migraciones:**
  ```bash
  npm run typeorm --workspace=backend -- migration:show
  ```

> [!NOTE]
> `data-source.ts` lee `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USER`, `DATABASE_PASSWORD` y `DATABASE_NAME` (vía `dotenv` desde `backend/.env` si ejecutas con `--workspace=backend`), **no** lee `DATABASE_URL`. Si corres migraciones dentro del contenedor Docker de desarrollo, usa `docker compose exec backend npm run migration:run`.

---

## 5. Seeds y Escenarios de Base de Datos

El seeder (`backend/src/shared/infrastructure/database/seeds/run-seeder.ts`) limpia las tablas (`TRUNCATE ... CASCADE`) y ejecuta uno de los **2 escenarios vigentes**:

| Escenario                     | Comando (desde raíz)                                     | Qué siembra                                                                                                                                                                                                                                                                    |
| :---------------------------- | :------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`default`** _(por defecto)_ | `npm run db:seed --workspace=backend`                    | Monedas `PYG` y `USD`, usuario de pruebas, plan de cuentas completo (12 cuentas incluyendo `Capital` con `systemRole: 'CAPITAL'`), 24 períodos mensuales (`2026-01` a `2027-12`) con presupuestos 1:1 en los 4 cuadrantes y 7 transacciones balanceadas con saldos propagados. |
| **`base`**                    | `npm run db:seed --workspace=backend -- --scenario=base` | Solo monedas (`PYG` y `USD`) y usuario de pruebas. Plan de cuentas y períodos vacíos para probar flujos desde cero.                                                                                                                                                            |

_(Nota: El antiguo escenario `closed-year` documentado históricamente en `README.md` ya no existe tras la eliminación de años fiscales)._

- **Credenciales creadas por ambos escenarios:** `test@sistema.com` / `password123`.
- **Reset completo rápido (dev):**
  ```bash
  npm run db:reset --workspace=backend
  ```
  _(Ejecuta `db:drop && db:sync && db:seed` usando `schema:sync` + escenario `default`)._
- **Validar ruta real de migraciones + seed (recomendado tras crear una migración):**
  ```bash
  npm run db:drop --workspace=backend && npm run migration:run --workspace=backend && npm run db:seed --workspace=backend
  ```

---

## 6. Verificación Post-Despliegue / Post-Cambio

1. **Validación estática y tests del monorepo:**
   ```bash
   npm run validate
   ```
2. **Salud de migraciones y seeds (si hubo cambios de esquema):**
   ```bash
   npm run db:drop --workspace=backend && npm run migration:run --workspace=backend && npm run db:reset --workspace=backend
   ```
3. **Verificación HTTP rápida (dev):**
   - Frontend responde en `http://localhost:${FRONTEND_PORT:-3000}`
   - Backend escucha en `http://0.0.0.0:${BACKEND_PORT:-3001}` (`docker compose ps` y `docker compose logs -f backend frontend`).
