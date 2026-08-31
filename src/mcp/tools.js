import { z } from 'zod';
import { VALID_STATUSES } from '../store/index.js';

const statusEnum = z.enum(VALID_STATUSES);

const jobFieldsShape = {
  company: z.string().describe('Company name'),
  role: z.string().describe('Job title / role'),
  location: z.string().optional().describe('e.g. "Remote", "Irvine, CA (Hybrid)"'),
  source: z.string().optional().describe('Where the job was found, e.g. "LinkedIn", "Dice", "Company site"'),
  salaryMin: z.number().nullable().optional().describe('Minimum published salary in USD'),
  salaryMax: z.number().nullable().optional().describe('Maximum published salary in USD'),
  dateApplied: z.string().optional().describe('ISO date (YYYY-MM-DD), or empty string if not yet applied'),
  status: statusEnum.optional().describe('One of: ' + VALID_STATUSES.join(', ')),
  postingUrl: z.string().optional().describe('Link to the original job posting'),
  applicationUrl: z.string().optional().describe('Link to the application confirmation / portal'),
  tags: z.array(z.string()).optional().describe('Short labels, e.g. ["Remote", "Below salary target"]'),
  notes: z.string().optional().describe('Free-text notes about the role')
};

/**
 * Registers all job-tracker tools on the given McpServer instance.
 * `store` is a JobStore -- this module never touches storage directly.
 */
export function registerJobTools(server, store) {
  server.registerTool(
    'list_jobs',
    {
      title: 'List tracked jobs',
      description: 'List all jobs in the tracker, optionally filtered by status.',
      inputSchema: {
        status: statusEnum.optional().describe('Filter to only this status. Omit to list all jobs.')
      }
    },
    async ({ status }) => {
      const jobs = await store.list({ status });
      return { content: [{ type: 'text', text: JSON.stringify(jobs, null, 2) }] };
    }
  );

  server.registerTool(
    'get_job',
    {
      title: 'Get a single job',
      description: "Fetch full details of one job by its id.",
      inputSchema: { id: z.string().describe('The job id') }
    },
    async ({ id }) => {
      try {
        const job = await store.get(id);
        return { content: [{ type: 'text', text: JSON.stringify(job, null, 2) }] };
      } catch (e) {
        return { content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'add_job',
    {
      title: 'Add a job to the tracker',
      description: 'Add a new job application (or prospective job) to the tracker. Only "company" and "role" are required.',
      inputSchema: jobFieldsShape
    },
    async (fields) => {
      try {
        const job = await store.add(fields);
        return { content: [{ type: 'text', text: 'Added:\n' + JSON.stringify(job, null, 2) }] };
      } catch (e) {
        return { content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'update_job',
    {
      title: 'Update a job',
      description: 'Update one or more fields on an existing job by id. Only include the fields you want to change.',
      inputSchema: {
        id: z.string().describe('The job id to update'),
        ...jobFieldsShape,
        company: z.string().optional(),
        role: z.string().optional()
      }
    },
    async ({ id, ...fields }) => {
      try {
        const job = await store.update(id, fields);
        return { content: [{ type: 'text', text: 'Updated:\n' + JSON.stringify(job, null, 2) }] };
      } catch (e) {
        return { content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'delete_job',
    {
      title: 'Delete a job',
      description: 'Permanently remove a job from the tracker by id.',
      inputSchema: { id: z.string().describe('The job id to delete') }
    },
    async ({ id }) => {
      try {
        const removed = await store.delete(id);
        return { content: [{ type: 'text', text: 'Deleted:\n' + JSON.stringify(removed, null, 2) }] };
      } catch (e) {
        return { content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true };
      }
    }
  );
}
