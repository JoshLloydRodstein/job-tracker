export const VALID_STATUSES = [
  'prospective',
  'applied',
  'screening',
  'interview',
  'offer',
  'rejected',
  'withdrawn'
];

/**
 * JobStore is the contract every storage backend must satisfy. Application
 * code (REST routes, MCP tools) only ever talks to this interface -- it
 * never touches a file, a database driver, or a connection string directly.
 * That's what makes swapping the backend later (e.g. to MongoDB) a change
 * confined to one new file, not a rewrite of the app.
 *
 * Implementations:
 *   - FileJobStore   (./fileStore.js)  -- current default, JSON on disk
 *   - MongoJobStore  (not yet built)   -- see README "Data layer roadmap"
 *
 * Every method is async so a future network-backed implementation (Mongo,
 * DynamoDB, Firestore, etc.) is a drop-in replacement with no interface
 * changes required.
 */
export class JobStore {
  async list(_filter) { throw new Error('list() not implemented'); }
  async get(_id) { throw new Error('get() not implemented'); }
  async add(_fields) { throw new Error('add() not implemented'); }
  async update(_id, _fields) { throw new Error('update() not implemented'); }
  async delete(_id) { throw new Error('delete() not implemented'); }
}

export function validateStatus(status) {
  if (status && !VALID_STATUSES.includes(status)) {
    throw new Error(`Invalid status "${status}". Must be one of: ${VALID_STATUSES.join(', ')}`);
  }
}
