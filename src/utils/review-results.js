// @ts-check
/**
 * Helpers for summarizing review results across file-level and PR-level findings.
 */

/**
 * @typedef {Object} CodeSuggestion
 * @property {number} startLine
 * @property {number} [endLine]
 * @property {string} oldCode
 * @property {string} newCode
 */

/**
 * File-level issue.
 *
 * @typedef {Object} ReviewIssue
 * @property {string} type
 * @property {string} severity
 * @property {string} description
 * @property {number[]} lineNumbers
 * @property {string} [suggestion]
 * @property {CodeSuggestion} [codeSuggestion]
 * @property {string} [category]
 */

/**
 * Cross-file or cross-chunk issue before normalization.
 *
 * @typedef {Object} RawPRLevelIssue
 * @property {string} [type]
 * @property {string} [severity]
 * @property {string} [description]
 * @property {string} [message] - Used when `description` is missing
 * @property {string} [suggestion]
 * @property {string} [recommendation] - Used when `suggestion` is missing
 * @property {string|string[]} [files]
 * @property {string|string[]} [affectedFiles]
 * @property {string|string[]} [filePaths]
 * @property {number[]} [lineNumbers]
 */

/**
 * @typedef {Object} Recommendation
 * @property {string} [category]
 * @property {string} [suggestion]
 * @property {string} [priority]
 * @property {string} [impact]
 */

/**
 * @typedef {Object} HolisticFindings
 * @property {string} [summary]
 * @property {string} [overallSummary] - Used in preference to `summary`
 * @property {RawPRLevelIssue[]} [crossFileIssues]
 * @property {Array<string|Recommendation>} [recommendations]
 */

/**
 * @typedef {Object} CrossFileIssueResponse
 * @property {string} type
 * @property {string} severity
 * @property {string} message
 * @property {string[]} files
 * @property {string} [suggestion]
 * @property {string} [category]
 */

/**
 * Structured model output. Keep it aligned with the response schema in `rag-analyzer.js`.
 *
 * @typedef {Object} ReviewResponse
 * @property {string} summary
 * @property {ReviewIssue[]} [issues]
 * @property {CrossFileIssueResponse[]} [crossFileIssues]
 * @property {Record<string, ReviewIssue[]>} [fileSpecificIssues]
 * @property {Array<Recommendation & { category: string, suggestion: string }>} [recommendations]
 */

/**
 * Holistic findings, either direct or wrapped in `results`.
 *
 * @typedef {HolisticFindings & { results?: HolisticFindings }} HolisticAnalysis
 */

/**
 * Review result for one file.
 *
 * @typedef {Object} ReviewResult
 * @property {boolean} success
 * @property {string} [filePath]
 * @property {string} [language]
 * @property {boolean} [skipped]
 * @property {boolean} [partial] - True when only some chunks of the file succeeded
 * @property {string} [message]
 * @property {string} [error]
 * @property {{ summary?: string, issues?: ReviewIssue[] }} [results]
 * @property {HolisticAnalysis} [holisticAnalysis]
 */

/**
 * Review result for a whole run.
 *
 * @typedef {Object} AggregateReviewResult
 * @property {boolean} success
 * @property {ReviewResult[]} [results]
 * @property {string} [message]
 * @property {string} [error]
 * @property {{ holisticAnalysis?: HolisticAnalysis }} [prContext]
 * @property {HolisticAnalysis} [holisticAnalysis]
 * @property {RawPRLevelIssue[]} [crossChunkIssues]
 */

/**
 * @typedef {Object} PRLevelIssue
 * @property {string} type
 * @property {'cross-file'} source
 * @property {string} severity
 * @property {string} description
 * @property {string} suggestion
 * @property {string[]} files
 * @property {number[]} lineNumbers
 */

/**
 * @typedef {Object} PRLevelFindings
 * @property {string|null} summary
 * @property {PRLevelIssue[]} issues
 * @property {string[]} recommendations
 */

/**
 * @typedef {Object} ReviewSummary
 * @property {number} totalFiles
 * @property {number} filesWithIssues
 * @property {number} skippedFiles
 * @property {number} errorFiles
 * @property {PRLevelFindings} prLevelFindings
 * @property {number} fileLevelIssues
 * @property {number} totalIssues - File-level plus PR-level issues
 */

/**
 * @param {ReviewResult[]} [reviewResults]
 * @param {Partial<AggregateReviewResult>} [aggregateResult]
 * @returns {ReviewSummary}
 */
export function summarizeReview(reviewResults = [], aggregateResult = {}) {
  const prLevelFindings = collectPRLevelFindings(reviewResults, aggregateResult);
  const fileLevelIssues = getFileLevelIssueCount(reviewResults);

  return {
    totalFiles: reviewResults.length,
    filesWithIssues: reviewResults.filter((r) => r.success && !r.skipped && (r.results?.issues?.length ?? 0) > 0).length,
    skippedFiles: reviewResults.filter((r) => r.skipped).length,
    errorFiles: reviewResults.filter((r) => !r.success).length,
    prLevelFindings,
    fileLevelIssues,
    totalIssues: fileLevelIssues + prLevelFindings.issues.length,
  };
}

/**
 * @param {ReviewResult[]} [reviewResults]
 * @returns {number} Number of file-level issues
 */
export function getFileLevelIssueCount(reviewResults = []) {
  return reviewResults.reduce((sum, result) => sum + (result?.results?.issues?.length || 0), 0);
}

/**
 * @param {Partial<PRLevelFindings>} [prLevelFindings]
 * @returns {boolean} True when any PR-level finding exists
 */
export function hasPRLevelFindings(prLevelFindings = {}) {
  return Boolean(prLevelFindings.summary || prLevelFindings.issues?.length || prLevelFindings.recommendations?.length);
}

/**
 * Collect and deduplicate PR-level findings.
 *
 * @param {ReviewResult[]} [reviewResults]
 * @param {Partial<AggregateReviewResult>} [aggregateResult]
 * @returns {PRLevelFindings}
 */
export function collectPRLevelFindings(reviewResults = [], aggregateResult = {}) {
  /** @type {PRLevelFindings} */
  const findings = {
    summary: null,
    issues: [],
    recommendations: [],
  };
  /** @type {Set<string>} */
  const seenIssues = new Set();
  /** @type {Set<string>} */
  const seenRecommendations = new Set();

  /** @param {string|Recommendation} recommendation */
  const addRecommendation = (recommendation) => {
    if (!recommendation) {
      return;
    }

    const text = normalizeRecommendation(recommendation);
    if (!seenRecommendations.has(text)) {
      findings.recommendations.push(text);
      seenRecommendations.add(text);
    }
  };

  /**
   * @param {RawPRLevelIssue} issue
   * @param {PRLevelIssue['source']} source
   */
  const addIssue = (issue, source) => {
    const normalized = normalizePRLevelIssue(issue, source);
    if (!normalized.description) {
      return;
    }

    const key = JSON.stringify({
      type: normalized.type,
      severity: normalized.severity,
      description: normalized.description,
      files: [...normalized.files].sort(),
      suggestion: normalized.suggestion,
    });
    if (seenIssues.has(key)) {
      return;
    }

    findings.issues.push(normalized);
    seenIssues.add(key);
  };

  /** @param {HolisticAnalysis} [analysis] */
  const addHolisticAnalysis = (analysis) => {
    const results = analysis?.results || analysis;
    if (!results) {
      return;
    }

    findings.summary ||= results.overallSummary || results.summary || null;

    for (const issue of results.crossFileIssues || []) {
      addIssue(issue, 'cross-file');
    }
    for (const recommendation of results.recommendations || []) {
      addRecommendation(recommendation);
    }
  };

  addHolisticAnalysis(aggregateResult?.prContext?.holisticAnalysis);
  addHolisticAnalysis(aggregateResult?.holisticAnalysis);

  for (const issue of aggregateResult?.crossChunkIssues || []) {
    addRecommendation(normalizeCrossChunkPattern(issue));
  }

  for (const result of reviewResults) {
    addHolisticAnalysis(result?.holisticAnalysis);
  }

  return findings;
}

/**
 * @param {RawPRLevelIssue|undefined} issue
 * @param {PRLevelIssue['source']} source
 * @returns {PRLevelIssue}
 */
function normalizePRLevelIssue(issue = {}, source) {
  const files = issue.files || issue.affectedFiles || issue.filePaths || [];
  const fileList = Array.isArray(files) ? files : [files];

  return {
    type: issue.type || source,
    source,
    severity: issue.severity || 'info',
    description: issue.description || issue.message || '',
    suggestion: issue.suggestion || issue.recommendation || '',
    files: fileList.filter(Boolean),
    lineNumbers: issue.lineNumbers || [],
  };
}

/**
 * @param {string|Recommendation} recommendation
 * @returns {string}
 */
function normalizeRecommendation(recommendation) {
  if (typeof recommendation === 'string') {
    return recommendation;
  }

  if (typeof recommendation === 'object') {
    const parts = [recommendation.category, recommendation.suggestion, recommendation.impact].filter(Boolean);
    return parts.join(': ') || JSON.stringify(recommendation);
  }

  return String(recommendation);
}

/**
 * @param {RawPRLevelIssue} [issue]
 * @returns {string}
 */
function normalizeCrossChunkPattern(issue = {}) {
  const description = issue.description || issue.message;
  const suggestion = issue.suggestion || issue.recommendation;
  const files = issue.affectedFiles || issue.files || [];
  const fileList = Array.isArray(files) ? files.filter(Boolean) : [files].filter(Boolean);
  const parts = [description, suggestion].filter(Boolean);

  if (fileList.length > 0) {
    parts.push(`Affected files: ${fileList.join(', ')}`);
  }

  return parts.join(' ');
}
