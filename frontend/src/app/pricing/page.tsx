"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@clerk/nextjs";

import type { SubscriptionPlan } from "@/types/database";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

function formatPrice(cents: number): string {
  if (cents === 0) return "Free";
  return `$${(cents / 100).toFixed(0)}/mo`;
}

function PlanCard({
  plan,
  isAuthenticated,
}: {
  plan: SubscriptionPlan;
  isAuthenticated: boolean;
}) {
  const isEnterprise = plan.tier === "enterprise";
  const isFree = plan.price_cents === 0 && !isEnterprise;

  async function handleUpgrade() {
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: plan.id }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      }
    } catch {
      // Network error — silently fail
    }
  }

  return (
    <Card
      className={
        plan.tier === "pro"
          ? "border-primary shadow-lg"
          : undefined
      }
    >
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>{plan.display_name}</CardTitle>
          {plan.tier === "pro" && (
            <Badge variant="default">Popular</Badge>
          )}
        </div>
        <CardDescription className="text-2xl font-bold">
          {isEnterprise ? "Custom" : formatPrice(plan.price_cents)}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2 text-sm">
          {(plan.features as string[]).map((feature, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="text-primary mt-0.5">&#10003;</span>
              <span>{feature}</span>
            </li>
          ))}
        </ul>
      </CardContent>
      <CardFooter>
        {isEnterprise ? (
          <Button
            variant="outline"
            className="w-full"
            onClick={() => {
              const el = document.getElementById("contact-form");
              el?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            Contact Us
          </Button>
        ) : isFree ? (
          <Button
            variant="outline"
            className="w-full"
            asChild
          >
            <Link href="/sign-up">Get Started</Link>
          </Button>
        ) : (
          <Button
            className="w-full"
            disabled={!isAuthenticated}
            onClick={handleUpgrade}
          >
            {isAuthenticated ? "Upgrade" : "Sign up to upgrade"}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}

function ContactForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await fetch("/api/billing/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, message }),
      });
      if (res.ok) setSubmitted(true);
    } catch {
      // Network error — silently fail
    }
  }

  if (submitted) {
    return (
      <p className="text-center text-muted-foreground py-8">
        Thank you! We&apos;ll be in touch soon.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 max-w-md mx-auto">
      <input
        type="text"
        placeholder="Your name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
        className="w-full rounded-md border px-3 py-2 text-sm"
      />
      <input
        type="email"
        placeholder="Work email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
        className="w-full rounded-md border px-3 py-2 text-sm"
      />
      <textarea
        placeholder="Tell us about your needs"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        rows={3}
        className="w-full rounded-md border px-3 py-2 text-sm"
      />
      <Button type="submit" className="w-full">
        Send
      </Button>
    </form>
  );
}

export default function PricingPage() {
  const { isSignedIn } = useAuth();
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"individual" | "teams">("individual");

  useEffect(() => {
    fetch("/api/billing/plans")
      .then((res) => {
        if (!res.ok) throw new Error("Failed to fetch plans");
        return res.json();
      })
      .then((data) => setPlans(data.plans ?? []))
      .finally(() => setLoading(false));
  }, []);

  const individualPlans = plans.filter(
    (p) => p.workspace_type === "individual"
  );
  const orgPlans = plans.filter(
    (p) => p.workspace_type === "organization"
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">Loading plans...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto max-w-5xl px-4 py-16">
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold tracking-tight mb-4">
            Simple, transparent pricing
          </h1>
          <p className="text-lg text-muted-foreground">
            Choose the plan that fits your business
          </p>
        </div>

        <div className="flex justify-center mb-8">
          <div className="inline-flex rounded-lg border p-1">
            <button
              type="button"
              onClick={() => setTab("individual")}
              className={`rounded-md px-4 py-2 text-sm font-medium transition-colors ${
                tab === "individual"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              For Individuals
            </button>
            <button
              type="button"
              onClick={() => setTab("teams")}
              className={`rounded-md px-4 py-2 text-sm font-medium transition-colors ${
                tab === "teams"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              For Teams
            </button>
          </div>
        </div>

        {tab === "individual" ? (
          <div className="grid gap-6 md:grid-cols-2 max-w-3xl mx-auto">
            {individualPlans.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                isAuthenticated={!!isSignedIn}
              />
            ))}
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-3 max-w-4xl mx-auto">
            {orgPlans.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                isAuthenticated={!!isSignedIn}
              />
            ))}
          </div>
        )}

        <div id="contact-form" className="mt-20">
          <h2 className="text-2xl font-bold text-center mb-6">
            Enterprise inquiries
          </h2>
          <ContactForm />
        </div>
      </div>
    </div>
  );
}
