export { JobStore, validateStatus, VALID_STATUSES } from './JobStore.js';
import { FileJobStore } from './fileStore.js';

/**
 * Selects a JobStore implementation based on the JOB_STORE_TYPE env var.
 * Defaults to "file". This is the ONLY place that needs to change when a
 * new backend (e.g. "mongo") is added.
 */
export function createJobStore(env = process.env) {
  const type = env.JOB_STORE_TYPE || 'file';
  switch (type) {
    case 'file':
      return new FileJobStore({ dataPath: env.JOB_TRACKER_DATA_PATH });
    case 'mongo':
      throw new Error(
        'JOB_STORE_TYPE=mongo is not implemented yet. See README "Data layer roadmap" ' +
        'for the planned MongoJobStore -- it will follow this same JobStore interface.'
      );
    default:
      throw new Error(`Unknown JOB_STORE_TYPE "${type}". Valid options: file, mongo (planned).`);
  }
}
