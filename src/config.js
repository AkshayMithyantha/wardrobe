// The only two values you edit by hand (README, step 4).
// The client ID is public by design; it is safe in a public repo.
export const CLIENT_ID = '624033578485-ote67imbt8iv5pje2032ch2v0nuul9f9.apps.googleusercontent.com';
export const OWNER_EMAIL = 'akshaymithyantha@gmail.com';

export const APP_VERSION = '0.1.0 · Milestone 1';

export const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
];

// Scopes the app cannot work without (Google lets you untick these on the consent screen).
export const REQUIRED_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
];

const PLACEHOLDER_EMAIL = 'your.name@gmail.com';
const CLIENT_ID_PATTERN = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function configProblems() {
  const problems = [];
  if (!CLIENT_ID_PATTERN.test(CLIENT_ID)) {
    problems.push('CLIENT_ID is not a Google OAuth client ID yet. It looks like 123456789012-abc123.apps.googleusercontent.com.');
  }
  if (OWNER_EMAIL === PLACEHOLDER_EMAIL || !EMAIL_PATTERN.test(OWNER_EMAIL)) {
    problems.push('OWNER_EMAIL is still the placeholder. Put your own Google account email there.');
  }
  return problems;
}
