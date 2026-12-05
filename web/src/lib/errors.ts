import { toast } from 'sonner'
import { ApiError } from './http'

/** A sentence a person can act on, for any error. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 403:
        return 'Only admins can do this.'
      case 429:
        return 'Too many requests. Please wait a moment and try again.'
      case 503:
        return 'The server is busy. Your change was not saved; please try again.'
    }
    return error.message
  }
  return 'Something went wrong.'
}

/** Show an error as a toast, with the trace id so it can be found in Grafana. */
export function toastError(error: unknown) {
  toast.error(errorMessage(error), {
    description: error instanceof ApiError && error.status >= 500 ? `Trace ID: ${error.traceId}` : undefined,
  })
}
