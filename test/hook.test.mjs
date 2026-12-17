import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpDir } from './helpers.mjs';

process.env.AGENT_UI_DATA = tmpDir('hook');
const { build, sessionId, toolSummary } = await import('../claude-hook.mjs');

const base = { session_id: '0f3c9a1e-77aa-4b2c-9d10-aabbccddeeff', cwd: '/work/My Project' };

test('session id is derived stably from the folder name and session_id', () => {
  assert.equal(sessionId(base), 'cc-my-project-0f3c9a1e');
});

test('PreToolUse → working + tool summary', () => {
  const [ev] = build({ ...base, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'npm test', description: 'Run the tests' } });
  assert.equal(ev.agent, 'main');
  assert.equal(ev.status, 'working');
  assert.equal(ev.tool, 'Bash');
  assert.equal(ev.msg, 'Run the tests');
  assert.equal(ev.sessionName, 'My Project');
});

test('status mapping: prompt, notification, stop, session end', () => {
  assert.equal(build({ ...base, hook_event_name: 'UserPromptSubmit', prompt: 'hello' })[0].status, 'thinking');
  assert.equal(build({ ...base, hook_event_name: 'Notification', message: 'permission?' })[0].status, 'waiting');
  assert.equal(build({ ...base, hook_event_name: 'Stop' })[0].status, 'idle');
  assert.equal(build({ ...base, hook_event_name: 'SessionEnd' })[0].status, 'done');
  assert.deepEqual(build({ ...base, hook_event_name: 'UnknownEvent' }), []);
});

test('a subagent is named after the Agent tool description and keeps that name on later events', () => {
  const s = { ...base, session_id: '11111111-2222-3333-4444-555555555555' };
  build({ ...s, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { description: 'Explore the repo layout', subagent_type: 'Explore' } });
  const [start] = build({ ...s, hook_event_name: 'SubagentStart', agent_id: 'ab12cd34', agent_type: 'Explore' });
  assert.equal(start.name, 'Explore the repo layout');
  assert.equal(start.parent, 'main');
  assert.equal(start.role, 'Explore');
  const [tool] = build({ ...s, hook_event_name: 'PreToolUse', agent_id: 'ab12cd34', agent_type: 'Explore', tool_name: 'Grep', tool_input: { pattern: 'TODO' } });
  assert.equal(tool.name, 'Explore the repo layout');
  assert.equal(build({ ...s, hook_event_name: 'SubagentStop', agent_id: 'ab12cd34' })[0].status, 'done');
});

test('tool summaries are truncated', () => {
  assert.equal(toolSummary('Read', { file_path: '/a/b.txt' }), '/a/b.txt');
  assert.ok(toolSummary('Bash', { command: 'x'.repeat(500) }).length <= 160);
});
