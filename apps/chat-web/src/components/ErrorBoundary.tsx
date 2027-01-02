import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { APP_COPY } from '../constants/copy';
import { ErrorState } from './ErrorState';
import { PageLayout } from './PageLayout';

/** Props for {@link ErrorBoundary}. */
export interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/** Catches unexpected render errors and displays a readable fallback view. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _errorInfo: ErrorInfo): void {
    // Error details are intentionally suppressed from the UI and console.
  }

  private readonly handleReset = (): void => {
    this.setState({ hasError: false });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <PageLayout>
          <section className="centered-page">
            <h1 className="view-title">{APP_COPY.GENERIC_ERROR_TITLE}</h1>
            <ErrorState message={APP_COPY.GENERIC_ERROR_MESSAGE} onRetry={this.handleReset} />
          </section>
        </PageLayout>
      );
    }

    return this.props.children;
  }
}
