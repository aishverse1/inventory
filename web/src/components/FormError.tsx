import { Alert, AlertDescription } from '@/components/ui/alert'
import { errorMessage } from '@/lib/errors'
import { ApiError } from '@/lib/http'

/** Shows why a form was rejected, including each invalid field (422 responses). */
export function FormError({ error }: { error: unknown }) {
  if (!error) return null
  const details = error instanceof ApiError ? error.details : undefined
  return (
    <Alert variant="destructive">
      <AlertDescription>
        <p>{errorMessage(error)}</p>
        {details && details.length > 0 && (
          <ul className="mt-1 list-disc pl-4">
            {details.map((detail) => (
              <li key={detail.path + detail.message}>
                {detail.path ? <strong>{detail.path}: </strong> : null}
                {detail.message}
              </li>
            ))}
          </ul>
        )}
      </AlertDescription>
    </Alert>
  )
}
