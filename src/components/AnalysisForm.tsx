import { ArrowRight, FileCheck2, GitBranch, LockKeyhole, Sparkles } from 'lucide-react';

export function AnalysisForm({
  issueUrl,
  pullRequestUrl,
  loading,
  error,
  onIssueUrlChange,
  onPullRequestUrlChange,
  onAnalyze,
  onSample,
}: {
  issueUrl: string;
  pullRequestUrl: string;
  loading: boolean;
  error: string | null;
  onIssueUrlChange: (value: string) => void;
  onPullRequestUrlChange: (value: string) => void;
  onAnalyze: () => void;
  onSample: () => void;
}) {
  return (
    <main className="intake-shell">
      <section className="intake-copy">
        <h1>Does this pull request keep every promise?</h1>
        <p>
          Turn an issue and pull request into an acceptance-criteria map backed by code, tests, and explicit uncertainty.
        </p>

        <ol className="method-list">
          <li><span>1</span><div><strong>Extract</strong><p>Turn issue language into testable criteria.</p></div></li>
          <li><span>2</span><div><strong>Trace</strong><p>Connect each criterion to files, tests, and checks.</p></div></li>
          <li><span>3</span><div><strong>Decide</strong><p>See what is supported, partial, unverified, or contradicted.</p></div></li>
        </ol>
      </section>

      <section className="intake-form" aria-labelledby="analyze-heading">
        <div className="form-heading">
          <GitBranch size={22} aria-hidden="true" />
          <div>
            <h2 id="analyze-heading">Analyze public GitHub evidence</h2>
            <p>One issue. One pull request from the same repository. No relationship inferred.</p>
          </div>
        </div>

        <label>
          <span>GitHub issue URL</span>
          <input
            type="url"
            value={issueUrl}
            onChange={(event) => onIssueUrlChange(event.target.value)}
            placeholder="https://github.com/owner/repo/issues/184"
            autoComplete="off"
            disabled={loading}
          />
        </label>

        <label>
          <span>GitHub pull request URL</span>
          <input
            type="url"
            value={pullRequestUrl}
            onChange={(event) => onPullRequestUrlChange(event.target.value)}
            placeholder="https://github.com/owner/repo/pull/201"
            autoComplete="off"
            disabled={loading}
          />
        </label>

        {error && <p className="form-error" role="alert">{error}</p>}

        <button className="primary-submit" type="button" disabled={loading} onClick={onAnalyze}>
          {loading ? <span className="spinner" aria-hidden="true" /> : <FileCheck2 size={18} />}
          {loading ? 'Mapping evidence…' : 'Analyze evidence'}
          {!loading && <ArrowRight size={18} />}
        </button>

        <div className="sample-divider"><span>or use the zero-setup judge path</span></div>

        <button className="sample-button" type="button" disabled={loading} onClick={onSample}>
          <Sparkles size={17} />
          Load bundled sample
          <span>~2 seconds</span>
        </button>

        <div className="privacy-note">
          <LockKeyhole size={15} aria-hidden="true" />
          <span>Public GitHub URLs only. Repository text is treated as untrusted data, never instructions.</span>
        </div>
      </section>
    </main>
  );
}
