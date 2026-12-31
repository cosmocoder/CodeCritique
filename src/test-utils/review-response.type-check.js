// @ts-check
/**
 * Compile-time check of the model response type. `npm run test:types` reads this file; nothing runs it.
 *
 * @typedef {import('../utils/review-results.js').ReviewResponse} ReviewResponse
 */

/** @type {ReviewResponse} */
export const validResponse = {
  summary: 'Summary',
  crossFileIssues: [{ type: 'bug', severity: 'high', message: 'Message', files: ['a.js'] }],
  recommendations: [{ category: 'testing', suggestion: 'Add tests' }],
};

/** @type {ReviewResponse[]} */
export const invalidResponses = [
  // @ts-expect-error `files` must be an array
  { summary: 'Summary', crossFileIssues: [{ type: 'bug', severity: 'high', message: 'Message', files: 'a.js' }] },
  // @ts-expect-error `category` is required
  { summary: 'Summary', recommendations: [{ suggestion: 'Add tests' }] },
  // @ts-expect-error `summary` is required
  { issues: [] },
];
