-- Owner decision 2026-12-23: the verticals each seller sells, as catalog names (`crm_verticals.name`), set by an admin. They limit the message
-- models and sales material the seller gets. An empty array means «all verticals», so existing users keep what they see today. Names are
-- validated by the server on write (no foreign key, like crm_sales_materials.verticals in migration 057).
ALTER TABLE users ADD COLUMN sales_verticals text[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(sales_verticals) <= 20);
