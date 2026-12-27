"use client";

import { useDocumentTitle } from "@/lib/use-document-title";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Shield, Sparkles, Zap } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import AppLogo from "@/components/ui/AppLogo";
import ThemeToggle from "@/components/ui/ThemeToggle";
import { getCareerFlowAppUrl, googleLoginUrl } from "@/lib/apps-client";

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden>
      <path
        fill="currentColor"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="currentColor"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="currentColor"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="currentColor"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function LoginPanel() {
  const authError = useSearchParams().get("error");
  const [loading, setLoading] = useState(false);

  // Cancelling Google and pressing Back restores this page from bfcache with the spinner still on.
  useEffect(() => {
    const reset = () => setLoading(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  return (
    <Card padded={false} className="animate-scale-in p-4 sm:p-5">
      <div className="mb-4 text-center">
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-brand/20 bg-brand/10 px-2.5 py-0.5 text-xs font-medium text-brand">
          <Sparkles className="h-3 w-3" aria-hidden />
          Shared platform login
        </div>
        <h2 className="text-lg font-bold text-[var(--foreground)]">Sign in</h2>
        <p className="mt-0.5 text-xs text-[var(--muted)] sm:text-sm">Works in GrowthHub and CareerFlow</p>
      </div>

      {authError && (
        <div className="mb-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          Sign-in failed. Please try again.
        </div>
      )}

      <Button
        type="button"
        variant="secondary"
        className="w-full"
        onClick={() => {
          setLoading(true);
          window.location.href = googleLoginUrl();
        }}
        disabled={loading}
      >
        {loading ? (
          "Connecting..."
        ) : (
          <>
            <GoogleIcon />
            Continue with Google
          </>
        )}
      </Button>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-2">
          <Zap className="h-3 w-3 shrink-0 text-brand" aria-hidden />
          <span className="text-xs font-medium text-[var(--foreground)]">One login</span>
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-2">
          <Shield className="h-3 w-3 shrink-0 text-success" aria-hidden />
          <span className="text-xs font-medium text-[var(--foreground)]">Two apps</span>
        </div>
      </div>
    </Card>
  );
}

export default function LoginPage() {
  useDocumentTitle("Sign in");
  return (
    <div className="login-shell flex flex-col">
      <header className="flex shrink-0 items-center justify-between px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2.5">
          <AppLogo size="sm" />
          <span className="text-sm font-bold text-[var(--foreground)]">GrowthHub</span>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href={getCareerFlowAppUrl()}
            className="hidden text-xs font-medium text-[var(--muted)] hover:text-brand sm:inline"
          >
            CareerFlow
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col justify-center px-4 pb-4 sm:px-6">
        <Suspense
          fallback={
            <Card padded={false} className="p-5">
              <div className="flex justify-center py-8">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand/30 border-t-brand" />
              </div>
            </Card>
          }
        >
          <LoginPanel />
        </Suspense>
      </main>
    </div>
  );
}
