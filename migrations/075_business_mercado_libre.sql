-- Owner decision 2026-12-02 (spec 111 smoke B1): a business can store its Mercado Libre link next to the other profiles
-- (Facebook, Instagram, Airbnb, Booking, Turismo Entre Ríos). Nullable text, like the other perfil_* columns; no backfill.
ALTER TABLE crm_accounts ADD COLUMN perfil_mercado_libre text;
