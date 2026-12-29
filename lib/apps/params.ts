export function validPkceChallenge(value: string) {
  return /^[A-Za-z0-9_-]{43,128}$/.test(value);
}

export function validOAuthState(value: string) {
  return /^[\x21-\x7E]{8,512}$/.test(value);
}
