# Deploy en Vercel (10-oct-2026, actualizado 11-oct-2026)

Arquitectura del despliegue: **Vercel** (Next.js, funciones en `gru1` São Paulo) → **Supabase** (Postgres, `sa-east-1`) y **Amazon S3** (pruebas y pautas, bucket privado en `us-east-2`).

## 1. Base de datos (Supabase)

Prisma usa dos URLs (ver `prisma/schema.prisma`), ambas del pooler de Supabase
(Connect → ORMs → Prisma). Vercel no tiene IPv6, así que no sirve la conexión
directa `db.<ref>.supabase.co`.

| Variable | Modo del pooler | Puerto | Uso |
|---|---|---|---|
| `DATABASE_URL` | Transacción | 6543 | La app. Termina en `?pgbouncer=true&connection_limit=1` |
| `DIRECT_URL` | Sesión | 5432 | Migraciones (`npm run db:deploy`) y respaldos |

La contraseña es la de la base (Database → Settings), URL-encodeada si tiene
caracteres especiales.

**Dónde van las URLs (31-oct-2026):** el `.env` local apunta al Postgres de
Docker; las dos URLs de Supabase van en `.env.supabase` (fuera de git, formato en
`.env.example`). Los comandos que tocan producción las cargan con
`scripts/supabase.mjs`: `npm run db:backup`, `npm run db:migration`,
`npm run db:deploy:prod` y `npm run db:migrations:status:prod`. Cualquier otro
comando (`db:prepare`, `db:deploy`, `prisma studio`, `npm run dev`) trabaja en local.

Cargar el schema y los datos iniciales en una base nueva de Supabase (desde el PC):

```
npm run db:deploy:prod
node scripts/supabase.mjs node prisma/seed.mjs
```

La base de producción se creó el 11-oct-2026 con `db push`; ese mismo día se
pasó a migraciones con una línea base (`prisma/migrations/0_init`), marcada como
ya aplicada con `npx prisma migrate resolve --applied 0_init`. Desde ahí todo
cambio al schema es una migración (sección 5).

**Respaldos:** el plan Free de Supabase no hace respaldos automáticos.
`npm run db:backup` deja un `.sql` en `backups/` (pg_dump vía Docker; trae datos
reales, está en `.gitignore`). Correrlo antes de cada migración.

**Respaldo diario (28-nov-2026):** `.github/workflows/backup.yml` corre todos los
días a las 04:30 (hora de Chile): pg_dump de la misma versión mayor que el
servidor, comprimido y cifrado con gpg (AES-256), guardado como artifact del
workflow por 30 días (Actions → Respaldo diario → la corrida → Artifacts). Necesita
dos secrets del repo: `BACKUP_DATABASE_URL` (la `DIRECT_URL` de `.env.supabase`) y
`BACKUP_PASSPHRASE` (guárdala también fuera de GitHub: sin ella el respaldo no se
puede abrir). Se puede lanzar a mano con «Run workflow». Para restaurar:

```bash
gpg --decrypt examai-<fecha>.sql.gz.gpg | gunzip > examai-<fecha>.sql
psql "<url de una base vacía>" -f examai-<fecha>.sql
```

**Monitor de corrección (28-nov-2026):** `.github/workflows/monitor.yml` llama cada
3 horas a `/api/health/grading` con `CRON_SECRET` (secret del repo, mismo valor que
en Vercel). Si en las últimas 4 horas falló el Grader o el Agente de pauta, una
entrega de un lote quedó en error o un lote lleva más de 30 min sin avanzar, la
corrida falla y GitHub avisa por correo a quien hizo el último cambio en el
workflow. De paso reanuda los lotes cortados, que antes solo se reanudaban si
alguien abría la página de la evaluación.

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
   `OPENAI_API_KEY`, `GEMINI_API_KEY`, `SESSION_SECRET` (uno nuevo), `PAUTA_MODEL` (opcional: orden de modelos del Agente de pauta),
   `STORAGE_DRIVER=s3`, `S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`,
   `AWS_SECRET_ACCESS_KEY`. **No definir `STAGE`.**
3. La región de las funciones (`gru1`, la misma de Supabase) queda fijada en `vercel.json`.
4. Deploy. Cada push a `main` despliega producción; otras ramas generan previews.

`postinstall` corre `prisma generate` en cada build. Las rutas que llaman a la
IA (`grade`, `rubric/extract`) tienen `maxDuration = 300` (máximo del plan Hobby).

## 4. Ramas: devel y main

| Rama | Para qué | Deploy en Vercel |
|---|---|---|
| `devel` | trabajo diario (rama por defecto en GitHub) | Preview, con URL fija `proyecto-de-titulo-git-devel-….vercel.app` |
| `main` | producción | https://proyecto-de-titulo-wheat.vercel.app |

Flujo:

1. Trabajar y commitear en `devel` (o en una rama `feature/...` con PR hacia `devel`).
2. Revisar el preview de devel y que el CI (GitHub → Actions) esté en verde.
3. Pasar a producción: PR `devel → main` en GitHub → *Merge*. Vercel despliega solo.

## 5. Cambios al schema (migraciones)

Los previews de devel y producción usan la misma base de Supabase (decisión del
11-oct-2026). El `.env` local apunta a Docker desde el 31-oct-2026. Para cambiar
el schema:

1. `npm run db:backup`.
2. Editar `prisma/schema.prisma`.
3. `npm run db:migration -- <nombre>` → crea `prisma/migrations/<fecha>_<nombre>/migration.sql`
   comparando la base (solo lectura) con el schema. Revisar el SQL.
4. `npm run db:deploy` → la aplica en la base local (Docker) para probar;
   `npm run db:deploy:prod` → la aplica en Supabase.
5. Commitear schema + migración + el código que la usa, y pushear a `devel`.

El CI aplica todas las migraciones desde cero en un Postgres desechable y falla
si el schema tiene cambios sin su migración.

- **Aditivo** (tabla o columna nueva, opcional o con default): no rompe `main`,
  que sigue con el código viejo hasta el merge.
- **Destructivo** (borrar o renombrar una columna, volverla obligatoria): rompe
  `main` hasta el merge. Hacerlo en dos pasos: primero el código deja de usarla y
  llega a `main`; después otra migración la borra. `db:migration` avisa cuando
  detecta un cambio de este tipo.
- **Nunca** `prisma migrate dev`, `prisma migrate reset` ni `prisma db push`
  contra Supabase (por ejemplo con `scripts/supabase.mjs`): los dos primeros
  ofrecen borrar la base entera.

## 6. Acceso por invitación

La app no tiene registro público (desde el 11-oct-2026). Para dar acceso a
alguien: `/admin/usuarios` → **Invitar persona** (correo + rol Profesor o Admin)
→ copiar el link o **Abrir en mi correo**. La persona abre el link, elige nombre y
contraseña y entra. El link sirve una vez y vence a los 7 días; si se pierde,
**Nuevo link** genera otro (el anterior deja de servir). Los alumnos no tienen
acceso: el profesor los matricula solo como registros.

El link usa el dominio desde el que se creó la invitación: crearlas siempre
desde la URL de producción, no desde un preview de devel (los previews piden
login de Vercel).

## Pendiente antes de usar datos reales

- ~~Aplicar las migraciones en Supabase~~: hecho (verificado el 11-oct-2026, las tres
  figuran aplicadas en `_prisma_migrations`).
- Cargar saldo en Anthropic o definir `PAUTA_MODEL` y cambiar la tabla de ruteo: sin
  saldo el Agente de pauta usa Gemini de respaldo, pero las correcciones siguen
  enrutadas a Sonnet 4.6 y fallan.
- ~~Cambiar las contraseñas de los usuarios que crea el seed~~: verificado el 28-nov-2026,
  ninguna cuenta de admin o profesor en producción usa `demo1234` ni otra contraseña común.
- Revisar la Data API de Supabase (arriba).
- Fijar un tope de gasto mensual en las consolas de Anthropic, OpenAI y Google.
