require 'fileutils'
require 'minitest/autorun'
require 'tmpdir'
require_relative '../scripts/check-exercise'

class FakeGitHubApi
  attr_accessor :runs, :jobs_by_run, :logs, :files, :comparison

  def initialize
    @runs = []
    @jobs_by_run = {}
    @logs = {}
    @files = {}
    @comparison = { 'status' => 'ahead', 'ahead_by' => 1 }
  end

  def workflow_runs(_branch)
    @runs
  end

  def jobs(run_id)
    @jobs_by_run.fetch(run_id)
  end

  def job_log(job_id)
    @logs.fetch(job_id)
  end

  def file_at(path, sha)
    @files[[path, sha]]
  end

  def compare(_before, _after)
    @comparison
  end
end

class ExerciseCheckTest < Minitest::Test
  CURRENT = 'c' * 40
  EARLIER = 'b' * 40

  def setup
    @root = Dir.mktmpdir('skills-check-')
    FileUtils.mkdir_p(File.join(@root, '.github/workflows'))
    FileUtils.mkdir_p(File.join(@root, 'tests'))
    @api = FakeGitHubApi.new
  end

  def teardown
    FileUtils.remove_entry(@root)
  end

  def checker(language)
    ExerciseCheck.new(language: language, root: @root, api: @api, branch: 'main', commit: CURRENT)
  end

  def write_workflow(language, hardened: false)
    config = ExerciseCheck::LANGUAGES.fetch(language)
    checkout_ref = hardened ? ExerciseCheck::CHECKOUT_SHA : 'v7'
    setup_ref = hardened ? config[:setup_sha] : 'v7'
    lines = [
      'name: CI', 'on:', '  push:', '  pull_request:',
      'permissions:', '  contents: read', 'jobs:', '  test:',
      '    runs-on: ubuntu-latest', '    steps:',
      '      - name: Check out repository', "        uses: actions/checkout@#{checkout_ref}"
    ]
    lines.concat(['        with:', '          persist-credentials: false']) if hardened
    lines.concat([
      "      - name: #{config[:setup_name]}",
      "        uses: #{config[:setup]}@#{setup_ref}",
      '        with:', "          #{config[:version_key]}: \"#{config[:version]}\"",
      '      - name: Run unit tests', "        run: #{config[:command]}"
    ])
    File.write(File.join(@root, '.github/workflows/ci.yml'), lines.join("\n") + "\n")
  end

  def job(id, conclusion)
    {
      'id' => id,
      'name' => 'test',
      'status' => 'completed',
      'conclusion' => conclusion,
      'steps' => [{ 'name' => 'Run unit tests', 'status' => 'completed', 'conclusion' => conclusion }]
    }
  end

  def make_run(id, sha, conclusion)
    {
      'id' => id, 'head_sha' => sha, 'head_branch' => 'main', 'event' => 'push',
      'status' => 'completed', 'conclusion' => conclusion
    }
  end

  def test_workflow_and_hardening_for_both_languages
    %w[python javascript].each do |language|
      write_workflow(language)
      checker(language).workflow
      assert_raises(ExerciseCheckError) { checker(language).security }

      write_workflow(language, hardened: true)
      checker(language).workflow
      checker(language).security
    end
  end

  def test_workflow_requires_both_events_and_least_privilege
    write_workflow('python')
    path = File.join(@root, '.github/workflows/ci.yml')
    original = File.read(path)
    File.write(path, original.sub("  pull_request:\n", ''))
    assert_raises(ExerciseCheckError) { checker('python').workflow }
    File.write(path, original.sub('contents: read', 'contents: write'))
    assert_raises(ExerciseCheckError) { checker('python').workflow }
    File.write(path, original.sub('python -m unittest discover -s tests -v', 'echo success'))
    assert_raises(ExerciseCheckError) { checker('python').workflow }
  end

  def test_current_run_requires_the_current_sha_and_actual_tests
    @api.runs = [make_run(1, CURRENT, 'success')]
    @api.jobs_by_run[1] = [job(10, 'success')]
    @api.logs[10] = "Ran 3 tests in 0.01s\nOK\n"
    checker('python').current_run(1)
    assert_raises(ExerciseCheckError) { checker('python').current_run(2) }
    @api.logs[10] = "Ran 0 tests in 0.01s\nOK\n"
    assert_raises(ExerciseCheckError) { checker('python').current_run(1) }
    @api.runs = [make_run(1, EARLIER, 'success')]
    assert_raises(ExerciseCheckError) { checker('python').current_run(1) }
  end

  def test_javascript_test_count_is_checked
    @api.runs = [make_run(1, CURRENT, 'success')]
    @api.jobs_by_run[1] = [job(10, 'success')]
    @api.logs[10] = "# tests 4\n# pass 4\n"
    checker('javascript').current_run(2)
    @api.logs[10] = "# tests 0\n# pass 0\n"
    assert_raises(ExerciseCheckError) { checker('javascript').current_run(1) }
  end

  def test_recovery_requires_an_earlier_failed_test_and_preserves_it
    content = <<~PYTHON
      import unittest
      from shop import shipping_cents
      class ShippingTests(unittest.TestCase):
          def test_empty_cart_has_no_shipping(self):
              self.assertEqual(shipping_cents(0), 0)
    PYTHON
    path = 'tests/test_shipping.py'
    File.write(File.join(@root, path), content)
    @api.runs = [make_run(2, EARLIER, 'failure')]
    @api.jobs_by_run[2] = [job(20, 'failure')]
    @api.logs[20] = 'test_empty_cart_has_no_shipping (test_shipping.ShippingTests) ... FAIL'
    @api.files[[path, EARLIER]] = content
    checker('python').recovery

    @api.files[[path, EARLIER]] = content + "\n# changed"
    assert_raises(ExerciseCheckError) { checker('python').recovery }
    @api.files[[path, EARLIER]] = content
    @api.comparison = { 'status' => 'identical', 'ahead_by' => 0 }
    assert_raises(ExerciseCheckError) { checker('python').recovery }
    @api.comparison = { 'status' => 'ahead', 'ahead_by' => 1 }
    @api.logs[20] = "test_empty_cart_has_no_shipping (test_shipping.ShippingTests) ... ok\nFAIL: another_test"
    assert_raises(ExerciseCheckError) { checker('python').recovery }
  end

  def test_recovery_checks_the_javascript_test
    content = <<~JS
      const { shippingCents } = require('../shop');
      test('empty cart has no shipping', () => {
        assert.strictEqual(shippingCents(0), 0);
      });
    JS
    path = 'tests/shipping.test.js'
    File.write(File.join(@root, path), content)
    @api.runs = [make_run(2, EARLIER, 'failure')]
    @api.jobs_by_run[2] = [job(20, 'failure')]
    @api.logs[20] = "\u2716 empty cart has no shipping (1ms)"
    @api.files[[path, EARLIER]] = content
    checker('javascript').recovery
    @api.logs[20] = 'not ok 4 - empty cart has no shipping'
    checker('javascript').recovery
    @api.logs[20] = "ok 4 - empty cart has no shipping\nnot ok 3 - another test"
    assert_raises(ExerciseCheckError) { checker('javascript').recovery }
  end

  def test_api_errors_are_reported
    api = GitHubApi.new('example/exercise', 'token')
    response = Net::HTTPForbidden.new('1.1', '403', 'Forbidden')
    api.stub(:request, response) do
      error = assert_raises(ExerciseCheckError) { api.workflow_runs('main') }
      assert_match(/HTTP 403/, error.message)
    end
  end

  def test_job_log_redirect_does_not_send_the_token
    api = GitHubApi.new('example/exercise', 'secret-token')
    redirect = Net::HTTPFound.new('1.1', '302', 'Found')
    redirect['location'] = 'https://logs.example.com/job'
    response = Net::HTTPOK.new('1.1', '200', 'OK')
    response.define_singleton_method(:body) { 'test log' }
    http = Object.new
    captured_request = nil
    http.define_singleton_method(:request) do |request|
      captured_request = request
      response
    end
    connection = ->(*_args, **_kwargs, &block) { block.call(http) }
    api.stub(:request, redirect) do
      Net::HTTP.stub(:start, connection) do
        assert_equal 'test log', api.job_log(10)
      end
    end
    assert_nil captured_request['Authorization']
  end

  def test_tracking_workflows_queue_exercise_requests_without_canceling_pending_runs
    files = %w[0-start-exercise.yml 1-step.yml 2-step.yml 3-step.yml recover-exercise.yml]
    files.each do |file|
      document = YAML.safe_load(File.read(File.join(__dir__, '..', 'workflows', file)))
      concurrency = document.fetch('concurrency')
      assert_equal 'max', concurrency.fetch('queue'), file
      assert_equal false, concurrency.fetch('cancel-in-progress'), file
      group = concurrency.fetch('group')
      if (number = file[/\A([123])-step\.yml\z/, 1])
        expected = "${{ github.event.comment.user.login == github.event.repository.owner.login && " \
                   "github.event.comment.body == 'check step #{number}' && " \
                   "format('skills-exercise-{0}', github.repository) || " \
                   "format('skills-ignored-{0}', github.run_id) }}"
        assert_equal expected, group.gsub(/\s+/, ' ').strip, file
      else
        assert_equal 'skills-exercise-${{ github.repository }}', group, file
      end
    end
  end
end
