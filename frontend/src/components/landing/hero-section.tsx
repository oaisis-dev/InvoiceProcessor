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
          <div className="relative">
            <div className="pointer-events-none absolute -inset-8 rounded-3xl bg-gradient-to-br from-[#27653d]/10 via-[#27653d]/5 to-transparent blur-2xl" />
            <div className="landing-glass-heavy relative p-5">
              {/* Window chrome */}
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-red-400/70" />
                  <div className="h-3 w-3 rounded-full bg-yellow-400/70" />
                  <div className="h-3 w-3 rounded-full bg-green-400/70" />
                </div>
                <span className="text-[11px] font-medium text-gray-600">
                  Invoice Intelligence Dashboard
                </span>
              </div>

              {/* Stat cards */}
              <div className="mb-4 grid grid-cols-3 gap-3">
                <div className="landing-glass-subtle p-3 text-center">
                  <div className="mb-1 text-[11px] text-gray-600">Monthly COGS</div>
                  <div className="text-lg font-bold text-gray-800">$42,847</div>
                  <div className="text-[10px] font-semibold text-green-700">-4.2%</div>
                </div>
                <div className="landing-glass-subtle p-3 text-center">
                  <div className="mb-1 text-[11px] text-gray-600">Invoices</div>
                  <div className="text-lg font-bold text-gray-800">1,284</div>
                  <div className="text-[10px] font-semibold text-[#27653d]">Processed</div>
                </div>
                <div className="landing-glass-subtle p-3 text-center">
                  <div className="mb-1 text-[11px] text-gray-600">Errors Caught</div>
                  <div className="text-lg font-bold text-gray-800">3</div>
                  <div className="text-[10px] font-semibold text-amber-700">Flagged</div>
                </div>
              </div>

              {/* COGS Trend Chart */}
              <div className="landing-glass-subtle mb-4 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-gray-600">COGS Trend -- 6 Months</span>
                  <span className="landing-glass-subtle rounded-full px-2 py-0.5 text-[10px] font-semibold text-[#27653d]">Food 32%</span>
                </div>
                <svg viewBox="0 0 300 60" className="h-12 w-full">
                  <defs>
                    <linearGradient id="cg" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="rgba(39,101,61,0.20)" />
                      <stop offset="100%" stopColor="rgba(39,101,61,0)" />
                    </linearGradient>
                  </defs>
                  <path d="M0,45 Q30,40 60,38 T120,32 T180,28 T240,18 T300,22" fill="none" stroke="#27653D" strokeWidth="2" strokeLinecap="round" />
                  <path d="M0,45 Q30,40 60,38 T120,32 T180,28 T240,18 T300,22 V60 H0 Z" fill="url(#cg)" />
                </svg>
              </div>

              {/* Recent invoices */}
              <div className="space-y-2">
                <div className="mb-1 text-[11px] font-medium text-gray-600">Recent Invoices</div>
                <div className="landing-glass-subtle mock-row flex items-center justify-between rounded-xl p-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#27653d]/10 text-[10px] font-bold text-[#27653d]">SF</div>
                    <div>
                      <div className="text-xs font-medium text-gray-700">Sysco Foods</div>
                      <div className="text-[10px] text-gray-500">Feb 22, 2026</div>
                    </div>
                  </div>
                  <div className="text-xs font-semibold text-gray-700">$3,247.80</div>
                </div>
                <div className="landing-glass-subtle mock-row flex items-center justify-between rounded-xl p-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-green-100 text-[10px] font-bold text-green-700">PF</div>
                    <div>
                      <div className="text-xs font-medium text-gray-700">Pacific Fresh</div>
                      <div className="text-[10px] text-gray-500">Feb 21, 2026</div>
                    </div>
                  </div>
                  <div className="text-xs font-semibold text-gray-700">$1,856.20</div>
                </div>
                <div className="landing-glass-subtle mock-row flex items-center justify-between rounded-xl p-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100 text-[10px] font-bold text-amber-700">VW</div>
                    <div>
                      <div className="text-xs font-medium text-gray-700">Valley Wine Co.</div>
                      <div className="text-[10px] text-gray-500">Feb 20, 2026</div>
                    </div>
                  </div>
                  <div className="text-xs font-semibold text-gray-700">$892.40</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </SectionReveal>
  );
}
