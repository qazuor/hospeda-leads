-- Owner decision 2026-12-19: business verification is no longer a message purpose and every other purpose is available in every
-- business status. The three «Verificación del negocio» templates seeded by migrations 036/058/060 are switched off (soft disable:
-- rows, history and snapshots keep pointing at them). Old messages keep their `verification` purpose label.
UPDATE message_templates
SET active=false,updated_at=now()
WHERE purpose='verification'
  AND name IN ('Verificación del negocio · Email','Verificación del negocio · WhatsApp','Verificación del negocio · Instagram')
  AND active=true;
