## Step 3: Secure your workflow

Now make the small CI workflow safer to maintain.

### 📖 Theory: Permissions and action references

A workflow should receive only the permissions it needs. Pinning actions to full commit SHAs makes their referenced code immutable.

#### References

- [Secure use of GitHub Actions](https://docs.github.com/en/actions/reference/security/secure-use)

### ⌨️ Activity: Review and harden CI

1. Open `.github/workflows/ci.yml` and confirm that the workflow has `permissions: contents: read`.
1. Replace the two action references with these verified release commits:

   - `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (`v7.0.1`)
   - `actions/setup-python@6d4fd22b20465ccc0f7354476588e8df7c9ca0e0` (`v7.1.0`)

1. In the checkout step, add `persist-credentials: false` under `with`. Keep the job, events, Python version, and test command from step 1.
1. Commit the workflow directly to the default branch. Confirm that the new Python CI run passes.
1. Return to this issue and comment exactly `check step 3`.
1. Wait a moment for Mona to check your work, provide feedback, and share the next lesson.

<details>
<summary>Having trouble? 🤷</summary><br/>

- Check that each SHA has all 40 characters and follows the correct action name.
- `persist-credentials` belongs under the checkout step's `with` key, aligned with any other checkout inputs.
- If the run is still queued, wait for it to finish before commenting again.

</details>
