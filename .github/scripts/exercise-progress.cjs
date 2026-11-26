'use strict';

const fs = require('node:fs');

const BOT = 'github-actions[bot]';
const ISSUE_MARKER = '<!-- skills-exercise-instance -->';
const WORKFLOWS = [
  '0-start-exercise.yml',
  '1-step.yml',
  '2-step.yml',
  '3-step.yml',
];
const TOOLKIT_IMAGE_LABELS = new Map([
  ['https://octodex.github.com/images/supportcat.png', 'View the Support Octocat image'],
  ['https://octodex.github.com/images/Professortocat_v2.png', 'View the Professor Octocat image'],
  ['https://octodex.github.com/images/welcometocat.png', 'View the Welcome Octocat image'],
]);
const COMPLETION_TEMPLATE = 'exercise-toolkit/markdown-templates/step-feedback/exercise-finished.md';

const lessonMarker = (step) => `<!-- skills-lesson-step-${step} -->`;
const feedbackMarker = (step) => `<!-- skills-feedback-step-${step} -->`;
const transitionMarker = (step) => `<!-- skills-transition-step-${step} -->`;

function defaultRead(file) {
  return fs.readFileSync(file, 'utf8');
}

function accessibleToolkitTemplate(file, read = defaultRead) {
  const template = read(file);
  const images = template.match(/<img\b[^>]*>/gi) || [];
  if (images.length !== 1) {
    throw new Error(`Expected one image in toolkit template ${file}.`);
  }
  const image = images[0];
  const src = image.match(/\ssrc\s*=\s*(["'])(.*?)\1/i);
  const label = src && TOOLKIT_IMAGE_LABELS.get(src[2]);
  if (!label) {
    throw new Error(`Unexpected image in toolkit template ${file}; check its accessible label.`);
  }
  const altAttributes = [...image.matchAll(/\salt\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)];
  const altNames = image.match(/\salt(?=\s|=|\/?>)/gi) || [];
  if (altAttributes.length > 1 || altNames.length !== altAttributes.length) {
    throw new Error(`Invalid image alt text in toolkit template ${file}.`);
  }
  if (altAttributes.length === 1 && (altAttributes[0][1] ?? altAttributes[0][2]).trim()) {
    return template;
  }
  const labeled = altAttributes.length === 1
    ? image.replace(altAttributes[0][0], ` alt="${label}"`)
    : image.replace(/^<img\b/i, `<img alt="${label}"`);
  return template.replace(image, () => labeled);
}

function prepareCompletionTemplate({ read = defaultRead, write = fs.writeFileSync } = {}) {
  const template = accessibleToolkitTemplate(COMPLETION_TEMPLATE, read);
  write(COMPLETION_TEMPLATE, `${template}\n<!-- skills-exercise-completed -->\n`, 'utf8');
}

function botComments(comments, marker) {
  return comments.filter((comment) =>
    comment.user && comment.user.login === BOT && (comment.body || '').includes(marker)
  );
}

async function listComments(github, repo, issueNumber) {
  return github.paginate(github.rest.issues.listComments, {
    ...repo,
    issue_number: issueNumber,
    per_page: 100,
  });
}

async function ensureComment(github, repo, issueNumber, comments, marker, body) {
  const matches = botComments(comments, marker);
  if (matches.length > 1) {
    throw new Error(`More than one exercise comment has marker ${marker}; ask the maintainer for help.`);
  }
  if (matches.length === 1) return;
  const response = await github.rest.issues.createComment({
    ...repo,
    issue_number: issueNumber,
    body: `${body.trimEnd()}\n\n${marker}`,
  });
  comments.push(response.data);
}

async function ensureStep({ github, context, issueNumber, step, lessonFile, read = defaultRead, comments }) {
  if (![1, 2, 3].includes(step) || !Number.isInteger(issueNumber) || issueNumber < 1) {
    throw new Error('A valid exercise issue and step are required.');
  }
  const repo = context.repo;
  const existing = comments || await listComments(github, repo, issueNumber);
  if (step > 1) {
    const template = accessibleToolkitTemplate(
      'exercise-toolkit/markdown-templates/step-feedback/step-finished-prepare-next-step.md', read
    );
    if (!template.includes('{{ next_step_number }}')) {
      throw new Error('The toolkit transition template does not contain its expected step variable.');
    }
    await ensureComment(github, repo, issueNumber, existing, transitionMarker(step),
      template.replace('{{ next_step_number }}', String(step)));
  }
  await ensureComment(github, repo, issueNumber, existing, lessonMarker(step),
    read(lessonFile || `.github/steps/${step}-step.md`));
  await ensureComment(github, repo, issueNumber, existing, feedbackMarker(step),
    accessibleToolkitTemplate('exercise-toolkit/markdown-templates/step-feedback/watching-for-progress.md', read));
}

async function enableStep(github, repo, step) {
  const workflow_id = `${step}-step.yml`;
  await github.rest.actions.enableWorkflow({ ...repo, workflow_id });
  const response = await github.rest.actions.getWorkflow({ ...repo, workflow_id });
  if (response.data.state !== 'active') {
    throw new Error(`Step ${step} was not enabled. Run Recover exercise from the Actions tab.`);
  }
}

async function disableWorkflow(github, repo, workflow_id) {
  await github.rest.actions.disableWorkflow({ ...repo, workflow_id });
}

function currentStep(comments) {
  let step = 1;
  for (let number = 1; number <= 3; number += 1) {
    const lessons = botComments(comments, lessonMarker(number));
    const transitions = botComments(comments, transitionMarker(number));
    const feedback = botComments(comments, feedbackMarker(number));
    if (lessons.length || transitions.length || feedback.length) step = Math.max(step, number);
    if (number < 3 && feedback.some((comment) =>
      new RegExp(`^## Step ${number} - Passed\\b`, 'm').test(comment.body || '')
    )) {
      step = Math.max(step, number + 1);
    }
  }
  return step;
}

async function startOrRecover({ github, context, core, title, manual = false, read = defaultRead }) {
  const repo = context.repo;
  if (manual && context.actor.toLowerCase() !== repo.owner.toLowerCase()) {
    throw new Error('Only the owner of this personal exercise copy can run recovery.');
  }
  if (!title) throw new Error('The exercise issue title is required.');

  const issues = await github.paginate(github.rest.issues.listForRepo, {
    ...repo,
    state: 'all',
    per_page: 100,
  });
  const matches = issues.filter((issue) =>
    !issue.pull_request && (issue.title === title || (issue.body || '').includes(ISSUE_MARKER))
  );
  if (matches.length > 1) {
    throw new Error('More than one exercise issue was found. Ask the maintainer for help before recovering.');
  }
  let issue = matches[0];
  if (issue && !manual) {
    core.notice('The exercise issue already exists. Run Recover exercise if setup needs help.');
    return;
  }
  if (issue && issue.state === 'closed') {
    core.notice('The exercise issue is closed. Recovery did not change it.');
    return;
  }
  if (!issue) {
    const response = await github.rest.issues.create({
      ...repo,
      title,
      body: [
        'Welcome! Follow the lessons in the comments to complete this exercise.',
        '',
        'If setup or a transition stops, open **Actions**, select **Recover exercise**,',
        'and choose **Run workflow**. Then return to this issue.',
        '',
        ISSUE_MARKER,
      ].join('\n'),
    });
    issue = response.data;
  }
  const comments = await listComments(github, repo, issue.number);
  const step = currentStep(comments);
  await enableStep(github, repo, step);
  await ensureStep({ github, context, issueNumber: issue.number, step, read, comments });
  for (const workflow of WORKFLOWS) {
    if (workflow !== `${step}-step.yml`) await disableWorkflow(github, repo, workflow);
  }
  core.notice(`Step ${step} is ready in ${issue.html_url}.`);
  await core.summary.addHeading('Exercise ready')
    .addRaw(`Continue with step ${step}: `)
    .addLink('Open the exercise issue', issue.html_url)
    .write();
}

async function transition({ github, context, core, issueNumber, step, lessonFile, read = defaultRead }) {
  if (![1, 2].includes(step)) throw new Error('Only steps 1 and 2 have a next lesson.');
  const repo = context.repo;
  const next = step + 1;
  const { data: issue } = await github.rest.issues.get({ ...repo, issue_number: issueNumber });
  if (!issue || issue.pull_request) throw new Error('The exercise must use an issue, not a pull request.');
  if (issue.state === 'closed') {
    core.notice('The exercise issue is closed; the old transition was skipped.');
    return;
  }
  if (issue.state !== 'open') throw new Error('The exercise issue has an unexpected state.');
  const comments = await listComments(github, repo, issueNumber);
  if (currentStep(comments) > next) {
    core.notice(`Later progress was recorded; the step ${step} transition was skipped.`);
    return;
  }
  await enableStep(github, repo, next);
  await ensureStep({ github, context, issueNumber, step: next, lessonFile, read, comments });
  await disableWorkflow(github, repo, `${step}-step.yml`);
}

async function postReview({ github, context, issueNumber, reviewFile = '.github/steps/x-review.md', read = defaultRead }) {
  const repo = context.repo;
  const comments = await listComments(github, repo, issueNumber);
  await ensureComment(github, repo, issueNumber, comments, '<!-- skills-review-transition -->',
    accessibleToolkitTemplate('exercise-toolkit/markdown-templates/step-feedback/lesson-review.md', read));
  await ensureComment(github, repo, issueNumber, comments, '<!-- skills-review -->',
    read(reviewFile));
}

async function closeIssue({ github, context, issueNumber }) {
  const params = { ...context.repo, issue_number: issueNumber };
  const response = await github.rest.issues.get(params);
  if (response.data.pull_request) throw new Error('The exercise must use an issue, not a pull request.');
  if (response.data.state === 'open') {
    await github.rest.issues.update({ ...params, state: 'closed' });
  } else if (response.data.state !== 'closed') {
    throw new Error('The exercise issue has an unexpected state.');
  }
}

module.exports = {
  accessibleToolkitTemplate, prepareCompletionTemplate, startOrRecover, transition, postReview, closeIssue,
};
