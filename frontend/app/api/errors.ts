/** An API failure in one shape, whichever way FastAPI reported it. Messages are safe to show. */
export class ApiError extends Error {
  status: number
  fieldErrors: Record<string, string>

  constructor(status: number, message: string, fieldErrors: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

/** The login is gone: the refresh token expired, was revoked or was never there. */
export class SessionExpiredError extends Error {}

export async function readApiError(response: Response): Promise<ApiError> {
  if (response.status >= 500) {
    return new ApiError(502, 'The server had a problem. Please try again.')
  }
  let detail: unknown
  try {
    detail = ((await response.json()) as { detail?: unknown }).detail
  } catch {
    // Not JSON: use the generic message below.
  }
  if (typeof detail === 'string') return new ApiError(response.status, detail)
  if (!Array.isArray(detail)) return new ApiError(response.status, 'The request failed.')

  // Pydantic: [{ loc: ['body', 'phone'], msg: '...' }]
  let fieldErrors: Record<string, string> = {}
  let messages: string[] = []
  for (let issue of detail as { loc?: unknown[]; msg?: unknown }[]) {
    let message = String(issue.msg ?? 'Invalid value').replace(/^Value error, /, '')
    let field = issue.loc?.[1]
    if (typeof field === 'string') {
      fieldErrors[field] ??= message
      message = `${field.replaceAll('_', ' ')}: ${message}`
    }
    messages.push(message)
  }
  return new ApiError(response.status, messages.join('. '), fieldErrors)
}
