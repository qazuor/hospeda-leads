-- Spec 111 (D18): «Para tus redes» material (kind social: view and download, never sent) and soft delete of materials.
-- Listings exclude deleted_at IS NOT NULL for everyone; «Ocultar a vendedores» keeps using status='archived'.
ALTER TABLE crm_sales_materials DROP CONSTRAINT crm_sales_materials_kind_check;
ALTER TABLE crm_sales_materials
  ADD CONSTRAINT crm_sales_materials_kind_check CHECK(kind IN ('deliverable','internal','social')),
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN deleted_by_email text;
