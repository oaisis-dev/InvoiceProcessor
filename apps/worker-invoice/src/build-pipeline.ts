/**
 * Pipeline builder — wires repos, adapters, and the real pipeline steps.
 *
 * Post-Phase-0b pipeline (5 steps):
 *   SmartExtract → VerifyDocument → DuplicateCheck → Classify → Normalize
 * (RotatePdf deleted: OCR handles rotation. Validate folded into Normalize.)
 *
 * Phase 5b wires `CanonicalFieldsRepository` into SmartExtractStep so OCR
 * receives the merged (system ∪ org) canonical-field list with aliases.
 */

import {
	ClassifyStep,
	DuplicateCheckStep,
	InvoicePipeline,
	NormalizeStep,
	OcrServiceClient,
	SmartExtractStep,
	StepContext,
	VerifyDocumentStep,
} from "@invoiceprocessor/invoice";
import {
	CanonicalFieldsRepository,
	InvoiceRepository,
	LineItemRepository,
	NormalizationEngine,
	OrgCanonicalFieldRepository,
	OrgCategoryRepository,
	OrgCategoryRuleRepository,
	OrgNormalizationSettingsRepository,
	OrgTermMappingRepository,
	ProcessingJobRepository,
	SupabaseClientManager,
	SystemCanonicalFieldRepository,
	SystemCategoryRepository,
	SystemCategoryRuleRepository,
	SystemNormalizationSettingsRepository,
	SystemTermMappingRepository,
} from "@invoiceprocessor/shared";
import { GcsFileStorage } from "./adapters/gcs-storage.js";
import type { NotificationPublisher } from "./adapters/pubsub-publisher.js";
import { PubSubNotificationPublisher } from "./adapters/pubsub-publisher.js";
import type { WorkerConfig } from "./config.js";

// ---------------------------------------------------------------------------
// Deps & builder
// ---------------------------------------------------------------------------

export interface PipelineDeps {
	pipeline: InvoicePipeline;
	storage: GcsFileStorage;
	ocrClient: OcrServiceClient;
	notificationPublisher: NotificationPublisher;
	supabase: SupabaseClientManager;
	invoiceRepo: InvoiceRepository;
	lineItemRepo: LineItemRepository;
	processingJobRepo: ProcessingJobRepository;
}

export function buildPipeline(config: WorkerConfig): PipelineDeps {
	// Supabase + repos
	const supabase = new SupabaseClientManager(
		config.supabaseUrl,
		config.supabaseSecretKey,
	);
	const invoiceRepo = new InvoiceRepository(supabase);
	const lineItemRepo = new LineItemRepository(supabase);
	const processingJobRepo = new ProcessingJobRepository(supabase);
	const fieldRepo = new OrgCanonicalFieldRepository(supabase);
	const mappingRepo = new OrgTermMappingRepository(supabase);
	const categoryRepo = new OrgCategoryRepository(supabase);
	const ruleRepo = new OrgCategoryRuleRepository(supabase);
	const settingsRepo = new OrgNormalizationSettingsRepository(supabase);
	const sysFieldRepo = new SystemCanonicalFieldRepository(supabase);
	const sysMappingRepo = new SystemTermMappingRepository(supabase);
	const sysCategoryRepo = new SystemCategoryRepository(supabase);
	const sysRuleRepo = new SystemCategoryRuleRepository(supabase);
	const sysSettingsRepo = new SystemNormalizationSettingsRepository(supabase);

	// Phase 5b — merged (system ∪ org) canonical-fields + alias aggregation,
	// sent to OCR on every invoice run so Gemini uses the dynamic schema.
	const canonicalFieldsRepo = new CanonicalFieldsRepository(supabase);

	// Adapters
	const storage = new GcsFileStorage({
		bucketName: config.gcsBucketName,
		projectId: config.gcpProjectId,
		timeout: config.timeoutGcs * 1000,
		maxRetries: config.adapterMaxRetries,
	});

	const ocrClient = new OcrServiceClient({
		baseUrl: config.ocrServiceUrl,
		timeoutMs: config.timeoutVisionOcr * 1000,
	});

	const notificationPublisher = new PubSubNotificationPublisher(
		config.gcpProjectId,
	);

	// Normalization engine (shared by NormalizeStep)
	const normalizationEngine = new NormalizationEngine();

	// Phase 0b — in-memory context passed from SmartExtract to NormalizeStep
	// (carries canonical_extraction + per-line canonicals without DB round-trip).
	const stepContext = new StepContext();

	// Real pipeline steps — Phase 0b deletions:
	//   RotatePdfStep (dead no-op; OCR handles rotation)
	//   ValidateStep  (folded into NormalizeStep)
	const steps = [
		new SmartExtractStep(
			ocrClient,
			invoiceRepo,
			lineItemRepo,
			stepContext,
			canonicalFieldsRepo,
		),
		new VerifyDocumentStep(invoiceRepo),
		new DuplicateCheckStep(invoiceRepo),
		new ClassifyStep(ocrClient, lineItemRepo),
		new NormalizeStep(
			{
				invoiceRepo,
				lineItemRepo,
				fieldRepo,
				mappingRepo,
				categoryRepo,
				ruleRepo,
				settingsRepo,
				sysFieldRepo,
				sysMappingRepo,
				sysCategoryRepo,
				sysRuleRepo,
				sysSettingsRepo,
			},
			normalizationEngine,
			stepContext,
		),
	];

	const pipeline = new InvoicePipeline({
		steps,
		invoiceRepo,
		jobRepo: processingJobRepo,
		stepTimeout: config.timeoutStep * 1000,
		staleLockMinutes: config.staleLockMinutes,
	});

	return {
		pipeline,
		storage,
		ocrClient,
		notificationPublisher,
		supabase,
		invoiceRepo,
		lineItemRepo,
		processingJobRepo,
	};
}
