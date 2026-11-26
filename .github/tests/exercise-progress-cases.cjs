'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const progress = require('../scripts/exercise-progress.cjs');

const title = 'Exercise: Example';
const context = { repo: { owner: 'learner', repo: 'exercise' }, actor: 'learner' };
const toolkit = 'exercise-toolkit/markdown-templates/step-feedback/';
const templates = {
  '.github/steps/1-step.md': '## Step 1: Build',
  '.github/steps/2-step.md': '## Step 2: Diagnose',
  '.github/steps/3-step.md': '## Step 3: Secure',
  '.github/steps/x-review.md': '## Review',
  [`${toolkit}watching-for-progress.md`]:
    '<img src="https://octodex.github.com/images/supportcat.png" align="right" height="100px" />\n\nWatching for progress.',
  [`${toolkit}step-finished-prepare-next-step.md`]:
    '<img src="https://octodex.github.com/images/Professortocat_v2.png" align="right" height="100px" />\n\nPreparing step {{ next_step_number }}.',
  [`${toolkit}lesson-review.md`]:
    '<img src="https://octodex.github.com/images/Professortocat_v2.png" align="right" height="100px" />\n\nReview your work.',
  [`${toolkit}exercise-finished.md`]:
    '<img src="https://octodex.github.com/images/welcometocat.png" align="left" height="150px" />\n\nCongratulations @{{ login }}!\n{% if readme_updated %}Updated{% endif %}\n',
};
const read = (file) => {
  if (!(file in templates)) throw new Error(`Unexpected file: ${file}`);
  return templates[file];
};

function harness() {
  const state = {
    issues: [],
    comments: [],
    workflows: {
      '0-start-exercise.yml': 'active',
      '1-step.yml': 'disabled_manually',
      '2-step.yml': 'disabled_manually',
      '3-step.yml': 'disabled_manually',
    },
    operations: [],
    notices: [],
  };
  const core = {
    notice: (message) => state.notices.push(message),
    summary: {
      addHeading() { return this; },
      addRaw() { return this; },
      addLink() { return this; },
      async write() {},
    },
  };
  const github = {
    async paginate(method, params) { return (await method(params)).data; },
    rest: {
      issues: {
        async listForRepo() { return { data: state.issues.slice() }; },
        async listComments({ issue_number }) {
          return { data: state.comments.filter((comment) => comment.issue_number === issue_number) };
        },
        async create({ title: issueTitle, body }) {
          const issue = { number: state.issues.length + 1, title: issueTitle, body, state: 'open',
            html_url: `https://github.com/learner/exercise/issues/${state.issues.length + 1}` };
          state.issues.push(issue);
          state.operations.push('create-issue');
          return { data: issue };
        },
        async createComment({ issue_number, body }) {
          const comment = { id: state.comments.length + 1, issue_number, body,
            user: { login: 'github-actions[bot]' } };
          state.comments.push(comment);
          state.operations.push(`comment:${body.match(/<!--[^>]+-->/)[0]}`);
          if (state.failAfterMarker && body.includes(state.failAfterMarker)) {
            state.failAfterMarker = null;
            throw new Error('Simulated response loss after posting');
          }
          return { data: comment };
        },
        async get({ issue_number }) {
          return { data: state.issues.find((issue) => issue.number === issue_number) };
        },
        async update({ issue_number, state: newState }) {
          state.issues.find((issue) => issue.number === issue_number).state = newState;
          state.operations.push(`issue:${newState}`);
          return { data: {} };
        },
      },
      actions: {
        async enableWorkflow({ workflow_id }) {
          if (state.failEnable === workflow_id) throw new Error('Simulated enable failure');
          state.workflows[workflow_id] = 'active';
          state.operations.push(`enable:${workflow_id}`);
        },
        async getWorkflow({ workflow_id }) { return { data: { state: state.workflows[workflow_id] } }; },
        async disableWorkflow({ workflow_id }) {
          state.workflows[workflow_id] = 'disabled_manually';
          state.operations.push(`disable:${workflow_id}`);
        },
      },
    },
  };
  return { github, core, state, context, title, read };
}

function markerCount(state, marker) {
  return state.comments.filter((comment) => comment.body.includes(marker)).length;
}

test('toolkit image links have labels without changing the template content', () => {
  const cases = [
    ['watching-for-progress.md', 'View the Support Octocat image'],
    ['step-finished-prepare-next-step.md', 'View the Professor Octocat image'],
    ['lesson-review.md', 'View the Professor Octocat image'],
    ['exercise-finished.md', 'View the Welcome Octocat image'],
  ];
  for (const [name, label] of cases) {
    const file = `${toolkit}${name}`;
    const result = progress.accessibleToolkitTemplate(file, read);
    assert.ok(result.includes(` alt="${label}"`), name);
    assert.equal(result.replace(` alt="${label}"`, ''), templates[file], name);
    assert.equal(progress.accessibleToolkitTemplate(file, () => result), result, name);
  }
  const file = `${toolkit}watching-for-progress.md`;
  const emptyAlt = templates[file].replace('<img ', '<img alt="" ');
  const result = progress.accessibleToolkitTemplate(file, () => emptyAlt);
  assert.ok(result.includes('alt="View the Support Octocat image"'));
  assert.equal((result.match(/\salt=/g) || []).length, 1);
  const existingAlt = templates[file].replace('<img ', '<img alt="Existing link name" ');
  assert.equal(progress.accessibleToolkitTemplate(file, () => existingAlt), existingAlt);
});

test('unexpected toolkit image markup fails rather than posting an unnamed link', () => {
  assert.throws(() => progress.accessibleToolkitTemplate('missing.md', () => 'No image.'), /Expected one image/);
  assert.throws(
    () => progress.accessibleToolkitTemplate('unknown.md', () => '<img src="https://example.com/image.png" />'),
    /Unexpected image/
  );
  const file = `${toolkit}watching-for-progress.md`;
  const duplicateAlt = templates[file].replace('<img ', '<img alt="one" alt="two" ');
  assert.throws(() => progress.accessibleToolkitTemplate(file, () => duplicateAlt), /Invalid image alt/);
  const mixedAlt = templates[file].replace('<img ', '<img alt="one" alt=two ');
  assert.throws(() => progress.accessibleToolkitTemplate(file, () => mixedAlt), /Invalid image alt/);
});

test('completion keeps its template variables and marker while labeling the image', () => {
  let written;
  progress.prepareCompletionTemplate({
    read,
    write(file, body, encoding) { written = { file, body, encoding }; },
  });
  const file = `${toolkit}exercise-finished.md`;
  assert.equal(written.file, file);
  assert.equal(written.encoding, 'utf8');
  assert.ok(written.body.includes('alt="View the Welcome Octocat image"'));
  assert.equal(
    written.body.replace(' alt="View the Welcome Octocat image"', ''),
    `${templates[file]}\n<!-- skills-exercise-completed -->\n`
  );
});

test('startup, transitions and review post labeled toolkit images', async () => {
  const h = harness();
  await progress.startOrRecover(h);
  await progress.transition({ ...h, issueNumber: 1, step: 1 });
  await progress.postReview({ ...h, issueNumber: 1 });
  const cases = [
    ['skills-feedback-step-1', 'View the Support Octocat image'],
    ['skills-transition-step-2', 'View the Professor Octocat image'],
    ['skills-review-transition', 'View the Professor Octocat image'],
  ];
  for (const [marker, label] of cases) {
    const comment = h.state.comments.find((item) => item.body.includes(marker));
    assert.ok(comment && comment.body.includes(`alt="${label}"`), marker);
  }
});

test('guided recovery completes partial startup without duplicates or file writes', async () => {
  const h = harness();
  h.state.failAfterMarker = 'skills-lesson-step-1';
  await assert.rejects(progress.startOrRecover(h), /response loss/);
  assert.equal(h.state.issues.length, 1);
  await progress.startOrRecover({ ...h, manual: true });
  await progress.startOrRecover({ ...h, manual: true });
  assert.equal(h.state.issues.length, 1);
  assert.equal(markerCount(h.state, 'skills-lesson-step-1'), 1);
  assert.equal(markerCount(h.state, 'skills-feedback-step-1'), 1);
  assert.equal(h.state.workflows['1-step.yml'], 'active');
  assert.equal(h.state.workflows['0-start-exercise.yml'], 'disabled_manually');
  assert.equal(h.state.workflows['2-step.yml'], 'disabled_manually');
});

test('a failed next-step enable leaves the current step available', async () => {
  const h = harness();
  await progress.startOrRecover(h);
  h.state.failEnable = '2-step.yml';
  await assert.rejects(progress.transition({ ...h, issueNumber: 1, step: 1 }), /enable failure/);
  assert.equal(h.state.workflows['1-step.yml'], 'active');
  assert.equal(markerCount(h.state, 'skills-lesson-step-2'), 0);
});

test('retrying a partial transition publishes each comment once', async () => {
  const h = harness();
  await progress.startOrRecover(h);
  h.state.failAfterMarker = 'skills-transition-step-2';
  await assert.rejects(progress.transition({ ...h, issueNumber: 1, step: 1 }), /response loss/);
  assert.equal(h.state.workflows['1-step.yml'], 'active');
  await progress.transition({ ...h, issueNumber: 1, step: 1 });
  await progress.transition({ ...h, issueNumber: 1, step: 1 });
  assert.equal(markerCount(h.state, 'skills-transition-step-2'), 1);
  assert.equal(markerCount(h.state, 'skills-lesson-step-2'), 1);
  assert.equal(markerCount(h.state, 'skills-feedback-step-2'), 1);
  assert.equal(h.state.workflows['2-step.yml'], 'active');
  assert.equal(h.state.workflows['1-step.yml'], 'disabled_manually');
});

test('a passed check can finish its interrupted transition', async () => {
  const h = harness();
  await progress.startOrRecover(h);
  h.state.comments.find((comment) => comment.body.includes('skills-feedback-step-1')).body =
    '## Step 1 - Passed ✅\n\n<!-- skills-feedback-step-1 -->';
  await progress.transition({ ...h, issueNumber: 1, step: 1 });
  assert.equal(h.state.workflows['2-step.yml'], 'active');
  assert.equal(markerCount(h.state, 'skills-lesson-step-2'), 1);
});

test('an old transition cannot reactivate a step after later progress', async () => {
  const h = harness();
  await progress.startOrRecover(h);
  await progress.transition({ ...h, issueNumber: 1, step: 1 });
  await progress.transition({ ...h, issueNumber: 1, step: 2 });
  const writes = h.state.operations.length;
  await progress.transition({ ...h, issueNumber: 1, step: 1 });
  assert.equal(h.state.operations.length, writes);
  assert.equal(h.state.workflows['2-step.yml'], 'disabled_manually');
  assert.equal(h.state.workflows['3-step.yml'], 'active');
  assert.match(h.state.notices.at(-1), /Later progress/);
});

test('a passed later check prevents an older transition even before its lesson is posted', async () => {
  const h = harness();
  await progress.startOrRecover(h);
  await progress.transition({ ...h, issueNumber: 1, step: 1 });
  h.state.comments.find((comment) => comment.body.includes('skills-feedback-step-2')).body =
    '## Step 2 - Passed ✅\n\n<!-- skills-feedback-step-2 -->';
  const writes = h.state.operations.length;
  await progress.transition({ ...h, issueNumber: 1, step: 1 });
  assert.equal(h.state.operations.length, writes);
  assert.equal(markerCount(h.state, 'skills-lesson-step-3'), 0);
  assert.match(h.state.notices.at(-1), /Later progress/);
});

test('an old transition cannot reactivate a step after the issue is closed', async () => {
  const h = harness();
  await progress.startOrRecover(h);
  await progress.transition({ ...h, issueNumber: 1, step: 1 });
  await progress.transition({ ...h, issueNumber: 1, step: 2 });
  await progress.closeIssue({ ...h, issueNumber: 1 });
  h.state.workflows['3-step.yml'] = 'disabled_manually';
  const writes = h.state.operations.length;
  await progress.transition({ ...h, issueNumber: 1, step: 1 });
  await progress.transition({ ...h, issueNumber: 1, step: 2 });
  assert.equal(h.state.operations.length, writes);
  assert.equal(h.state.workflows['2-step.yml'], 'disabled_manually');
  assert.equal(h.state.workflows['3-step.yml'], 'disabled_manually');
  assert.match(h.state.notices.at(-1), /closed/);
});

test('recovery resumes after a passed check even if the next lesson was not posted', async () => {
  const h = harness();
  await progress.startOrRecover(h);
  h.state.comments.find((comment) => comment.body.includes('skills-feedback-step-1')).body =
    '## Step 1 - Passed ✅\n\n<!-- skills-feedback-step-1 -->';
  await progress.startOrRecover({ ...h, manual: true });
  assert.equal(h.state.workflows['2-step.yml'], 'active');
  assert.equal(h.state.workflows['1-step.yml'], 'disabled_manually');
  assert.equal(markerCount(h.state, 'skills-lesson-step-2'), 1);
});

test('recovery rejects ambiguous issues and does not reopen a closed exercise', async () => {
  const h = harness();
  await progress.startOrRecover(h);
  h.state.issues[0].state = 'closed';
  const writes = h.state.operations.length;
  await progress.startOrRecover({ ...h, manual: true });
  assert.equal(h.state.operations.length, writes);
  assert.match(h.state.notices.at(-1), /closed/);
  h.state.issues.push({ ...h.state.issues[0], number: 2 });
  await assert.rejects(progress.startOrRecover({ ...h, manual: true }), /More than one/);
});

test('only the copy owner can run guided recovery', async () => {
  const h = harness();
  await assert.rejects(progress.startOrRecover({
    ...h, manual: true, context: { ...context, actor: 'another-user' },
  }), /Only the owner/);
  assert.equal(h.state.operations.length, 0);
});

test('recovery reuses the exercise issue if its title was changed', async () => {
  const h = harness();
  await progress.startOrRecover(h);
  h.state.issues[0].title = 'My exercise notes';
  await progress.startOrRecover({ ...h, manual: true });
  assert.equal(h.state.issues.length, 1);
  assert.equal(markerCount(h.state, 'skills-lesson-step-1'), 1);
});

test('review and issue closing are safe to retry', async () => {
  const h = harness();
  await progress.startOrRecover(h);
  h.state.failAfterMarker = 'skills-review-transition';
  await assert.rejects(progress.postReview({ ...h, issueNumber: 1 }), /response loss/);
  await progress.postReview({ ...h, issueNumber: 1 });
  await progress.postReview({ ...h, issueNumber: 1 });
  assert.equal(markerCount(h.state, 'skills-review-transition'), 1);
  assert.equal(markerCount(h.state, '<!-- skills-review -->'), 1);
  await progress.closeIssue({ ...h, issueNumber: 1 });
  await progress.closeIssue({ ...h, issueNumber: 1 });
  assert.equal(h.state.issues[0].state, 'closed');
  assert.equal(h.state.operations.filter((item) => item === 'issue:closed').length, 1);
});
