/**
 * Pipeline builder — wires repos, adapters, and the real pipeline steps.
 *
 * Uses the ported pipeline from @invoiceprocessor/invoice end-to-end:
 * RotatePdf → SmartExtract → VerifyDocument → DuplicateCheck → Validate →
 * Classify → Normalize. Replaces the previous stub-step scaffolding.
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
		new SmartExtractStep(ocrClient, invoiceRepo, lineItemRepo, stepContext),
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
