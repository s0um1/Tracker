"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useUser } from "@/components/providers/UserProvider";
import Sidebar from "./Sidebar";
import MobileNav from "./MobileNav";
import KeyboardShortcuts from "./KeyboardShortcuts";
import { AppShellSkeleton } from "@/components/ui/StateViews";
import ThemeToggle from "@/components/ui/ThemeToggle";
import GroupSwitcher from "./GroupSwitcher";
import { getHomePath } from "@/lib/home";

const PUBLIC_PATHS = ["/login"];
const ONBOARDING_PATH = "/onboarding";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading } = useUser();
  const router = useRouter();
  const pathname = usePathname();

  const isPublic = PUBLIC_PATHS.includes(pathname);
  const isOnboarding = pathname === ONBOARDING_PATH;
  // Accounts from the old code sign-in have no email, and Google can only find them once they add one.
  const needsEmail = Boolean(user && !user.isGuest && user.onboardingComplete && !user.email);

  useEffect(() => {
    if (loading) return;
    if (!user && !isPublic) {
      router.replace("/login");
    } else if (user && isPublic) {
      router.replace(getHomePath(user));
    } else if (user && !user.onboardingComplete && !isOnboarding) {
      router.replace(ONBOARDING_PATH);
    } else if (user?.onboardingComplete && isOnboarding) {
      router.replace(getHomePath(user));
    } else if (needsEmail && pathname !== "/settings") {
      router.replace("/settings");
    }
  }, [user, loading, isPublic, isOnboarding, needsEmail, pathname, router]);

  if (loading && !isPublic && !isOnboarding) {
    return <AppShellSkeleton />;
  }

  if (isPublic || isOnboarding) {
    return <>{children}</>;
  }

  if (!user) return null;

  return (
    <div className="fixed inset-0 flex overflow-hidden">
      <a href="#app-main" className="skip-link">
        Skip to content
      </a>
      <Sidebar />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex shrink-0 items-center justify-end gap-2 px-4 pt-3 sm:px-6 sm:pt-4 lg:hidden">
          <GroupSwitcher className="min-w-0 flex-1" />
          <ThemeToggle />
        </div>
        {needsEmail && (
          <div role="alert" className="mx-4 mb-2 mt-2 shrink-0 rounded-lg border border-brand/30 bg-brand/10 px-3 py-2 text-center text-sm text-[var(--foreground)] sm:mx-6">
            Add your Google account&apos;s email and save your profile. You will need it to sign in from now on.
          </div>
        )}
        {user.isGuest && (
          <div className="mx-4 mb-2 mt-2 shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-center text-xs sm:text-sm text-amber-800 sm:mx-6 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            Demo mode — shared sample data<span className="hidden sm:inline"> across all tabs. Changes are shared with other demo visitors.</span>
          </div>
        )}
        <main
          id="app-main"
          tabIndex={-1}
          className="min-h-0 flex-1 focus:outline-none overflow-y-auto px-4 py-6 pb-24 sm:px-6 lg:px-8 lg:pb-8 lg:pt-8"
        >
          {/* Remount the page when the active group changes so filters/selection from the old group never carry over. */}
          <div key={user.activeGroupId ?? "none"} className="mx-auto max-w-6xl">
            {children}
          </div>
        </main>
        <MobileNav />
        <KeyboardShortcuts />
      </div>
    </div>
  );
}
