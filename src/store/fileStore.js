import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { JobStore, validateStatus } from './JobStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Seed data ships at the repo root so it's easy to find and update.
const SEED_PATH = path.join(__dirname, '..', '..', 'seed-data.json');

function makeId() {
  return 'job_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
}

export class FileJobStore extends JobStore {
  /**
   * @param {{ dataPath?: string }} opts
   *   dataPath defaults to ./data/jobs.json relative to the process's cwd,
   *   which is what gets volume-mounted in both docker-compose and the k8s
   *   PVC. Override with JOB_TRACKER_DATA_PATH for any other layout.
   */
  constructor({ dataPath } = {}) {
    super();
    this.dataPath = dataPath || path.join(process.cwd(), 'data', 'jobs.json');
  }

  _ensureDataFile() {
    if (!fs.existsSync(this.dataPath)) {
      fs.mkdirSync(path.dirname(this.dataPath), { recursive: true });
      if (fs.existsSync(SEED_PATH)) {
        fs.copyFileSync(SEED_PATH, this.dataPath);
      } else {
        fs.writeFileSync(this.dataPath, '[]', 'utf8');
      }
    }
  }

  _readAll() {
    this._ensureDataFile();
    const raw = fs.readFileSync(this.dataPath, 'utf8');
    try {
      return JSON.parse(raw || '[]');
    } catch (e) {
      throw new Error(`${this.dataPath} is corrupted and could not be parsed: ${e.message}`);
    }
  }

  _writeAll(jobs) {
    this._ensureDataFile();
    // Write-then-rename so a crash mid-write can never leave a half-written file.
    const tmpPath = this.dataPath + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(jobs, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.dataPath);
  }

  async list(filter = {}) {
    const jobs = this._readAll();
    if (filter.status) return jobs.filter(j => j.status === filter.status);
    return jobs;
  }

  async get(id) {
    const jobs = this._readAll();
    const job = jobs.find(j => j.id === id);
    if (!job) throw new Error(`No job found with id "${id}"`);
    return job;
  }

  async add(fields) {
    if (!fields.company || !fields.role) {
      throw new Error('Both "company" and "role" are required to add a job.');
    }
    const status = fields.status || 'prospective';
    validateStatus(status);
    const jobs = this._readAll();
    const job = {
      id: makeId(),
      company: fields.company,
      role: fields.role,
      location: fields.location || '',
      source: fields.source || 'Other',
      salaryMin: fields.salaryMin ?? null,
      salaryMax: fields.salaryMax ?? null,
      dateApplied: fields.dateApplied || '',
      status,
      postingUrl: fields.postingUrl || '',
      applicationUrl: fields.applicationUrl || '',
      tags: Array.isArray(fields.tags) ? fields.tags : [],
      notes: fields.notes || '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    jobs.push(job);
    this._writeAll(jobs);
    return job;
  }

  async update(id, fields) {
    if (fields.status) validateStatus(fields.status);
    const jobs = this._readAll();
    const idx = jobs.findIndex(j => j.id === id);
    if (idx === -1) throw new Error(`No job found with id "${id}"`);
    jobs[idx] = { ...jobs[idx], ...fields, id, updatedAt: new Date().toISOString() };
    this._writeAll(jobs);
    return jobs[idx];
  }

  async delete(id) {
    const jobs = this._readAll();
    const idx = jobs.findIndex(j => j.id === id);
    if (idx === -1) throw new Error(`No job found with id "${id}"`);
    const [removed] = jobs.splice(idx, 1);
    this._writeAll(jobs);
    return removed;
  }
}
