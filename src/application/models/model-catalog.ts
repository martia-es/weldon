/** Port: what the setup needs to know about models. */
export interface ModelCatalog {
  models(providerId: string): readonly { id: string; cost: { input: number; output: number } }[];
  /** Tries the saved configuration. Returns the error, if any. */
  test(): Promise<string | undefined>;
}
