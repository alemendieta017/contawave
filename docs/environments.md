# Ambientes de Despliegue — ContaWave (Dokploy + Cloudflare)

Documentación oficial de los ambientes desplegados en la nube para **ContaWave** (`alemendieta017/contawave`), aprovisionados en **Dokploy** y expuestos mediante **Cloudflare**.

> [!IMPORTANT]
> Este documento **no almacena secretos** (`JWT_SECRET`, `DATABASE_PASSWORD`, `DATABASE_URL`). Todos los secretos residen exclusivamente en las variables de entorno de cada servicio dentro de Dokploy.

---

## 1. Resumen de Ambientes

| Ambiente        | Rama Git  | Auto-Deploy | Frontend                                              | Backend API                         | Base de Datos (Interna)                 |
| :-------------- | :-------- | :---------- | :---------------------------------------------------- | :---------------------------------- | :-------------------------------------- |
| **Production**  | `master`  | On Push     | `https://contawave.com` (`https://www.contawave.com`) | `https://api.contawave.com/api`     | `contawave_prod` (`postgres:16-alpine`) |
| **Development** | `develop` | On Push     | `https://dev.contawave.com`                           | `https://api-dev.contawave.com/api` | `contawave_dev` (`postgres:16-alpine`)  |

- **Servidor / VPS (Dokploy + Traefik):** `149.202.56.136`
- **Panel Dokploy:** `https://console.jerokysoft.site`
- **Proyecto Dokploy:** `Contawave` (`HBJnTng1VXbjGcQkJ0MTi`)
- **Repositorio GitHub conectado:** `alemendieta017/contawave` (GitHub App `Dokploy-2026-05-21-gfv0cn`)
- **Zona Cloudflare:** `contawave.com` (Plan Free, Zone ID `d7868ab8c45b0039112ac740c04877d7`)

---

## 2. Configuración DNS y SSL/TLS en Cloudflare

Todos los registros apuntan al servidor Traefik/Dokploy (`149.202.56.136`) con el proxy de Cloudflare activado (**Proxied** / nube naranja):

| Tipo | Nombre    | Destino          | Proxy     | TTL    | Uso                     |
| :--- | :-------- | :--------------- | :-------- | :----- | :---------------------- |
| `A`  | `@`       | `149.202.56.136` | `Proxied` | `Auto` | Frontend producción     |
| `A`  | `www`     | `149.202.56.136` | `Proxied` | `Auto` | Frontend producción www |
| `A`  | `api`     | `149.202.56.136` | `Proxied` | `Auto` | Backend API producción  |
| `A`  | `dev`     | `149.202.56.136` | `Proxied` | `Auto` | Frontend desarrollo     |
| `A`  | `api-dev` | `149.202.56.136` | `Proxied` | `Auto` | Backend API desarrollo  |

### SSL/TLS y Certificados

- **Modo SSL/TLS en Cloudflare:** `Full` (tráfico cifrado tanto entre el cliente y Cloudflare como entre Cloudflare y Traefik en el origen).
- **Certificados en origen (Traefik):** Let's Encrypt automático por dominio.
- **Convención de subdominios:** Se usa `api-dev.contawave.com` (subdominio de primer nivel) en lugar de `api.dev.contawave.com` porque el certificado Universal SSL del plan Free de Cloudflare cubre únicamente `contawave.com` y `*.contawave.com`.

---

## 3. Detalle de Servicios en Dokploy

### 3.1 Ambiente `production`

- **Environment ID:** `vv-PipUOCWPFZiw7K4IJx`
- **URL en Dokploy:** `https://console.jerokysoft.site/dashboard/project/HBJnTng1VXbjGcQkJ0MTi/environment/vv-PipUOCWPFZiw7K4IJx`

#### Database (`MglQIuK7KT26q-B-BCKZN`)

- **Tipo:** PostgreSQL (`postgres:16-alpine`)
- **Host interno (red `dokploy-network`):** `contawave-database-fppkqx`
- **Puerto interno:** `5432` (sin puerto externo expuesto a Internet)
- **Base de datos / Usuario:** `contawave_prod` / `postgres`

#### Backend (`5EjP-y259V7f2fwqy9Q1Z` — `sistema-contable-backend-lowcmm`)

- **Build:** Dockerfile `backend/Dockerfile`, contexto `/`, rama `master`, Auto-Deploy activado
- **Dominio:** `https://api.contawave.com` -> puerto interno `3001` (HTTPS + Let's Encrypt)
- **Variables de entorno:**
  - `NODE_ENV=production` _(ejecuta migraciones TypeORM automáticamente al iniciar con `migrationsRun: true` y `synchronize: false`, y siembra las monedas `PYG` y `USD` si la tabla `currencies` está vacía)_
  - `PORT=3001`
  - `APP_URL=https://contawave.com`
  - `JWT_SECRET=<secreto generado en Dokploy>`
  - `DATABASE_HOST=contawave-database-fppkqx`
  - `DATABASE_PORT=5432`
  - `DATABASE_USER=postgres`
  - `DATABASE_PASSWORD=<secreto generado en Dokploy>`
  - `DATABASE_NAME=contawave_prod`
  - `DATABASE_URL=postgresql://postgres:<password>@contawave-database-fppkqx:5432/contawave_prod`

#### Frontend (`OZk_hCgMY5DqyG362mu1m` — `sistema-contable-frontend-fhbxma`)

- **Build:** Dockerfile `frontend/Dockerfile`, contexto `/`, rama `master`, Auto-Deploy activado
- **Dominios:** `https://contawave.com` y `https://www.contawave.com` -> puerto interno `3000` (HTTPS + Let's Encrypt)
- **Variables de entorno (Runtime):**
  - `NODE_ENV=production`
  - `PORT=3000`
  - `NEXT_PUBLIC_API_URL=https://api.contawave.com/api`
- **Build-time Arguments:**
  - `NEXT_PUBLIC_API_URL=https://api.contawave.com/api` _(crítico: Next.js incrusta esta variable en tiempo de build)_

---

### 3.2 Ambiente `develop`

- **Environment ID:** `fhqXev-QvcsJCqparzH-m`
- **URL en Dokploy:** `https://console.jerokysoft.site/dashboard/project/HBJnTng1VXbjGcQkJ0MTi/environment/fhqXev-QvcsJCqparzH-m`

#### Database (`ikI-eZ8ddnmURdxNzPo95`)

- **Tipo:** PostgreSQL (`postgres:16-alpine`)
- **Host interno (red `dokploy-network`):** `contawave-database-mixtuw`
- **Puerto interno:** `5432` (sin puerto externo expuesto a Internet)
- **Base de datos / Usuario:** `contawave_dev` / `postgres`

#### Backend (`cLBdYfSALcFiATKyW-dKH` — `contawave-backend-fwyefq`)

- **Build:** Dockerfile `backend/Dockerfile`, contexto `/`, rama `develop`, Auto-Deploy activado
- **Dominio:** `https://api-dev.contawave.com` -> puerto interno `3001` (HTTPS + Let's Encrypt)
- **Variables de entorno:**
  - `NODE_ENV=production` _(mantiene `migrationsRun: true` y `synchronize: false` para validar migraciones TypeORM reales antes de promover a producción)_
  - `PORT=3001`
  - `APP_URL=https://dev.contawave.com`
  - `JWT_SECRET=<secreto generado en Dokploy>`
  - `DATABASE_HOST=contawave-database-mixtuw`
  - `DATABASE_PORT=5432`
  - `DATABASE_USER=postgres`
  - `DATABASE_PASSWORD=<secreto generado en Dokploy>`
  - `DATABASE_NAME=contawave_dev`
  - `DATABASE_URL=postgresql://postgres:<password>@contawave-database-mixtuw:5432/contawave_dev`

#### Frontend (`58XEGgxpP9zq9i0bDNk7U` — `contawave-frontend-khjqgw`)

- **Build:** Dockerfile `frontend/Dockerfile`, contexto `/`, rama `develop`, Auto-Deploy activado
- **Dominio:** `https://dev.contawave.com` -> puerto interno `3000` (HTTPS + Let's Encrypt)
- **Variables de entorno (Runtime):**
  - `NODE_ENV=production`
  - `PORT=3000`
  - `NEXT_PUBLIC_API_URL=https://api-dev.contawave.com/api`
- **Build-time Arguments:**
  - `NEXT_PUBLIC_API_URL=https://api-dev.contawave.com/api`

---

## 4. Flujo de Trabajo y Despliegue

1. **Desarrollo e integración (`develop`):**
   - Los cambios de ramas de feature se integran mediante PR hacia `develop`.
   - Cada push a `develop` dispara automáticamente el build y despliegue de `Backend` y `Frontend` en `https://dev.contawave.com`.
2. **Promoción a producción (`master`):**
   - Una vez validado en `dev.contawave.com`, se abre un PR de `develop` hacia `master`.
   - El merge a `master` dispara automáticamente el build y despliegue en `https://contawave.com`.
3. **Migraciones de Base de Datos:**
   - Tanto `develop` como `production` corren con `NODE_ENV=production` (`migrationsRun: true`, `synchronize: false`).
   - Todo cambio de esquema TypeORM debe incluir su migración versionada en `backend/src/infrastructure/database/migrations/` para aplicarse automáticamente al arrancar el contenedor del backend.
4. **Renovación de certificados Let's Encrypt:**
   - Si en algún momento se agrega un nuevo dominio en Dokploy, crear el registro DNS inicialmente en modo **DNS only** en Cloudflare para que Traefik emita el certificado Let's Encrypt sin interferencias, y luego activar **Proxied**.
