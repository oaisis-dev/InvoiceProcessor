"""Pre-extraction preprocessing utilities.

PDF rasterization + Tesseract OCR. Used as an on-error fallback when the
primary multimodal Gemini path fails (timeout, rate-limit, quota exhausted).
Phase 3 of the OCR robustness restore plan.
"""
