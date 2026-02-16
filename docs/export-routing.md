# Export Routing (Org-Wide and Per-Location)

## Purpose

Define how invoice exports resolve destination paths using organization settings stored in `organizations.settings` JSONB.

## Settings Schema

`organizations.settings.export_routing`:

```json
{
  "mode": "org_wide" | "per_location",
  "org_default_destination": "string (required, non-empty)",
  "location_overrides": {
    "<location_id>": "string (optional override destination)"
  }
}
```

Notes:
- Destination values are opaque strings (path/URL/provider token).
- Provider-specific validation is out of scope for this layer.
- Unknown keys in `organizations.settings` are preserved.

## Resolution Order

When exporting an approved invoice:

1. Parse `settings.export_routing` from org settings.
2. If `mode = per_location` and invoice has `location_id` with a non-empty override, use that override.
3. Otherwise use `org_default_destination`.
4. If no destination resolves, block export with `422`.

## Validation Rules

Validation is enforced on `PUT /api/settings` before persisting:

1. `org_default_destination` must be non-empty.
2. `location_overrides` keys must reference known organization location IDs (active or inactive).
3. Override destination values must be non-empty strings.
4. For `org_wide` mode, overrides are ignored by destination resolution (but still validated if provided).

## Failure Behavior

If export destination cannot be resolved:

- API response: `422`
- Error message: `Export destination is not configured. Update Settings > Export Routing.`
- No status transition to `exported`.

## Audit and Traceability

On successful export, the system records destination information in:

1. `audit_logs.changes`
   - `destination`
   - `destination_source` (`location_override` or `org_default`)
   - `exported_at`
2. `invoices.metadata.export`
   - `destination`
   - `destination_source`
   - `exported_at`
