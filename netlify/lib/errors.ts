/** An error whose message is safe and useful to show in the UI. */
export class DummyError extends Error {}

/** Tokens used so far by one dummy, including failed attempts. */
export interface TokenTally {
  input: number;
  output: number;
}

/** The provider can't be used at all (no access or no connection), so a fallback model may take over. */
export class ProviderUnavailable extends DummyError {}
