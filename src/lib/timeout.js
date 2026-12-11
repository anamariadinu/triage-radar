// A Jira request that never answers must not hold the resolver until the function
// itself times out: the person would see a generic failure instead of what happened.
export const REQUEST_TIMEOUT_MS = 8000;

export function withTimeout(promise, ms = REQUEST_TIMEOUT_MS, label = 'Jira request') {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 100) / 10}s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
