export async function fetchWithTimeout(
  url: string,
  options: Omit<RequestInit, 'signal'> = {},
  timeoutMs = 20000,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted)
      throw new Error('The server took too long to respond. Please try again.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function readApiResponse(response: Response, redirectOnExpiry = false) {
  if (response.status === 401 && redirectOnExpiry && typeof window !== 'undefined') {
    window.location.href = '/login';
    throw new Error('Your session has expired. Please sign in again.');
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('The server returned an unreadable response. Please refresh and try again.');
  }
  if (!response.ok)
    throw new Error(
      typeof data?.error === 'string'
        ? data.error
        : 'The request could not be completed. Please try again.',
    );
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new Error('The server returned an invalid response. Please refresh and try again.');
  return data;
}
