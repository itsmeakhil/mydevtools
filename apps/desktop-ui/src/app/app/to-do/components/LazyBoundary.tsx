"use client";

import React from "react";
import { useTranslations } from "use-intl";

function LoadFailed() {
  const t = useTranslations("Tasks.lazy");
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-3 py-8 px-4 text-center">
      <p className="text-sm text-muted-foreground">{t("loadFailed")}</p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="text-sm font-medium text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
      >
        {t("reload")}
      </button>
    </div>
  );
}

interface LazyBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

interface LazyBoundaryState {
  error: Error | null;
}

export class LazyBoundary extends React.Component<LazyBoundaryProps, LazyBoundaryState> {
  state: LazyBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("LazyBoundary caught error:", error, info);
  }

  reset = () => this.setState({ error: null });

  render() {
    if (this.state.error) {
      if (this.props.fallback) return this.props.fallback;
      return <LoadFailed />;
    }
    return this.props.children;
  }
}
