import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const KEY = { 'anthropic-api-key': 'key' };
const FEDERATION = {
  'anthropic-federation-rule-id': 'fdrl_test',
  'anthropic-organization-id': 'org-test',
  'anthropic-service-account-id': 'svac_test',
};
const WORKSPACE = { 'anthropic-workspace-id': 'wrkspc_test' };
const ID_TOKEN = { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://token.actions.example.test/request' };

function runCredentialCheck(action, inputs, env = {}) {
  const actionYaml = readFileSync(new URL(`./${action}/action.yml`, import.meta.url), 'utf8');
  const step = actionYaml.split(/^ {4}- /m).find((text) => text.includes('if [ -n "$API_KEY" ]'));
  const [script] = step.match(/^ {8}if \[ -n "\$API_KEY" \][\s\S]*?\n\n/m);
  const stepEnv = Object.fromEntries(
    [...step.matchAll(/^ {8}(\w+): \$\{\{ inputs\.([\w-]+) \}\}$/gm)].map(([, name, input]) => [name, inputs[input] ?? ''])
  );
  const { status, stdout } = spawnSync('/bin/bash', ['-eo', 'pipefail', '-c', script], { env: { ...stepEnv, ...env }, encoding: 'utf8' });
  return { status, stdout };
}

describe.each(['pr-review', 'generate-embeddings'])('%s credential check', (action) => {
  it.each([
    ['an API key', KEY],
    ['federation inputs', FEDERATION, ID_TOKEN],
    ['federation inputs with a workspace', { ...FEDERATION, ...WORKSPACE }, ID_TOKEN],
  ])('accepts %s', (_name, inputs, env) => {
    expect(runCredentialCheck(action, inputs, env)).toEqual({ status: 0, stdout: '' });
  });

  it.each([
    ...Object.entries({ ...FEDERATION, ...WORKSPACE }).map(([name, value]) => [
      `an API key with ${name}`,
      { ...KEY, [name]: value },
      ID_TOKEN,
      'not both',
    ]),
    ...Object.keys(FEDERATION).map((name) => [
      `federation without ${name}`,
      { ...FEDERATION, [name]: '' },
      ID_TOKEN,
      'Pass anthropic-api-key, or all of',
    ]),
    ['only a workspace', WORKSPACE, ID_TOKEN, 'Pass anthropic-api-key, or all of'],
    ['federation without the id-token permission', FEDERATION, {}, 'needs the id-token: write permission'],
  ])('rejects %s', (_name, inputs, env, message) => {
    expect(runCredentialCheck(action, inputs, env)).toEqual({ status: 1, stdout: expect.stringContaining(message) });
  });
});

// Dependabot runs do not receive the API key secret, so missing credentials must not stop the job here.
it('lets a review without credentials continue with a warning', () => {
  expect(runCredentialCheck('pr-review', {})).toEqual({
    status: 0,
    stdout: expect.stringContaining('::warning::No Anthropic credentials'),
  });
});

it('stops embedding generation without credentials', () => {
  expect(runCredentialCheck('generate-embeddings', {})).toEqual({ status: 1, stdout: expect.stringContaining('Pass anthropic-api-key') });
});
