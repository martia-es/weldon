/** Port: the user's own configuration, outside any project. */
export interface UserSettings {
  /** Where each thing is saved, to tell the user. */
  paths: { dir: string; keys: string; personal: string };
  savedKeys(): Record<string, string | undefined>;
  /** `local` describes a server of the user's own. */
  saveModel(model: string, local?: { base_url: string; api_key_env?: string }): void;
  saveKey(name: string, key: string): void;
  hasPersonalMethodology(): boolean;
  writePersonalMethodology(content: string): void;
}
