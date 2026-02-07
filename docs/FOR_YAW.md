# FOR_YAW.md — InvoiceProcessor, Plain and Simple

*This doc is for you. It explains what this project does, how it’s built, why it’s built that way, and what you can learn from it—including the bugs that are there and how to fix them. No corporate speak, no textbook tone. Think of it as “the doc you wish you had when you first opened the repo.”*

---

## What Is This Thing, Really?

**InvoiceProcessor** is a pipeline that turns messy real-world invoices into clean, structured data your systems can use.

You know the drill: vendors email PDF invoices. Those PDFs are often just *pictures* of text—no fields, no structure, no “invoice number” column. This app is the worker that:

1. **Wakes up** every 5 minutes and checks the inbox.
2. **Grabs** emails that look like “Invoice Upload” and saves the PDFs.
3. **Reads** the PDFs (OCR), **understands** them (AI), **validates** and **classifies** line items, then **stores** everything in MongoDB and (optionally) Excel.
4. **Replies** to the sender: “Got it, processed” or “Some failed, here’s what.”

So: **email in → structured data out**, with AI and a database in the middle. No manual re-typing, no “which folder did I put that invoice in?”—the kind of automation that actually saves time instead of creating new chores.

---

## The Big Picture: How It All Fits Together

### The conveyor belt

If you’ve ever seen a factory floor (or a sushi conveyor belt), you already get the idea:

- **Mail** is the loading dock: boxes (emails) arrive, you unpack them and put the contents (PDFs) on the belt.
- **Processor** is the main assembly line: each PDF goes through rotation check → OCR → AI extraction → validation → classification → account mapping → file write → DB write.
- **Scheduler** is the foreman: every 5 minutes it says “run the pipeline” so the belt keeps moving.
- **Database** is the warehouse: everything that passed quality control gets stored there.
- **API** (currently switched off) would be the shipping dock: send the finished product to another system (DL).

The **app** is just the building that houses the foreman: when the FastAPI app starts, it starts the scheduler, and the scheduler drives everything. No fancy message queues (yet)—just “wake up, do the work, sleep five minutes, repeat.” Sometimes that’s exactly what you need.

### Who does what (one sentence each)

| Layer | What it does |
|-------|----------------|
| **app.py** | Starts the app and the background scheduler. |
| **Scheduler** | Every 5 min: connect to mail → get “Invoice Upload” emails → save attachments → process each file → reply. |
| **Processor** | For one PDF: rotate if needed → OCR (Vision) → extract structure (Gemini) → validate → classify items (Gemini) → map accounts → write Excel + save to MongoDB. |
| **Mail** | IMAP (read inbox), save attachments to `invoices/tmp`, SMTP (send replies). |
| **File handling** | Rotate PDFs, call Vision for text, write Excel (LineItems, Metadata, CategorySummary). |
| **AI** | Gemini: “turn this blob of text into JSON.” Vision: “turn this PDF into text (with layout).” |
| **Vendor** | Validate extracted data; map line-item categories to account/subAccount via CSV. |
| **DB** | MongoDB: `invoice_metadata` (one doc per invoice), `invoice_lineitems` (many docs per invoice). |
| **API** | DL API: token, build payload, POST invoice (used in code but commented out). |

So: the **scheduler** orchestrates **mail** and **processor**; the **processor** orchestrates **file**, **AI**, **vendor**, **DB**, and (when enabled) **API**. One clear chain of responsibility—no “who was supposed to call this?” later.

---

## Technical Architecture

### How the app actually runs

1. You run the FastAPI app (e.g. `uvicorn app:app`).
2. On startup, `app.py` calls `start_scheduler()`, which adds a single job: run `pipeline` every 5 minutes.
3. `pipeline()` (in `scheduler/jobs.py`) does:
   - Connect to mailbox (IMAP).
   - Search for emails with subject `"Invoice Upload"`, get attachments, save to `invoices/tmp`.
   - For each such email, for each attachment filename, call `process_invoice_file(filename)` (optionally in parallel with a thread pool).
   - Collect failures; reply once per email (success or “here are the failed files”).

So the “trigger” is time-based polling, not webhooks. No need for a public URL or a queue—just “every 5 minutes, check the inbox.” Simple and robust for an internal pipeline.

### Flow of one invoice (step by step)

1. **Input:** A PDF sitting in `invoices/tmp` (put there by the mail step).
2. **Autorotate:** If the PDF looks portrait or sideways, rotate it so OCR gets a clean read.
3. **OCR:** Google Vision reads the PDF (page images), returns text with rough structure (rows/columns). That’s `raw_text`.
4. **Extract:** Gemini gets `raw_text` and returns a JSON with Invoice Info, Vendor Info, Customer Info, and `line_items`.
5. **Validate:** Check that required fields exist and are non-empty (invoice, vendor, customer, and each line item). If not, stop and return.
6. **Classify:** For each line item, Gemini picks a category from a fixed list (e.g. COS-SEAFOOD, R&M <$1,000). Categories are then mapped to `account` and `subAccount` via `config/AccountsMapping.csv`.
7. **Write file:** Flatten metadata + classified items and call `write_invoice_files` (Excel).
8. **Store DB:** `store_metadata(metadata, raw_text)` → get back an ID; `store_line_items(that_id, items)`.
9. **(Optional, commented out)** Build API payload and `send_invoice` to DL.

So the life of one invoice is: **PDF → text → structured JSON → validated + classified → Excel + MongoDB (+ optional API).** Each step has one job; the processor just wires them in order.

### Where the code lives

- **Entry:** `app.py` → `scheduler/run_scheduler.py` → `scheduler/jobs.py` (`pipeline`).
- **Orchestration:** `services/processor.py` (`process_invoice_file`, `classify_items`).
- **Mail:** `Mail_Processing/mail.py` (connect, extract_attachments, send_reply).
- **File:** `File_Handling/autorotate.py`, `file_handling.py`, `text_extractor.py`; **Vision:** `AI_Processing/gv.py`.
- **AI:** `AI_Processing/gemini.py` (extract_data, classify_descriptions_with_llm).
- **Vendor / validation:** `Vendor_Processing/preprocessor.py` (validate_invoice_data, account_mapping), `sysco.py` (vendor-specific parsing).
- **DB:** `db/connection.py`, `store_metadata.py`, `store_lineitems.py`.
- **API:** `api/dl_api_client.py`.

Tests are in `tests/`; config lives in `.env` and `config/` (e.g. Vision credentials, AccountsMapping.csv).

---

## Technologies and Why We Chose Them

- **FastAPI + Uvicorn:** Gives you an HTTP app if you ever want health checks or a small API; the startup hook is a convenient place to start the scheduler. You’re not “just a script”—you’re an app that happens to run a background job.
- **APScheduler (background):** No separate cron or worker process. “Every 5 minutes, run this function” in-process. Good for a single-node, simple deployment. The tradeoff: if the process dies, the job dies—but for many use cases that’s fine.
- **Google Vision:** Strong OCR and layout awareness; much better than raw Tesseract on messy, scanned invoices. We use a service-account JSON in `config/`. The downside: you need that JSON and network access; it’s not “run anywhere with zero config.”
- **Gemini (e.g. 1.5 Flash):** Good balance of speed and cost for “blob of text → structured JSON” and “description → category.” We use prompts plus json5 parsing. LLMs can hallucinate or miss fields—that’s why we have validation right after.
- **MongoDB (PyMongo):** Schema-flexible; easy to store “metadata + raw_text” and a list of line items per invoice without writing migrations. Good fit when the shape of invoices might evolve.
- **Pandas + openpyxl:** Straightforward way to build and append to Excel (LineItems, Metadata, CategorySummary). Everyone knows Excel; it’s a good “human-readable output” alongside the DB.
- **IMAP/SMTP (stdlib):** No extra infra; works with any provider that supports IMAP and SMTP. The downside: you’re polling, not pushing—so there’s up to a 5-minute delay before a new email is picked up.

**Takeaway:** The stack is “proven, boring where it can be, and smart where it matters” (Vision + Gemini). That’s how good engineers often choose tech: boring for plumbing, clever only where it pays off. There’s a saying: “use boring technology.” This project does that—except where boring doesn’t cut it (OCR and LLM), and there it uses the right tool.

---

## Lessons You Can Learn From This Project

*This section is the “engineer’s post-mortem”: what’s broken, why it happened, and how to fix it. Real codebases always have a few of these; the goal is to fix them once and not repeat the same mistakes.*

### 1. Bugs that exist and how to fix them

These are real issues in the repo right now. None of them are “bad engineer” mistakes—they’re the kind of slip that happens when you’re moving fast or when call sites and function signatures drift apart. Fixing them is good practice and makes the pipeline actually runnable.

**A) Invalid Python in `services/processor.py`**

- **Line 70:** `if !validate_invoice_data(data):`
- In many languages `!` means “not.” In Python it doesn’t—so this line is a syntax error. Use: `if not validate_invoice_data(data):`
- Also: `validate_invoice_data` is used but never imported. Add:  
  `from Vendor_Processing.preprocessor import validate_invoice_data`  
  (or use `preprocessor.validate_invoice_data(data)` since you already import the module).

**B) Wrong use of `store_metadata` and IDs in `services/processor.py`**

- `store_metadata(metadata, raw_text)` returns a **string** (the MongoDB `inserted_id`).
- Line 101: `uid = str(ins_id.uuid4())` is wrong: a string doesn’t have a `.uuid4()` method. You already *have* the ID—it’s `ins_id`. The code is mixing up “the ID we got from the DB” with “generate a new UUID.”
- Fix:  
  `ins_id = store_metadata(metadata, raw_text)`  
  `uid = str(ins_id)`  
  (or `uid = ins_id` if it’s already a string). Then use `uid` for `store_line_items(uid, items)`. No `uuid4` needed—MongoDB gave you the ID.

**C) Missing argument when writing Excel in `services/processor.py`**

- Line 96: `file_handling.write_invoice_files(meta, items)` is called with two arguments.
- But `File_Handling/file_handling.py` defines `write_invoice_files(meta, items, output_excel)` — three arguments. So the call will raise a `TypeError` at runtime (“missing 1 required positional argument: 'output_excel'”). Classic “we added a parameter but didn’t update all call sites.”
- Fix: Decide where the Excel should go (e.g. one file per invoice or one shared file). Example:  
  `output_excel = os.path.join("invoices", "output", f"invoices_{meta.get('number', 'unknown')}.xlsx")`  
  create the directory if needed, then call `write_invoice_files(meta, items, output_excel)`.

**D) Scheduler using mail functions without the module prefix**

- In `scheduler/jobs.py`, `connect_to_mailbox()`, `extract_attachments()`, and `send_reply()` are used as if they were global—but they live in `Mail_Processing.mail`. You imported the module as `mail`, so the names aren’t in the current namespace unless you call them as `mail.connect_to_mailbox()`, etc.
- Fix: Use the module prefix.  
  `mail.connect_to_mailbox()`, `mail.extract_attachments(mailbox)`, `mail.send_reply(...)`.
- Otherwise you get `NameError` as soon as the job runs (“connect_to_mailbox is not defined”). It’s the kind of bug that hides until the scheduler actually fires.

**E) Missing import in `scheduler/jobs.py`**

- `concurrent.futures.ThreadPoolExecutor` is used but `concurrent.futures` is never imported.
- Add at top: `import concurrent.futures`.

**F) Classification branch when item codes are None**

- In `classify_items`, when *any* item has `code` None, the code does `val = cl.items()` then `item['category'] = val[index]`.
- In Python 3, `dict.items()` returns a view; indexing it with `val[index]` gives you a *(key, value)* tuple, not the category string. So you’d be assigning a tuple to `item['category']`, which will break later when you expect a string. Also, dict iteration order is insertion order in Python 3, but relying on “same order as items” is fragile unless the LLM explicitly returns by index.
- Fix: If the LLM returns categories in the same order as the items, use something like `categories = list(cl.values())` and `item['category'] = categories[index]`. Or have the LLM return keys you can map (e.g. by description or by “item 1”, “item 2”). The important part: assign the **category value**, not the whole (key, value) pair.

**G) Duplicate function definition in `db/store_metadata.py`**

- There are two `store_metadata` functions: one with `(metadata)`, one with `(metadata, raw_text)`. In Python, the second definition overwrites the first. So the one that’s actually used is the two-argument version—which is what the processor expects. But the first is dead code and makes the file confusing (“which one is the real one?”).
- Fix: Delete the first `store_metadata(metadata)` and keep only the one that stores `metadata` and `raw_text`. Also add the missing imports at the top: `import os` and `import logging`.

**H) Incomplete API payload in `api/dl_api_client.py`**

- Line 92–93: `'id': ,` and `'customerStoreId':,` are empty. That’s a syntax error (invalid Python) and would fail as soon as this code path runs.
- Fix: Either pull these from your data (e.g. from metadata or a lookup table) or use placeholders like `None` or `""` until you have real values. The API contract will tell you what’s required. The lesson: don’t leave “fill this in later” as bare commas—use `None` or a TODO and a runtime check so it fails fast with a clear message if someone turns this on before wiring it.

**I) Env var name mismatch**

- `.env.example` has `MONGO_DB_NAME`; `db/connection.py` uses `os.getenv("MONGO_DB", "invoice_db")`. So the same setting has two different names.
- Fix: Pick one. Either rename in `.env.example` to `MONGO_DB` or in code to `MONGO_DB_NAME` and use that consistently everywhere.

---

### 2. Pitfalls and how to avoid them next time

- **Call sites must match function signatures.** We have a 3-arg `write_invoice_files` but a 2-arg call. Before committing, run the code path (or a test) that actually hits that call. A type checker or “find all references” on `write_invoice_files` would have caught this. Lesson: when you add or change a parameter, grep for every caller and update them.
- **Imports and namespaces.** Using `mail.connect_to_mailbox()` makes it obvious where the function lives and avoids “undefined name” in the scheduler. Prefer explicit imports or module-qualified names so the source of each function is clear. “It runs in my head” isn’t enough—the interpreter only sees what’s in the namespace.
- **Return types and types in general.** `store_metadata` returns a string; the code assumed it was something with `.uuid4()`. A one-line docstring (“Returns: str — the inserted document id”) or a type hint would have made that obvious. Same for “this dict has these keys.” Good engineers document the contract so the next person (or the same person in six months) doesn’t guess wrong.
- **Don’t leave dead code that looks like the real API.** Two `store_metadata` definitions is confusing. One function per “job,” or clearly mark legacy/alternate versions. Dead code that looks like the real API is a trap.
- **Placeholders in production paths.** Empty `'id': ,` in the API dict would blow up as soon as you uncomment `send_invoice`. Use `None` or a clear `TODO` and a runtime check so it fails fast with a clear message if you ever turn that path on without filling them in. “We’re not using it yet” is not a reason to leave invalid code—someone will turn it on and then debug for an hour.
- **Tests must not depend on live APIs.** Gemini and OCR calls should be stubbed in unit tests so CI is deterministic and doesn’t require external credentials or network access. If a test touches an external dependency, mock at the module boundary.
- **Keep a DB schema baseline in-repo.** Without a committed baseline SQL, it’s easy for the Supabase schema to drift away from the codebase. Commit a full-fidelity snapshot and document its source so future migrations have a stable anchor.

---

### 3. How good engineers think and work

- **Single responsibility.** Mail only does mail; Vision only does OCR; Gemini only does extraction/classification. The processor orchestrates. That makes testing and replacing pieces easier—and makes the “conveyor belt” mental model accurate. When something breaks, you know which station to check.
- **Config and secrets outside code.** `.env` for keys and DB names; `config/` for CSV and service-account JSON. No hardcoded credentials. That’s not just “best practice”—it’s what lets you run the same code in dev vs prod without editing source.
- **Logging.** Each module logs to its own file under `.logs/`. When something breaks, you know where to look. The next step would be to standardize levels (e.g. ERROR for failures) and maybe one combined log for the pipeline run. The habit of “log enough that you can debug later” pays off when the failure happens at 2am.
- **Fail one invoice, not the whole batch.** The pipeline processes each file in a try/except and collects failures, then replies once per email. So one bad PDF doesn’t kill the whole run—and the sender gets a clear “these files failed” instead of silence. That’s the right granularity for resilience and for user trust.
- **Idempotency and ordering.** Right now we don’t dedupe by message-id or filename; if the same email is processed twice (e.g. scheduler runs again before the first run finishes, or you re-run manually), we might process the same invoice twice. Later you might “mark as read” or track processed message IDs. Worth thinking about before scale bites you.

---

### 4. Best practices to adopt

- **Run the main path.** After changes to processor or scheduler, run the pipeline once (e.g. with one test email or one file in `invoices/tmp`) to confirm no runtime errors. “It compiles” is not “it runs.” The pipeline is the real integration test.
- **Tests that hit real code paths.** Some tests import from different paths (e.g. `handling.invoice_io`). Align test imports with the actual package layout so the tests actually run against the code you ship. Otherwise you get a false sense of security—tests pass, production breaks.
- **One source of truth for env vars.** Document in `.env.example` exactly what the app reads (e.g. `MONGO_DB` vs `MONGO_DB_NAME`) and use the same names in code. Naming drift is a classic “works on my machine” cause: your `.env` has one name, the README says another, the code reads a third.
- **Type hints and docstrings.** For functions like `store_metadata`, `validate_invoice_data`, `write_invoice_files`, a one-line “Args/Returns” or type hints would prevent mix-ups (e.g. “this returns str, not an object with .uuid4()”). You don’t need a novel—just enough that the next reader (including you) doesn’t have to guess.

---

## Quick reference: what to fix first

If you want to get the pipeline runnable with minimal changes:

1. **processor.py:** Fix `!` → `not`, import `validate_invoice_data`, fix `uid = str(ins_id)`, add `output_excel` to `write_invoice_files` and create the output path.
2. **jobs.py:** Use `mail.connect_to_mailbox()`, `mail.extract_attachments(...)`, `mail.send_reply(...)`, and add `import concurrent.futures`.
3. **store_metadata.py:** Remove the first `store_metadata`, add `import os` and `import logging`.
4. **dl_api_client.py:** Put valid placeholders (e.g. `None`) for `vendor['id']`, `vendor['number']`, `store['id']`, `store['customerStoreId']` (or wire them from data).
5. **Env:** Use one name for the Mongo DB (`MONGO_DB` or `MONGO_DB_NAME`) in both `.env.example` and `db/connection.py`.

After that, run the pipeline once end-to-end and fix any remaining issues (e.g. `classify_items` when codes are None, or customer field names in validation).

---

## Summary

- **What:** Email-driven invoice ingestion → OCR (Vision) + AI (Gemini) → validate, classify, map accounts → MongoDB + Excel (+ optional DL API), with email replies.
- **How:** FastAPI app starts a 5-minute scheduler; scheduler runs a pipeline that does mail → processor → file/DB/reply.
- **Why this stack:** Simple to run (one process), strong OCR and LLM where it matters, flexible storage and output.
- **What to learn:** Fix the concrete bugs above; keep signatures and call sites in sync; use clear imports and return types; avoid dead code and bare placeholders in live paths; run the main flow and align tests with the real codebase.

You’ve got a clear separation of concerns and a pipeline that’s easy to reason about. Once the small bugs and env/signature mismatches are fixed, it’s in good shape to extend—more vendors, more outputs, or a small API to trigger or query jobs. The architecture doesn’t need a rewrite; it needs a few targeted fixes and consistent naming. If you want, we can turn the “Quick reference” list into a concrete patch or a checklist you can tick off next time you sit down to fix these.

*One last thing: the best way to “learn” this project is to run it once end-to-end (even with mocks or a test inbox), fix one bug, run again, repeat. Reading the doc gets you the map; running and fixing gets you the territory.*

---

## Testing Harness Stabilization (2026-02-07)

- Unit tests now avoid live Gemini, Vision, and DL API calls by patching boundary methods.
- Deterministic fixtures are centralized in `/Users/yawbt/.codex/worktrees/d1bf/InvoiceProcessor/backend/tests/conftest.py` for raw invoice text and API payloads.
- Processor tests mock account mapping/file/DB dependencies so they validate orchestration behavior only.
- Scheduler failure-path tests assert current behavior (failure reply with failed attachments), removing stale expectations.
- Test harness usage and mocking conventions are documented in `/Users/yawbt/.codex/worktrees/d1bf/InvoiceProcessor/backend/tests/README.md`.
