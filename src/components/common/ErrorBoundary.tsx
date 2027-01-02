import { Component, type ErrorInfo, type ReactNode } from 'react'
import { PageNotice } from '@components/common/PageNotice'
import { button } from '@components/ui/styles'

export interface ErrorBoundaryProps {
  children: ReactNode
  fallback?: ReactNode
}

export interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
  errorInfo: ErrorInfo | null
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = {
    hasError: false,
    error: null,
    errorInfo: null,
  }

  public static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error }
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error in component tree:', error, errorInfo)
    this.setState({ errorInfo })
  }

  private handleReload = () => {
    window.location.reload()
  }

  public override render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback
      }

      const detail = this.state.error?.message || ''
      return (
        <PageNotice
          fullScreen
          title="Something broke"
          actions={
            <>
              <button type="button" onClick={this.handleReload} className={button('main')}>
                Reload page
              </button>
              <a href={`${import.meta.env.BASE_URL}dashboard`} className={button()}>
                Go to dashboard
              </a>
            </>
          }
        >
          Your saved entries are safe. Reload and try again.
          {detail && (
            <details className="mt-3 text-xs text-slate-500">
              <summary className="cursor-pointer">Details for support</summary>
              <p className="mt-1 break-words font-id">{detail}</p>
            </details>
          )}
        </PageNotice>
      )
    }

    return this.props.children
  }
}

export default ErrorBoundary
