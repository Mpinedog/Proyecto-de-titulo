# Deploy en Vercel (10-oct-2026)

Arquitectura del despliegue: **Vercel** (Next.js, funciones en `gru1` São Paulo) → **Supabase** (Postgres, `sa-east-1`) y **Amazon S3** (pruebas y pautas, bucket privado en `us-east-2`).

## 1. Base de datos (Supabase)

Prisma usa dos URLs (ver `prisma/schema.prisma`), ambas del pooler de Supabase
(Connect → ORMs → Prisma). Vercel no tiene IPv6, así que no sirve la conexión
directa `db.<ref>.supabase.co`.

| Variable | Modo del pooler | Puerto | Uso |
|---|---|---|---|
| `DATABASE_URL` | Transacción | 6543 | La app. Termina en `?pgbouncer=true&connection_limit=1` |
| `DIRECT_URL` | Sesión | 5432 | `prisma db push` |

La contraseña es la de la base (Database → Settings), URL-encodeada si tiene
caracteres especiales.

Cargar el schema y los datos iniciales (desde el PC, con el `.env` apuntando a Supabase):

```
npx prisma db push
node prisma/seed.mjs
```

No hay migraciones: cada cambio a `schema.prisma` se aplica con `db push`
contra Supabase antes de desplegar.

**Data API:** la app no usa `supabase-js`. Desactivar la Data API (Project
Settings → Data API) o activar RLS en todas las tablas; si no, las tablas de
`public` quedan expuestas por REST con la llave `anon`.

## 2. Archivos (S3)

`STORAGE_DRIVER=s3`. Las funciones de Vercel no aceptan cuerpos de más de
4,5 MB, así que el navegador sube las pruebas y pautas directo al bucket con
una URL firmada (`/api/upload/presign`, `src/lib/uploadClient.ts`). Para eso el
bucket necesita CORS (S3 → bucket → Permissions → CORS):

```json
[
  {
    "AllowedOrigins": [
      "http://localhost:3000",
      "https://<tu-proyecto>.vercel.app",
      "https://<tu-proyecto>-*.vercel.app"
    ],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 3000
  }
]
```

Sin CORS la app intenta subir a través del servidor: funciona en local, pero en
Vercel falla con archivos de más de 4,5 MB.

## 3. Proyecto en Vercel

1. Add New → Project → importar `Mpinedog/Proyecto-de-titulo` (Next.js, raíz del repo).
2. Environment Variables: `DATABASE_URL`, `DIRECT_URL`, `ANTHROPIC_API_KEY`,
   `OPENAI_API_KEY`, `GEMINI_API_KEY`, `SESSION_SECRET` (uno nuevo),
   `STORAGE_DRIVER=s3`, `S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`,
   `AWS_SECRET_ACCESS_KEY`. **No definir `STAGE`.**
3. La región de las funciones (`gru1`, la misma de Supabase) queda fijada en `vercel.json`.
4. Deploy. Cada push a `main` despliega producción; otras ramas generan previews.

`postinstall` corre `prisma generate` en cada build. Las rutas que llaman a la
IA (`grade`, `rubric/extract`) tienen `maxDuration = 300` (máximo del plan Hobby).

## Pendiente antes de usar datos reales

- Cambiar las contraseñas de los usuarios que crea el seed.
- Revisar la Data API de Supabase (arriba).
