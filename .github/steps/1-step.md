## Step 1: Build your CI

The shop already has a few passing tests. Create a workflow that runs them when the repository changes.

### 📖 Theory: Workflows and jobs

A workflow defines the events and jobs that automate a repository task. A CI job can check out the code, set up Python, and run tests on a GitHub-hosted runner.

#### References

- [Understanding GitHub Actions](https://docs.github.com/en/actions/get-started/understand-github-actions)
- [Building and testing Python](https://docs.github.com/en/actions/tutorials/build-and-test-code/python)

### ⌨️ Activity: Create and run the workflow

1. In your copy of the repository, select **Code**, then **Add file** and **Create new file**. Name the file `.github/workflows/ci.yml`.
1. Name the workflow `Python CI`. Configure it to run on both `push` and `pull_request`, without branch or path filters, and set workflow permissions to `contents: read`.
1. Add a job named `test` that runs on `ubuntu-latest`. Add these steps in order:

   - `Check out repository`: use `actions/checkout@v7`.
   - `Set up Python`: use `actions/setup-python@v7` with Python version `3.12`.
   - `Run unit tests`: run `python -m unittest discover -s tests -v`.

1. Commit the file directly to your copy's default branch. Open **Actions**, select **Python CI**, and inspect the completed run and its test step.
1. Return to this exercise issue and comment exactly `check step 1`.
1. Wait a moment for Mona to check your work, provide feedback, and share the next lesson.

<details>
<summary>Having trouble? 🤷</summary><br/>

- Check the filename, YAML indentation, step names, and whether Actions is enabled in your copy.
- Wait for the CI run to finish before commenting. If a check fails, correct the workflow, commit the change, and comment `check step 1` again.
- If you need a reference, use this example:

  ```yaml
  name: Python CI

  on:
    push:
    pull_request:

  permissions:
    contents: read

  jobs:
    test:
      runs-on: ubuntu-latest
      steps:
        - name: Check out repository
          uses: actions/checkout@v7
        - name: Set up Python
          uses: actions/setup-python@v7
          with:
            python-version: "3.12"
        - name: Run unit tests
          run: python -m unittest discover -s tests -v
  ```

</details>
