# Vendor Rules

Vendor rules let organizations configure automatic categorization and GL account mapping for invoices from specific vendors. Rules are applied deterministically during the classification pipeline step, after LLM-based classification.

## Schema

Each rule is stored in the `vendor_rules` table:

| Column | Type | Description |
|---|---|---|
| `id` | uuid | Primary key |
| `org_id` | uuid | Owning organization (scoped via RLS) |
| `vendor_name` | text | Pattern matched against invoice vendor name (case-insensitive via `ilike`) |
| `is_active` | boolean | Only active rules are applied during processing |
| `category_overrides` | jsonb | Maps categories to GL account/sub-account numbers |
| `field_mappings` | jsonb | Key-value overrides for vendor-specific field names |
| `approved_emails` | text[] | Email addresses authorized to send invoices for this vendor |
| `created_at` | timestamptz | Auto-set on insert |
| `updated_at` | timestamptz | Auto-updated on change |

### `category_overrides` structure

```json
{
  "COS-SEAFOOD": { "account": 5100, "sub_account": 10 },
  "COS-MEAT": { "account": 5100, "sub_account": 20 },
  "COS-PRODUCE": { "account": 5200, "sub_account": 30 }
}
```

Each key is a category name (as assigned by the LLM classifier). Each value contains `account` and `sub_account` integers that map to the organization's GL chart of accounts.

### `field_mappings` structure

```json
{
  "PO #": "invoice_number",
  "Ship Date": "invoice_date"
}
```

Key-value pairs that map vendor-specific field labels to canonical field names.

## Rule Precedence

1. **LLM classification runs first.** Gemini assigns a category (e.g., `COS-SEAFOOD`) to each line item based on its description.
2. **Vendor rule lookup.** The `ClassifyStep` queries `vendor_rules` for an active rule matching `org_id` and `vendor_name` (case-insensitive).
3. **Account mapping overlay.** If a matching rule exists, `AccountMapper` reads `category_overrides` and sets `account` and `sub_account` on each line item whose category appears in the mapping.
4. **Unmatched categories** get `account: null` and `sub_account: null`.
5. **No matching rule** means all items keep their LLM-assigned category with no account mapping — the pipeline proceeds normally.

In short: LLM provides the category, vendor rules provide the GL account numbers.

## API Endpoints

All endpoints require authentication and are scoped to the caller's organization.

| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/api/vendor-rules` | Any | List all vendor rules for the organization |
| `POST` | `/api/vendor-rules` | Admin | Create a new vendor rule |
| `PUT` | `/api/vendor-rules/[id]` | Admin | Update an existing vendor rule |
| `DELETE` | `/api/vendor-rules/[id]` | Admin | Delete a vendor rule |

### Create (POST) required fields

- `vendor_name` (string, non-empty) — pattern to match against invoice vendor names
- `category` (string, non-empty) — default category for matched invoices

### Create (POST) optional fields

- `is_active` (boolean, defaults to `true`)
- `field_mappings` (object, defaults to `{}`)
- `category_overrides` (object, defaults to `{ "default": "<category>" }`)
- `approved_emails` (string array, defaults to `[]`)

### Update (PUT) allowed fields

`vendor_name`, `is_active`, `field_mappings`, `category_overrides`, `approved_emails`

## Audit Trail

All mutations are recorded in the `audit_logs` table:

| Action | Trigger |
|---|---|
| `vendor_rule_created` | POST to `/api/vendor-rules` |
| `vendor_rule_updated` | PUT to `/api/vendor-rules/[id]` |
| `vendor_rule_deleted` | DELETE to `/api/vendor-rules/[id]` |

Each audit entry includes the actor, timestamp, and a `changes` payload with the vendor name and affected fields.

## Pipeline Integration

The classification step (`worker-invoice-processor/src/pipeline/steps/classify.py`) applies vendor rules via:

1. `ClassifyStep.execute()` runs LLM classification on all line items.
2. If the invoice has a `vendor_name`, it calls `AccountMapper.apply_mapping()`.
3. `AccountMapper` queries `VendorRuleRepository.get_account_mapping()` which reads the `category_overrides` JSONB from the first active, case-insensitive-matched rule.
4. Each line item's category is looked up in the mapping to set `account` and `sub_account`.

### Example

Given a vendor rule for "Sysco" with overrides:
```json
{
  "COS-SEAFOOD": { "account": 5100, "sub_account": 10 },
  "COS-MEAT": { "account": 5100, "sub_account": 20 }
}
```

A line item classified as `COS-SEAFOOD` by the LLM will get `account=5100, sub_account=10` applied. A line item classified as `COS-DAIRY` (not in the mapping) will get `account=null, sub_account=null`.

## UI

The vendor rules management UI is at **Settings > Vendor Rules** (`/settings/vendor-rules`). It provides:

- Table listing all rules with vendor pattern, category, account, and approved emails
- Inline form for creating and editing rules (vendor name, category, account/sub-account, approved emails with tag input, field mappings with key-value editor)
- Delete confirmation dialog
- Empty state with prompt to create first rule
