BEGIN;
CREATE TABLE "temperature_log" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "side" TEXT NOT NULL,
    "minute" INTEGER NOT NULL,
    "water_c" REAL,
    "target_c" REAL,
    "cover_c" REAL,
    "cover_min_c" REAL,
    "cover_max_c" REAL,
    "cover_ambient_c" REAL,
    "hub_ambient_c" REAL,
    "pump_rpm" REAL,
    "present_s" INTEGER NOT NULL DEFAULT 0,
    "movement_max" REAL,
    CONSTRAINT "temperature_log_side_minute_key" UNIQUE ("side", "minute")
);
COMMIT;
