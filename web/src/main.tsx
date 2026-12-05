import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Toaster } from './components/ui/sonner'
import { AuthProvider } from './lib/auth'
import { ApiError } from './lib/http'
import { startTelemetry } from './lib/telemetry'
import './index.css'

// In development there is no collector, so spans are recorded but not sent.
startTelemetry(import.meta.env.DEV ? undefined : '/otlp/v1/traces')

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      // The HTTP client already retries busy/rate-limited responses; don't retry other API errors.
      retry: (failureCount, error) => !(error instanceof ApiError) && failureCount < 2,
    },
    // Mutation errors are shown where they happen: inline in forms (<FormError>),
    // or as a toast for one-click actions like delete (onError: toastError).
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <App />
        <Toaster richColors position="top-right" />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
