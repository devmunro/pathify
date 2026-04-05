import React, { Component, ErrorInfo, ReactNode } from "react";
import { ErrorState } from "./ErrorState";
import { logger } from "@/utils/logger";

interface Props {
  children?: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
}

/**
 * Standard React Error Boundary component to catch rendering errors.
 * Surfaces a user-friendly ErrorState UI if a crash occurs.
 */
export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false
  };

  public static getDerivedStateFromError(_: Error): State {
    // Update state so the next render will show the fallback UI.
    return { hasError: true };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    logger.error("Uncaught render error", { error, errorInfo });
  }

  public render() {
    if (this.state.hasError) {
      return this.props.fallback || (
        <ErrorState 
          title="App Crash Detected" 
          message="We encountered an unexpected error. Please restart the app and try again."
          onRetry={() => this.setState({ hasError: false })}
          icon="bug-outline"
        />
      );
    }

    return this.props.children;
  }
}
