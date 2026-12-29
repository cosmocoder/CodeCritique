/**
 * Render one commit, including its body, which the default Angular template omits.
 * The writer indents every line after the first, so list items in the body nest under the commit.
 */
function commitPartial({ host, owner, repository }, { scope, subject, header, hash, shortHash, references, body }) {
  const repositoryUrl = `${host}/${owner}/${repository}`;
  const issueLinks = references.map((reference) => {
    const label = `${reference.owner ? `${reference.owner}/` : ''}${reference.repository ?? ''}#${reference.issue}`;
    return `[${label}](${repositoryUrl}/issues/${reference.issue})`;
  });
  const details = stripDependabotNoise(body);
  const closes = issueLinks.length ? `, closes ${issueLinks.join(' ')}` : '';

  return `${scope ? `**${scope}:** ` : ''}${subject || header} ([${shortHash}](${repositoryUrl}/commit/${hash}))${closes}${details ? `\n\n${details}` : ''}`;
}

/**
 * Render the release header.
 * Uses ## for second-level heading (since GitHub release page already has the release title).
 */
function headerPartial({ host, owner, repository, previousTag, currentTag, version, date }) {
  return `## [${version}](${host}/${owner}/${repository}/compare/${previousTag}...${currentTag}) (${date})`;
}

/**
 * Drop Dependabot's "Bumps ..." intro, which restates the subject, and its "updated-dependencies" metadata.
 */
function stripDependabotNoise(body) {
  return body?.replace(/(^|\n)---\nupdated-dependencies:[\s\S]*$/, '').replace(/^\s*Bumps\b.*\n*/, '');
}

/**
 * @type {import('semantic-release').GlobalConfig}
 */
export default {
  branches: ['main', { name: 'beta', prerelease: true }],

  plugins: [
    '@semantic-release/commit-analyzer',
    [
      '@semantic-release/release-notes-generator',
      {
        writerOpts: {
          headerPartial,
          commitPartial,
        },
      },
    ],
    [
      '@semantic-release/npm',
      {
        provenance: true,
      },
    ],
    '@semantic-release/github',
  ],
};
