# Maintainer notes

The application and its tests are self-contained. Run the initial tests with Python 3.12:

```shell
python -m unittest discover -s tests -v
```

Run the grader and workflow-queue checks with Ruby:

```shell
ruby .github/tests/check-exercise-test.rb
```

Run the recovery and transition tests with Node.js 26:

```shell
node --test .github/tests/exercise-progress-cases.cjs
```

The shipping defect is intentional. The added test and its fix are performed in the learner's copy, not in this template.

The three step workflows use one reusable grader. It checks the workflow configuration, the current commit's completed CI run and test count, a prior failed run for the unchanged added test, and the final security settings. Evaluation has read-only repository and Actions permissions; a separate job posts feedback.

Startup and completion use local idempotent logic rather than the toolkit's reusable start and finish workflows. They preserve the README and reuse the pinned toolkit's feedback templates. Hidden markers in the exercise issue and bot comments identify the exercise, lessons, and feedback; do not remove them.

The progress, transition, review, and completion templates receive accessible image-link labels at runtime. The completion job edits only its runner's toolkit checkout. When changing the toolkit version, verify the expected image sources and labels; unexpected template images fail the run rather than producing unnamed links.

Exercise requests share a concurrency group using GitHub Actions `queue: max`, which retains up to 100 pending runs. Comments that do not match the copy owner's step command use separate groups. A transition rechecks the current issue and lesson before changing workflows, so an old run cannot reactivate an earlier step.

GitHub Actions supports `queue: max`, but actionlint 1.7.12 reports it as an unknown key. To check for other errors with that version, run:

```shell
actionlint -ignore '^unexpected key "queue" for "concurrency" section' .github/workflows/*.yml
```

The Ruby tests above separately verify the queue settings in every tracking workflow.

If setup or a transition stops, the copy's owner can run **Actions > Recover exercise**. Recovery reuses the exercise issue, resumes the latest lesson, and does not change repository files. A closed exercise is not reopened. For a reset, create a fresh template copy.

Before the final release, confirm the MIT copyright holder, add the license, and update the README footer. Test a fresh template copy end to end, including automatic startup, issue feedback, failure and retry paths, completion, GitHub Actions permissions, and timing. After any transfer, update both the README's Copy Exercise badge and text link to the new template owner and repository.
