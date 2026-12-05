CREATE TABLE IF NOT EXISTS bookings (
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

CREATE UNIQUE INDEX IF NOT EXISTS bookings_one_active_slot
  ON bookings (booking_date, booking_time)
  WHERE status IN ('Pending', 'Confirmed');

CREATE INDEX IF NOT EXISTS bookings_created_at_desc ON bookings (created_at DESC);
