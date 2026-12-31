import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import chalk from 'chalk';
import { program } from 'commander';
import { expect, it, onTestFinished, vi } from 'vitest';

const { originalArgv, originalListeners, reviewFile } = vi.hoisted(() => {
  const originalArgv = process.argv;
  const originalListeners = Object.fromEntries(['SIGINT', 'SIGTERM', 'exit'].map((event) => [event, process.listeners(event)]));
  process.argv = ['node', 'index.js', 'analyze', '--file', 'src/index.js', '--max-examples', '12'];
  return {
    originalArgv,
    originalListeners,
    reviewFile: vi.fn().mockResolvedValue({
      success: false,
      error: 'Review incomplete',
      results: [
        {
          filePath: 'src/index.js',
          success: true,
          partial: true,
          error: 'Batch expired',
          results: { issues: [{ severity: 'high', description: 'Visible partial finding', lineNumbers: [1] }] },
        },
      ],
    }),
  };
});

vi.unmock('chalk');
vi.mock('./rag-review.js', () => ({
  reviewFile,
  reviewFiles: vi.fn(),
  reviewPullRequest: vi.fn(),
}));

import './index.js';

it('parses integer options and renders incomplete results in every output format', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'codecritique-output-'));
  onTestFinished(async () => {
    process.argv = originalArgv;
    for (const [event, listeners] of Object.entries(originalListeners)) {
      process
        .listeners(event)
        .filter((listener) => !listeners.includes(listener))
        .forEach((listener) => process.removeListener(event, listener));
    }
    await rm(directory, { recursive: true, force: true });
  });
  // Mock history is cleared before the test, so the import-time run is not observable here.
  await program.parseAsync(process.argv);
  await vi.waitFor(() => expect(reviewFile).toHaveBeenCalled());
  expect(reviewFile.mock.calls[0][1].maxExamples).toBe(12);
  await vi.waitFor(() => expect(console.log).toHaveBeenCalledWith('    Visible partial finding'));
  expect(console.warn.mock.calls.some(([message]) => String(message).includes('Partial review for src/index.js'))).toBe(true);
  expect(console.warn.mock.calls.some(([message]) => String(message).includes('Review incomplete'))).toBe(true);

  const jsonPath = join(directory, 'review.json');
  await program.parseAsync(['node', 'index.js', 'analyze', '--file', 'src/index.js', '--output', 'json', '--output-file', jsonPath]);
  const jsonOutput = JSON.parse(await readFile(jsonPath, 'utf8'));
  expect(jsonOutput.summary).toEqual(expect.objectContaining({ errorFiles: 0, incomplete: true, error: 'Review incomplete' }));
  expect(jsonOutput.details).toEqual([
    expect.objectContaining({
      success: true,
      partial: true,
      error: 'Batch expired',
      review: expect.objectContaining({ issues: [expect.objectContaining({ description: 'Visible partial finding' })] }),
    }),
  ]);

  const markdownPath = join(directory, 'review.md');
  await program.parseAsync([
    'node',
    'index.js',
    'analyze',
    '--file',
    'src/index.js',
    '--output',
    'markdown',
    '--output-file',
    markdownPath,
  ]);
  const markdownOutput = await readFile(markdownPath, 'utf8');
  expect(markdownOutput).toContain('**Review Incomplete:** Review incomplete');
  expect(markdownOutput).toContain('**Partial review:** Batch expired');
  expect(markdownOutput).toContain('Visible partial finding');
});

const mixedReview = {
  success: false,
  error: 'Review incomplete',
  holisticAnalysis: {
    summary: 'The files disagree',
    crossFileIssues: [
      { severity: 'high', description: 'Contract drift', suggestion: 'Share the type', files: ['a.js', 'b.js'], lineNumbers: [3] },
      { description: 'Duplicate helper' },
      { severity: 'low', description: 'Mixed naming' },
      { severity: 'medium', description: 'Missing export' },
    ],
    recommendations: ['Add an integration test'],
  },
  results: [
    {
      filePath: 'a.js',
      success: true,
      language: 'javascript',
      results: {
        summary: 'Two problems',
        issues: [
          {
            severity: 'critical',
            description: 'Unsafe input',
            lineNumbers: [1, 2],
            suggestion: 'Validate it',
            codeSuggestion: { startLine: 1, endLine: 2, oldCode: 'run(x)', newCode: 'check(x);\nrun(x)' },
          },
          { severity: 'medium', description: 'Slow loop' },
        ],
      },
    },
    { filePath: 'b.js', success: true, language: 'javascript', results: { summary: 'Looks fine', issues: [] } },
    { filePath: 'c.js', success: true, skipped: true, results: { issues: [{ severity: 'low', description: 'Skipped issue' }] } },
    {
      filePath: 'd.js',
      success: false,
      error: 'Model failed',
      results: {
        issues: [
          { severity: 'low', description: 'Lost issue one' },
          { severity: 'low', description: 'Lost issue two' },
          { severity: 'low', description: 'Lost issue three' },
        ],
      },
    },
    {
      filePath: 'e.js',
      success: true,
      partial: true,
      error: 'Batch expired',
      results: {
        issues: [
          { severity: 'high', description: 'Partial finding', lineNumbers: [4] },
          { severity: 'info', description: 'Partial note', lineNumbers: [5] },
        ],
      },
    },
    { filePath: 'f.js', success: true, skipped: true },
    { filePath: 'g.js', success: true, skipped: true },
  ],
};

it('renders the complete output of every format', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'codecritique-format-'));
  const chalkLevel = chalk.level;
  chalk.level = 0;
  onTestFinished(async () => {
    chalk.level = chalkLevel;
    await rm(directory, { recursive: true, force: true });
  });

  const render = async (review, format) => {
    const outputPath = join(directory, `review.${format}`);
    reviewFile.mockResolvedValueOnce(review);
    vi.mocked(console.log).mockClear();
    vi.mocked(console.warn).mockClear();
    await program.parseAsync(['node', 'index.js', 'analyze', '--file', 'src/index.js', '--output', format, '--output-file', outputPath]);
    if (format !== 'text') {
      return readFile(outputPath, 'utf8');
    }
    const printed = (method) =>
      vi.mocked(method).mock.calls.map((args) =>
        args
          .join(' ')
          .replace(directory, '<output>')
          .replace(process.cwd(), '<cwd>')
          .replace(/\d+\.\d\ds/, '<duration>')
      );
    return { log: printed(console.log), warn: printed(console.warn) };
  };
  const emptyReview = { success: true, results: [] };

  expect(await render(mixedReview, 'text')).toMatchInlineSnapshot(`
    {
      "log": [
        "Using project path for analysis: <cwd>",
        "AI Code Review (RAG Approach) - Starting analysis...",
        "Starting review for single file: src/index.js...",
        "
    ===== AI Code Review Summary =====",
        "Files Analyzed: 7",
        "Files with Issues: 2",
        "Total Issues Found: 12",
        "Files Skipped: 3",
        "Errors: 1",
        "================================================",
        "
    ===== PR-Level Findings =====",
        "Summary: The files disagree",
        "  [HIGH] Contract drift",
        "    Affected files: a.js, b.js",
        "    Suggestion: Share the type",
        "",
        "  [INFO] Duplicate helper",
        "",
        "  [LOW] Mixed naming",
        "",
        "  [MEDIUM] Missing export",
        "",
        "Recommendations:",
        "  - Add an integration test",
        "
    ===== Review for a.js =====",
        "Summary: Two problems",
        "
    Issues:",
        "  [CRITICAL] (Lines: 1, 2)",
        "    Unsafe input",
        "    Suggestion: Validate it",
        "    Code Suggestion (lines 1-2):",
        "    Old:",
        "      run(x)",
        "    New:",
        "      check(x);",
        "      run(x)",
        "",
        "  [MEDIUM] (Lines: N/A)",
        "    Slow loop",
        "",
        "============================================",
        "
    ===== Error reviewing d.js =====",
        "Model failed",
        "================================================",
        "
    ===== Review for e.js =====",
        "
    Issues:",
        "  [HIGH] (Lines: 4)",
        "    Partial finding",
        "",
        "  [INFO] (Lines: 5)",
        "    Partial note",
        "",
        "============================================",
        "Error results written to: <output>/review.text",
        "Cleaning up resources...",
        "All resources cleaned up successfully",
      ],
      "warn": [
        "Review Incomplete: Review incomplete",
        "
    Partial review for e.js: Batch expired",
      ],
    }
  `);
  expect(await render(emptyReview, 'text')).toMatchInlineSnapshot(`
    {
      "log": [
        "Using project path for analysis: <cwd>",
        "AI Code Review (RAG Approach) - Starting analysis...",
        "Starting review for single file: src/index.js...",
        "All files were excluded from review (e.g., config files, lock files).",
        "
    ===== AI Code Review Summary =====",
        "Files Analyzed: 0",
        "Files with Issues: 0",
        "Total Issues Found: 0",
        "================================================",
        "Empty results written to: <output>/review.text",
        "
    Review complete for single file: src/index.js - no reviewable files found (<duration>)",
        "Cleaning up resources...",
        "All resources cleaned up successfully",
      ],
      "warn": [],
    }
  `);
  expect(await render(mixedReview, 'json')).toMatchInlineSnapshot(`
    "{
      "summary": {
        "totalFilesReviewed": 7,
        "filesWithIssues": 2,
        "totalIssues": 12,
        "fileLevelIssues": 8,
        "prLevelIssues": 4,
        "issuesWithCodeSuggestions": 1,
        "skippedFiles": 3,
        "errorFiles": 1,
        "incomplete": true,
        "error": "Review incomplete"
      },
      "details": [
        {
          "filePath": "a.js",
          "success": true,
          "language": "javascript",
          "review": {
            "summary": "Two problems",
            "issues": [
              {
                "severity": "critical",
                "description": "Unsafe input",
                "lineNumbers": [
                  1,
                  2
                ],
                "suggestion": "Validate it",
                "codeSuggestion": {
                  "startLine": 1,
                  "endLine": 2,
                  "oldCode": "run(x)",
                  "newCode": "check(x);\\nrun(x)"
                }
              },
              {
                "severity": "medium",
                "description": "Slow loop"
              }
            ]
          }
        },
        {
          "filePath": "b.js",
          "success": true,
          "language": "javascript",
          "review": {
            "summary": "Looks fine",
            "issues": []
          }
        },
        {
          "filePath": "c.js",
          "success": true,
          "skipped": true
        },
        {
          "filePath": "d.js",
          "success": false,
          "error": "Model failed"
        },
        {
          "filePath": "e.js",
          "success": true,
          "partial": true,
          "error": "Batch expired",
          "review": {
            "issues": [
              {
                "severity": "high",
                "description": "Partial finding",
                "lineNumbers": [
                  4
                ]
              },
              {
                "severity": "info",
                "description": "Partial note",
                "lineNumbers": [
                  5
                ]
              }
            ]
          }
        },
        {
          "filePath": "f.js",
          "success": true,
          "skipped": true
        },
        {
          "filePath": "g.js",
          "success": true,
          "skipped": true
        }
      ],
      "prLevelFindings": {
        "summary": "The files disagree",
        "issues": [
          {
            "type": "cross-file",
            "source": "cross-file",
            "severity": "high",
            "description": "Contract drift",
            "suggestion": "Share the type",
            "files": [
              "a.js",
              "b.js"
            ],
            "lineNumbers": [
              3
            ]
          },
          {
            "type": "cross-file",
            "source": "cross-file",
            "severity": "info",
            "description": "Duplicate helper",
            "suggestion": "",
            "files": [],
            "lineNumbers": []
          },
          {
            "type": "cross-file",
            "source": "cross-file",
            "severity": "low",
            "description": "Mixed naming",
            "suggestion": "",
            "files": [],
            "lineNumbers": []
          },
          {
            "type": "cross-file",
            "source": "cross-file",
            "severity": "medium",
            "description": "Missing export",
            "suggestion": "",
            "files": [],
            "lineNumbers": []
          }
        ],
        "recommendations": [
          "Add an integration test"
        ]
      }
    }"
  `);
  expect(await render(emptyReview, 'json')).toMatchInlineSnapshot(`
    "{
      "summary": {
        "totalFilesReviewed": 0,
        "filesWithIssues": 0,
        "totalIssues": 0,
        "fileLevelIssues": 0,
        "prLevelIssues": 0,
        "issuesWithCodeSuggestions": 0,
        "skippedFiles": 0,
        "errorFiles": 0,
        "incomplete": false
      },
      "details": []
    }"
  `);
  expect(await render(mixedReview, 'markdown')).toMatchInlineSnapshot(`
    "# AI Code Review Results (RAG Approach)

    ## Summary

    - **Files Analyzed:** 7
    - **Files with Issues:** 2
    - **Total Issues Found:** 12
    - **Files Skipped:** 3
    - **Errors:** 1
    - **Review Incomplete:** Review incomplete

    ## PR-Level Findings

    **Summary:** The files disagree

    - **[HIGH] 🔥** Contract drift
      - Affected files: a.js, b.js
      - Suggestion: Share the type
    - **[INFO] ℹ️** Duplicate helper
    - **[LOW] 💡** Mixed naming
    - **[MEDIUM] ⚠️** Missing export

    **Recommendations:**

    - Add an integration test

    ## Detailed Review per File

    ### a.js

    **Summary:** Two problems

    **Issues Found (2):**

    - **[CRITICAL] 🚨 (Lines: 1, 2)**: Unsafe input

      *Suggestion:* Validate it


      **Suggested change (lines 1-2):**

      \`\`\`suggestion
      check(x);
      run(x)
      \`\`\`

    - **[MEDIUM] ⚠️ (Lines: N/A)**: Slow loop
    ### b.js

    *No actionable issues reported.*

    **Summary:** Looks fine

    ### c.js

    *Skipped (based on exclusion patterns or file type).*

    ### d.js

    **Error:** Model failed

    ### e.js

    **Partial review:** Batch expired

    **Issues Found (2):**

    - **[HIGH] 🔥 (Lines: 4)**: Partial finding
    - **[INFO] ℹ️ (Lines: 5)**: Partial note
    ### f.js

    *Skipped (based on exclusion patterns or file type).*

    ### g.js

    *Skipped (based on exclusion patterns or file type).*

    "
  `);
  expect(await render(emptyReview, 'markdown')).toMatchInlineSnapshot(`
    "# AI Code Review Results (RAG Approach)

    ## Summary

    - **Files Analyzed:** 0
    - **Files with Issues:** 0
    - **Total Issues Found:** 0

    ## Detailed Review per File

    "
  `);
});
