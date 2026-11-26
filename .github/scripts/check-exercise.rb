require 'base64'
require 'json'
require 'net/http'
require 'uri'
require 'yaml'

class ExerciseCheckError < StandardError; end

class GitHubApi
  def initialize(repository, token, api_url = 'https://api.github.com')
    unless repository.match?(/\A[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\z/) && !token.empty?
      raise ExerciseCheckError, 'A repository and a read-only GitHub token are required.'
    end
    @repository = repository
    @token = token
    @api_url = api_url.sub(%r{/\z}, '')
  end

  def workflow_runs(branch)
    json('actions/workflows/ci.yml/runs', { branch: branch, event: 'push', per_page: 100 }, allow_missing: false)
      .fetch('workflow_runs')
  end

  def jobs(run_id)
    json("actions/runs/#{Integer(run_id)}/jobs", { per_page: 100 }, allow_missing: false).fetch('jobs')
  end

  def compare(before, after)
    validate_sha(before)
    validate_sha(after)
    json("compare/#{before}...#{after}")
  end

  def file_at(path, sha)
    validate_sha(sha)
    data = json("contents/#{path}", { ref: sha }, allow_missing: true)
    return nil if data.nil?
    raise ExerciseCheckError, 'GitHub did not return a base64-encoded test file.' unless data['encoding'] == 'base64'

    Base64.decode64(data.fetch('content'))
  end

  def job_log(job_id)
    response = request("actions/jobs/#{Integer(job_id)}/logs")
    return response.body if response.is_a?(Net::HTTPSuccess)
    unless response.is_a?(Net::HTTPRedirection) && response['location']
      raise ExerciseCheckError, "GitHub could not provide job logs (HTTP #{response.code})."
    end

    uri = URI.parse(response['location'])
    3.times do
      raise ExerciseCheckError, 'GitHub returned an unsafe job-log URL.' unless uri.is_a?(URI::HTTPS) && !uri.userinfo

      downloaded = Net::HTTP.start(uri.host, uri.port, use_ssl: true, open_timeout: 10, read_timeout: 30) do |http|
        http.request(Net::HTTP::Get.new(uri))
      end
      return downloaded.body if downloaded.is_a?(Net::HTTPSuccess)
      unless downloaded.is_a?(Net::HTTPRedirection) && downloaded['location']
        raise ExerciseCheckError, "The job log could not be downloaded (HTTP #{downloaded.code})."
      end
      uri = URI.join(uri.to_s, downloaded['location'])
    end
    raise ExerciseCheckError, 'The job log exceeded the redirect limit.'
  end

  private

  def validate_sha(sha)
    raise ExerciseCheckError, 'A workflow run returned an invalid commit SHA.' unless sha.match?(/\A[0-9a-f]{40}\z/i)
  end

  def json(path, query = {}, allow_missing: false)
    response = request(path, query)
    return nil if allow_missing && response.code == '404'
    unless response.is_a?(Net::HTTPSuccess)
      raise ExerciseCheckError, "GitHub API request failed for #{path} (HTTP #{response.code})."
    end
    JSON.parse(response.body)
  end

  def request(path, query = {})
    uri = URI.parse("#{@api_url}/repos/#{@repository}/#{path}")
    uri.query = URI.encode_www_form(query) unless query.empty?
    request = Net::HTTP::Get.new(uri)
    request['Accept'] = 'application/vnd.github+json'
    request['Authorization'] = "Bearer #{@token}"
    request['X-GitHub-Api-Version'] = '2022-11-28'
    Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == 'https', open_timeout: 10, read_timeout: 30) do |http|
      http.request(request)
    end
  end
end

class ExerciseCheck
  CHECKOUT_SHA = '3d3c42e5aac5ba805825da76410c181273ba90b1'.freeze
  LANGUAGES = {
    'python' => {
      setup: 'actions/setup-python',
      setup_sha: '6d4fd22b20465ccc0f7354476588e8df7c9ca0e0',
      setup_name: 'Set up Python',
      version_key: 'python-version',
      version: '3.12',
      command: 'python -m unittest discover -s tests -v',
      added_test: 'tests/test_shipping.py',
      test_marker: 'test_empty_cart_has_no_shipping',
      assertion: 'self.assertEqual(shipping_cents(0),0)'
    },
    'javascript' => {
      setup: 'actions/setup-node',
      setup_sha: '949feb2413d6458794dcd2491c4babbbce0c15c1',
      setup_name: 'Set up Node.js',
      version_key: 'node-version',
      version: '26',
      command: 'node --test',
      added_test: 'tests/shipping.test.js',
      test_marker: 'empty cart has no shipping',
      assertion: 'assert.strictEqual(shippingCents(0),0)'
    }
  }.freeze

  def initialize(language:, root: '.', api: nil, branch: nil, commit: nil)
    @config = LANGUAGES.fetch(language) { raise ExerciseCheckError, "Unknown exercise language: #{language}" }
    @language = language
    @root = root
    @api = api
    @branch = branch
    @commit = commit
  end

  def workflow
    data = YAML.safe_load(File.read(File.join(@root, '.github/workflows/ci.yml')))
    require_condition(data.is_a?(Hash), 'The CI workflow must be a YAML mapping.')
    events = data['on'] || data[true]
    %w[push pull_request].each do |event|
      present = events.is_a?(Array) && events.include?(event)
      present ||= events.is_a?(Hash) && events.key?(event) && [nil, {}].include?(events[event])
      require_condition(present, "Configure the #{event} event without filters.")
    end

    require_condition(data['permissions'] == { 'contents' => 'read' }, 'Set workflow permissions to contents: read.')
    jobs = data['jobs']
    require_condition(jobs.is_a?(Hash) && jobs['test'].is_a?(Hash), 'Create a job with the ID test.')
    job = jobs['test']
    require_condition(job['runs-on'] == 'ubuntu-latest', 'Run the test job on ubuntu-latest.')
    require_condition(job['permissions'].nil? || job['permissions'] == { 'contents' => 'read' },
                      'The test job must not broaden the workflow permissions.')
    steps = job['steps']
    require_condition(steps.is_a?(Array), 'Add the checkout, setup, and test steps.')
    checkout = step(steps, 'Check out repository')
    setup = step(steps, @config[:setup_name])
    tests = step(steps, 'Run unit tests')
    require_condition(steps.index(checkout) < steps.index(setup) && steps.index(setup) < steps.index(tests),
                      'Run checkout, setup, and tests in that order.')
    allowed_action(checkout['uses'], 'actions/checkout', CHECKOUT_SHA)
    allowed_action(setup['uses'], @config[:setup], @config[:setup_sha])
    require_condition(setup['with'].is_a?(Hash) &&
                      setup['with'][@config[:version_key]].to_s == @config[:version],
                      "Set #{@config[:version_key]} to #{@config[:version]}.")
    require_condition(tests['run'].is_a?(String) && tests['run'].strip == @config[:command],
                      "Use the test command #{@config[:command]}.")
    [checkout, setup]
  end

  def security
    checkout, setup = workflow
    require_condition(checkout['uses'] == "actions/checkout@#{CHECKOUT_SHA}",
                      'Pin actions/checkout to the supplied full commit SHA.')
    require_condition(setup['uses'] == "#{@config[:setup]}@#{@config[:setup_sha]}",
                      'Pin the setup action to the supplied full commit SHA.')
    require_condition(checkout['with'].is_a?(Hash) &&
                      checkout['with']['persist-credentials'].to_s == 'false',
                      'Set persist-credentials: false on the checkout step.')
  end

  def current_run(step_number)
    require_condition([1, 2, 3].include?(step_number), 'The exercise step must be 1, 2, or 3.')
    run = @api.workflow_runs(@branch).find do |candidate|
      candidate['head_sha'] == @commit && candidate['head_branch'] == @branch &&
        candidate['event'] == 'push' && candidate['status'] == 'completed' &&
        candidate['conclusion'] == 'success'
    end
    require_condition(!run.nil?, 'Wait for a successful push-triggered CI run for the current commit.')
    job = test_job(run, 'success')
    require_condition(!job.nil?, 'The test job and Run unit tests step must both succeed.')
    log = @api.job_log(job.fetch('id'))
    count = if @language == 'python'
              log[/\bRan\s+(\d+)\s+tests?\b/i, 1]
            else
              log[/\btests\s+(\d+)\b/i, 1]
            end
    minimum = step_number == 1 ? 3 : 4
    require_condition(count && count.to_i >= minimum,
                      "The CI log must show at least #{minimum} tests executed.")
  end

  def recovery
    path = @config[:added_test]
    content = File.read(File.join(@root, path))
    require_condition(content.include?(@config[:test_marker]) &&
                      content.gsub(/\s+/, '').include?(@config[:assertion]),
                      'Keep the supplied empty-cart shipping test in place.')
    failures = @api.workflow_runs(@branch).select do |run|
      run['event'] == 'push' && run['head_branch'] == @branch && run['status'] == 'completed' &&
        run['conclusion'] == 'failure' && run['head_sha'] != @commit
    end
    failures.each do |run|
      previous = @api.file_at(path, run.fetch('head_sha'))
      next unless previous && previous.gsub("\r\n", "\n") == content.gsub("\r\n", "\n")

      comparison = @api.compare(run.fetch('head_sha'), @commit)
      next unless comparison['status'] == 'ahead' && comparison['ahead_by'].to_i.positive?

      job = test_job(run, 'failure')
      next unless job
      next unless expected_test_failed?(@api.job_log(job.fetch('id')))

      return
    end
    raise ExerciseCheckError, 'Find a failed test run for the added test, then fix it in a later commit.'
  end

  private

  def require_condition(condition, message)
    raise ExerciseCheckError, message unless condition
  end

  def step(steps, name)
    found = steps.find { |item| item.is_a?(Hash) && item['name'] == name }
    require_condition(!found.nil?, "Add the step named #{name}.")
    found
  end

  def allowed_action(reference, action, sha)
    require_condition(["#{action}@v7", "#{action}@#{sha}"].include?(reference),
                      "Use #{action}@v7 or its supplied full commit SHA.")
  end

  def expected_test_failed?(log)
    marker = Regexp.escape(@config[:test_marker])
    if @language == 'python'
      log.match?(/#{marker}[^\r\n]*\.\.\.\s+(?:FAIL|ERROR)\b/)
    else
      log.match?(/(?:\u2716\s+|not ok\s+\d+\s+-\s*)#{marker}\b/)
    end
  end

  def test_job(run, result)
    @api.jobs(run.fetch('id')).find do |job|
      test_step = (job['steps'] || []).find { |item| item['name'] == 'Run unit tests' }
      job['name'] == 'test' && job['status'] == 'completed' && job['conclusion'] == result &&
        test_step && test_step['status'] == 'completed' && test_step['conclusion'] == result
    end
  end
end

if $PROGRAM_NAME == __FILE__
  begin
    language = ENV.fetch('EXERCISE_LANGUAGE')
    mode = ARGV.fetch(0)
    options = { language: language }
    if %w[current-run recovery].include?(mode)
      event = JSON.parse(File.read(ENV.fetch('GITHUB_EVENT_PATH')))
      options[:api] = GitHubApi.new(ENV.fetch('GITHUB_REPOSITORY'), ENV.fetch('GH_TOKEN'),
                                   ENV.fetch('GITHUB_API_URL', 'https://api.github.com'))
      options[:branch] = event.fetch('repository').fetch('default_branch')
      options[:commit] = ENV.fetch('GITHUB_SHA')
    end
    check = ExerciseCheck.new(**options)
    case mode
    when 'workflow'
      check.workflow
    when 'security'
      check.security
    when 'current-run'
      check.current_run(Integer(ARGV.fetch(1)))
    when 'recovery'
      check.recovery
    else
      raise ExerciseCheckError, "Unknown check: #{mode}"
    end
    puts "#{mode} passed."
  rescue ExerciseCheckError, Psych::Exception, JSON::ParserError, KeyError, IndexError, ArgumentError, SystemCallError => e
    warn "Check failed: #{e.message}"
    exit 1
  end
end
