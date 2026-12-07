# SHELLY BRAIDS

Static salon website with appointment registration through a Neon Postgres API. WhatsApp is for questions and consultations only; appointments submitted through the booking form are stored in the bookings table.

## Database setup

Apply [`migrations/001_create_bookings.sql`](./migrations/001_create_bookings.sql) to the linked Neon branch. It creates the table and indexes required by the API. The equivalent SQL is:

```sql
CREATE TABLE bookings (
  reference_id text PRIMARY KEY CHECK (reference_id ~ '^SB-[A-F0-9]{4}$'),
  client_category text NOT NULL CHECK (client_category IN ('Women', 'Men', 'Child')),
  service text NOT NULL,
  booking_date date NOT NULL,
  booking_time text NOT NULL CHECK (booking_time IN ('10:00 AM', '12:30 PM', '3:00 PM', '5:30 PM')),
  client_name text NOT NULL CHECK (length(client_name) BETWEEN 1 AND 100),
  client_phone text NOT NULL,
  client_email text NOT NULL,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  status text NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Confirmed', 'Completed', 'Cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX bookings_one_active_slot
  ON bookings (booking_date, booking_time)
  WHERE status IN ('Pending', 'Confirmed');

CREATE INDEX bookings_created_at_desc ON bookings (created_at DESC);
```

The partial unique index prevents two active bookings from taking the same date and time, including simultaneous requests. Cancelled or completed bookings do not block a future request for that slot.

## Run locally

1. Install Node.js 20 or newer.
2. Set `DATABASE_URL` to the Neon connection string and `ADMIN_PIN` to a private PIN in `.env.local` or `.env`. To enable booking emails, also set `SALON_EMAIL` and `SALON_EMAIL_APP_PASSWORD` to a Gmail address and its Google app password. `SALON_NOTIFY_EMAIL` is optional and defaults to `SALON_EMAIL`. Keep these values server-side; never add them to frontend code.
3. Run `npm install`.
4. Run `npm run dev`, then open `http://localhost:3000`.

The local Node server loads `.env.local` or `.env` server-side and serves the same `/api/bookings` handler used by Vercel. When the website is opened directly as a file or served without the API, booking UI tests use browser `localStorage`; those test bookings are not sent to the salon or saved in Neon.

## Deploy to Vercel

1. Push this project to a Git provider and import it into Vercel, or use the Vercel CLI.
2. Add `DATABASE_URL`, `ADMIN_PIN`, `SALON_EMAIL`, and `SALON_EMAIL_APP_PASSWORD` under the Vercel project's server-side environment variables for the environments you deploy. Optionally add `SALON_NOTIFY_EMAIL` if booking notifications should go to a different address.
3. Deploy. Vercel automatically serves `api/bookings.js` as `/api/bookings` and the static HTML/CSS/JS files from the project root.
4. Set the same environment variables for local development with `vercel env pull .env.local` if desired. Do not commit `.env.local`.
5. Open `/admin.html` and enter the admin PIN to view and manage bookings.

Use the pooled Neon connection string for serverless application requests. The connection string must only be configured as a server environment variable.

## API

- `GET /api/bookings?date=YYYY-MM-DD` returns active booked time slots only.
- `POST /api/bookings` validates and registers an appointment as `Pending`.
- `GET /api/bookings` requires the `x-admin-pin` header and returns booking records for the owner dashboard.
- `PATCH /api/bookings` requires `x-admin-pin` and accepts `{ "reference_id": "SB-XXXX", "status": "Confirmed" | "Completed" | "Cancelled" }`.

When both `SALON_EMAIL` and `SALON_EMAIL_APP_PASSWORD` are configured, a successful booking sends a client confirmation and a salon notification using Gmail SMTP. Email errors are logged server-side and do not undo or fail the saved booking.

The website's WhatsApp links are labeled for questions, style/pricing discussions, and follow-up only; booking form submissions are not sent through WhatsApp.
