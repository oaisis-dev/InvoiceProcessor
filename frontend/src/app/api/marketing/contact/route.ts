import { NextResponse } from "next/server";

const ALLOWED_ORIGINS = [
  "https://app.oaisis.ai",
  "https://www.invoiceoasis.com",
  "https://invoiceoasis.com",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

function corsHeaders(origin: string | null) {
  const allowed = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

export async function OPTIONS(request: Request) {
  const origin = request.headers.get("origin");
  return new NextResponse(null, { status: 204, headers: corsHeaders(origin) });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);

  try {
    const body = await request.json();
    const { name, businessName, email, message, demoRequested } = body as {
      name?: string;
      businessName?: string;
      email?: string;
      message?: string;
      demoRequested?: boolean;
    };

    // Validate required fields
    const trimmedName = (name ?? "").trim();
    const trimmedBiz = (businessName ?? "").trim();
    const trimmedEmail = (email ?? "").trim().toLowerCase();

    if (!trimmedName || !trimmedBiz || !trimmedEmail) {
      return NextResponse.json(
        { error: "Name, business name, and email are required." },
        { status: 400, headers }
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return NextResponse.json(
        { error: "Please enter a valid email address." },
        { status: 400, headers }
      );
    }

    // Limit message length to prevent abuse
    const trimmedMessage = (message ?? "").trim().slice(0, 5000);

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      console.error("RESEND_API_KEY is not configured");
      return NextResponse.json(
        { error: "Email service not configured." },
        { status: 500, headers }
      );
    }

    // Dynamic import to avoid errors when resend is not installed
    const { Resend } = await import("resend");
    const resend = new Resend(apiKey);

    const textBody = [
      `Name: ${trimmedName}`,
      `Business: ${trimmedBiz}`,
      `Email: ${trimmedEmail}`,
      trimmedMessage ? `Message: ${trimmedMessage}` : "",
      `Demo requested: ${demoRequested ? "Yes" : "No"}`,
      `Submitted: ${new Date().toISOString()}`,
    ]
      .filter(Boolean)
      .join("\n");

    const result = await resend.emails.send({
      from: "Invoice Intelligence <noreply@openoaisis.com>",
      to: "agent@openoaisis.com",
      cc: "chris@openoaisis.com",
      replyTo: trimmedEmail,
      subject: demoRequested
        ? `Demo Request from ${trimmedName} at ${trimmedBiz}`
        : `Contact from ${trimmedName} at ${trimmedBiz}`,
      text: textBody,
    });

    return NextResponse.json(
      { ok: true, id: result.data?.id ?? null },
      { headers }
    );
  } catch (err) {
    console.error("Contact form error:", err);
    return NextResponse.json(
      { error: "Failed to send message. Please try again." },
      { status: 500, headers }
    );
  }
}
