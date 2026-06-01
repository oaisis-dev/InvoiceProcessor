// All values pulled from the real Invoice Intelligence screenshots.

export const HERO = {
  vendor: "American Waste Removal, Inc.",
  file: "American Waste Removal.pdf",
  invoiceNumber: "171109",
  invoiceDate: "02 / 05 / 2025",
  terms: "Net 30 Days",
  currency: "USD",
  lineItems: [
    { code: "01", name: "Clean Grease Trap", qty: 1, price: 172.73, total: 172.73 },
    { code: "02", name: "Fuel Surcharge", qty: 1, price: 5.0, total: 5.0 },
  ],
  subtotal: 177.73,
  tax: 10.69,
  total: 188.42,
  // staged discrepancy: the figure printed on the document
  statedTotal: 198.42,
};

export const INVOICES = [
  { vendor: "Sysco North Texas", num: "695212736", amount: "$5,266.92", date: "Apr 1, 2025", status: "review" },
  { vendor: "SYSCO ATLANTA LLC", num: "C15557433", amount: "$2,211.73", date: "Apr 2, 2025", status: "review" },
  { vendor: "American Waste Removal, Inc.", num: "171109", amount: "$188.42", date: "Feb 5, 2025", status: "review" },
  { vendor: "Staples", num: "6022715451", amount: "$36.00", date: "Jan 25, 2025", status: "review" },
  { vendor: "Segovia Distributing Inc.", num: "893917", amount: "$290.34", date: "Jan 29, 2025", status: "review" },
  { vendor: "NuCO2", num: "78952177", amount: "$336.35", date: "Feb 1, 2025", status: "approved" },
  { vendor: "Cozzini Bros., Inc.", num: "C15557433", amount: "$66.75", date: "Apr 28, 2024", status: "exported" },
] as const;

export const STATS = [
  { value: "$2,000", label: "AP labor saved / mo" },
  { value: "< 60s", label: "per invoice" },
  { value: "$200", label: "errors caught / mo" },
  { value: "10 hrs", label: "saved or it's free" },
];
