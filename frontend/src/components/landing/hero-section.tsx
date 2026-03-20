import { SectionReveal } from "@/components/ui/section-reveal";

export function HeroSection() {
  return (
    <SectionReveal>
      <div className="relative z-10 mx-auto max-w-7xl px-6 pt-24 pb-16 lg:pt-32 lg:pb-24">
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
          {/* Left: Copy */}
          <div className="text-center lg:text-left">
            {/* Badge */}
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#27653d]/15 bg-[#27653d]/5 px-4 py-2 text-sm text-gray-700 backdrop-blur-sm">
              <svg
                className="h-4 w-4 text-[#27653d]"
                fill="currentColor"
                viewBox="0 0 20 20"
              >
                <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
              </svg>
              Built Exclusively for Restaurants
            </div>

            <h1 className="mb-6 text-4xl font-bold leading-tight tracking-tight text-gray-900 sm:text-5xl lg:text-6xl">
              Stop paying people to type.
              <br />
              <span className="gradient-text">
                AI invoice processing in minutes.
              </span>
            </h1>

            <p className="mx-auto mb-8 max-w-xl text-lg text-gray-600 lg:mx-0">
              Snap a photo of any food invoice. Our AI extracts every line item,
              validates the math, and exports clean data -- ready for your
              accounting system. No manual entry. No errors. No wasted hours.
            </p>

            {/* CTAs */}
            <div className="mb-8 flex flex-col items-center gap-4 sm:flex-row lg:justify-start">
              <a href="#pricing" className="btn-brand">
                Start Now - $100/mo
              </a>
              <a href="#cta" className="btn-glass">
                Book a Demo
              </a>
            </div>

            {/* Trust signals */}
            <div className="flex flex-col items-center gap-4 text-sm text-gray-500 sm:flex-row lg:justify-start">
              <span className="flex items-center gap-1.5">
                <svg
                  className="h-4 w-4 text-[#27653d]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M5 13l4 4L19 7"
                  />
                </svg>
                10-Hour Promise guarantee
              </span>
              <span className="flex items-center gap-1.5">
                <svg
                  className="h-4 w-4 text-[#27653d]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M5 13l4 4L19 7"
                  />
                </svg>
                Setup in 5 min
              </span>
              <span className="flex items-center gap-1.5">
                <svg
                  className="h-4 w-4 text-[#27653d]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M5 13l4 4L19 7"
                  />
                </svg>
                Cancel anytime
              </span>
            </div>
          </div>

          {/* Right: Dashboard Mock */}
          <div className="landing-glass-dark relative overflow-hidden rounded-2xl p-6">
            {/* Window dots */}
            <div className="mb-4 flex items-center gap-2">
              <div className="h-3 w-3 rounded-full bg-red-400/80" />
              <div className="h-3 w-3 rounded-full bg-yellow-400/80" />
              <div className="h-3 w-3 rounded-full bg-green-400/80" />
              <span className="ml-3 text-xs text-white/30">
                InvoiceProcessor Dashboard
              </span>
            </div>

            {/* Stat cards */}
            <div className="mb-4 grid grid-cols-3 gap-3">
              <div className="rounded-lg bg-white/5 p-3">
                <p className="text-[10px] uppercase tracking-wider text-white/40">
                  Monthly COGS
                </p>
                <p className="mt-1 text-lg font-bold text-white">$42,847</p>
              </div>
              <div className="rounded-lg bg-white/5 p-3">
                <p className="text-[10px] uppercase tracking-wider text-white/40">
                  Invoices
                </p>
                <p className="mt-1 text-lg font-bold text-white">1,284</p>
              </div>
              <div className="rounded-lg bg-white/5 p-3">
                <p className="text-[10px] uppercase tracking-wider text-white/40">
                  Errors Caught
                </p>
                <p className="mt-1 text-lg font-bold text-[#27653d]">3</p>
              </div>
            </div>

            {/* COGS Trend Chart */}
            <div className="mb-4 rounded-lg bg-white/5 p-4">
              <p className="mb-2 text-xs text-white/40">COGS Trend</p>
              <svg
                className="h-24 w-full"
                viewBox="0 0 400 100"
                fill="none"
                preserveAspectRatio="none"
              >
                <defs>
                  <linearGradient
                    id="chart-gradient"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor="#27653d" stopOpacity="0.3" />
                    <stop offset="100%" stopColor="#27653d" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path
                  d="M0 80 Q50 70 100 60 T200 40 T300 50 T400 30 V100 H0 Z"
                  fill="url(#chart-gradient)"
                />
                <path
                  d="M0 80 Q50 70 100 60 T200 40 T300 50 T400 30"
                  stroke="#27653d"
                  strokeWidth="2"
                  fill="none"
                />
              </svg>
            </div>

            {/* Recent invoices */}
            <div className="space-y-2">
              <div className="mock-row flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                <div>
                  <p className="text-sm font-medium text-white/80">
                    Sysco Foods
                  </p>
                  <p className="text-xs text-white/40">INV-2024-1847</p>
                </div>
                <span className="text-sm font-semibold text-white">
                  $3,247.80
                </span>
              </div>
              <div className="mock-row flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                <div>
                  <p className="text-sm font-medium text-white/80">
                    Pacific Fresh
                  </p>
                  <p className="text-xs text-white/40">INV-2024-1846</p>
                </div>
                <span className="text-sm font-semibold text-white">
                  $1,856.20
                </span>
              </div>
              <div className="mock-row flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                <div>
                  <p className="text-sm font-medium text-white/80">
                    Valley Wine Co.
                  </p>
                  <p className="text-xs text-white/40">INV-2024-1845</p>
                </div>
                <span className="text-sm font-semibold text-white">
                  $892.40
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </SectionReveal>
  );
}
