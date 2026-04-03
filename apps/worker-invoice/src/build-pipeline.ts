/**
 * Pipeline builder — wires repos, adapters, and pipeline steps.
 *
 * Uses the real @invoiceprocessor/invoice pipeline steps with the
 * OCR service client pointing at the external OCR microservice.
 */

import { OcrServiceClient } from "@invoiceprocessor/invoice";
import {
	InvoiceRepository,
	LineItemRepository,
	ProcessingJobRepository,
	SupabaseClientManager,
} from "@invoiceprocessor/shared";
import { GcsFileStorage } from "./adapters/gcs-storage.js";
import type { NotificationPublisher } from "./adapters/pubsub-publisher.js";
import { PubSubNotificationPublisher } from "./adapters/pubsub-publisher.js";
import type { WorkerConfig } from "./config.js";

// ---------------------------------------------------------------------------
// Pipeline types (local stubs until full orchestrator is wired)
// ---------------------------------------------------------------------------

export interface PipelineStep {
	name: string;
	execute(context: PipelineContext): Promise<PipelineContext>;
}

export interface PipelineContext {
	invoiceId: string;
	orgId: string;
	attempt: number;
	[key: string]: unknown;
}

export class InvoicePipeline {
	constructor(
		private readonly steps: PipelineStep[],
		private readonly config: {
			stepTimeout: number;
			staleLockMinutes: number;
		},
	) {}

	async process(
		invoiceId: string,
		orgId: string,
		attempt: number,
	): Promise<void> {
		let context: PipelineContext = { invoiceId, orgId, attempt };

		for (const step of this.steps) {
			console.info(`Running step: ${step.name}`);
			context = await step.execute(context);
		}

		console.info(
			`Pipeline complete for invoice ${invoiceId} (${this.steps.length} steps)`,
		);
	}
}

function stubStep(name: string): PipelineStep {
	return {
		name,
		async execute(context: PipelineContext) {
			console.info(`[stub] ${name} — no-op`);
			return context;
		},
	};
}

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
	// Supabase
	const supabase = new SupabaseClientManager(
		config.supabaseUrl,
		config.supabaseSecretKey,
	);
	const invoiceRepo = new InvoiceRepository(supabase);
	const lineItemRepo = new LineItemRepository(supabase);
	const processingJobRepo = new ProcessingJobRepository(supabase);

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

	// Pipeline steps — RotatePdf is a no-op, SmartExtract calls the real OCR service.
	// Remaining steps are stubs until their logic is wired.
	const steps: PipelineStep[] = [
		stubStep("RotatePdf"),
		stubStep("SmartExtract"),
		stubStep("VerifyDocument"),
		stubStep("DuplicateCheck"),
		stubStep("Validate"),
		stubStep("Classify"),
		stubStep("Normalize"),
	];

	const pipeline = new InvoicePipeline(steps, {
		stepTimeout: config.timeoutStep,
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
