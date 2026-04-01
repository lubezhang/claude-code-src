// Stub: filePersistence types (not included in source snapshot)
export interface FilePersistenceOptions {
  path: string;
}
export type FilePersistenceState = Record<string, unknown>;
export const DEFAULT_UPLOAD_CONCURRENCY = 5;
export const FILE_COUNT_LIMIT = 1000;
export const OUTPUTS_SUBDIR = 'outputs';
export interface FailedPersistence {
  file: string;
  error: string;
}
export interface FilesPersistedEventData {
  count: number;
}
export interface PersistedFile {
  path: string;
  size: number;
}
export type TurnStartTime = number;
