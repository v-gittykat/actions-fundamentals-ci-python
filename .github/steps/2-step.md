## Step 2: Diagnose and fix

The shop charges 500 cents for shipping a nonempty cart. An empty cart should have no shipping charge.

### 📖 Theory: Failing tests

A failing test shows that the actual result differs from the expected result. The failed step's log helps locate the problem; a new commit starts a run that includes the fix.

#### References

- [Using workflow run logs](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-workflow-run-logs)

### ⌨️ Activity 1: Reveal the problem

1. Create `tests/test_shipping.py` in your repository with this additional test:

   ```python
   import unittest

   from shop import shipping_cents


   class ShippingTests(unittest.TestCase):
       def test_empty_cart_has_no_shipping(self):
           self.assertEqual(shipping_cents(0), 0)
   ```

1. Commit the file directly to the default branch. In **Actions**, open the new **Python CI** run and inspect the failed `Run unit tests` step.

<details>
<summary>Having trouble? 🤷</summary><br/>

- Check that the file is named `tests/test_shipping.py` and that the test imports `shipping_cents`.
- Wait for the run to complete. Its test output should show the expected and actual shipping charges.
- Keep the new test in place for the next activity.

</details>

### ⌨️ Activity 2: Fix the cause

1. Use the log and the expected shipping behavior to correct `shipping_cents` in `shop.py`. Keep `tests/test_shipping.py` unchanged.
1. Commit the fix directly to the default branch. Open the **new** Python CI run and confirm that its tests pass.
1. Return to this issue and comment exactly `check step 2`.
1. Wait a moment for Mona to check your work, provide feedback, and share the next lesson.

<details>
<summary>Having trouble? 🤷</summary><br/>

- An empty cart should have a shipping charge of `0`; the existing nonempty-cart test should still pass.
- Re-running the old failed run tests its original commit. Look for the new run created by your fix instead.
- If feedback says the test or runs are missing, wait for the runs to finish and comment `check step 2` again.

</details>
