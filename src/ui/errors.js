// Turns technical failures into plain sentences with a next step.

export function friendlyMessage(error) {
  const raw = (error && (error.message || String(error))) || 'Unknown error';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return "You're offline. The app needs the internet to load and save; try again once you're connected.";
  }
  const status = error && error.status;
  if (status === 403 && /insufficient|scope|permission/i.test(raw)) {
    return 'Google refused access to your Drive files. Sign out in Settings and sign in again, leaving both Drive boxes ticked.';
  }
  if (status === 429) return 'Google is limiting requests for a moment. Wait a minute and try again.';
  if (status >= 500) return 'Google is having trouble right now. Try again in a minute.';
  if (/Failed to fetch|NetworkError|Could not reach Google/i.test(raw)) {
    return 'Could not reach Google. Check the internet connection and try again.';
  }
  return raw;
}
