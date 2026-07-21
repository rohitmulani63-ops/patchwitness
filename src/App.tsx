import { useEffect, useMemo, useState } from 'react';
import { AnalysisForm } from './components/AnalysisForm';
import { AnalysisGuardrails } from './components/AnalysisGuardrails';
import { AppHeader } from './components/AppHeader';
import { CriteriaTable } from './components/CriteriaTable';
import { EvidenceInspector } from './components/EvidenceInspector';
import { InfoPanel } from './components/InfoPanel';
import { MaintainerBrief } from './components/MaintainerBrief';
import { SourceRail } from './components/SourceRail';
import { WorkflowRail } from './components/WorkflowRail';
import { SAMPLE_ANALYSIS_INPUT } from './data/sample';
import { analyzeIssueToPr } from './lib/analyzer';
import type { AnalysisResult } from './types';

type InfoPanelKind = 'examples' | 'method' | null;
type AnalyzedSources = { issueUrl: string; pullRequestUrl: string };

const sampleIssueUrl = SAMPLE_ANALYSIS_INPUT.issue.url ?? 'https://github.com/patchwitness/audit-kit/issues/184';
const samplePullRequestUrl = SAMPLE_ANALYSIS_INPUT.pullRequest.url ?? 'https://github.com/patchwitness/audit-kit/pull/201';
const sampleSources: AnalyzedSources = { issueUrl: sampleIssueUrl, pullRequestUrl: samplePullRequestUrl };

export default function App() {
  const [issueUrl, setIssueUrl] = useState(sampleIssueUrl);
  const [pullRequestUrl, setPullRequestUrl] = useState(samplePullRequestUrl);
  const [result, setResult] = useState<AnalysisResult | null>(() => analyzeIssueToPr(SAMPLE_ANALYSIS_INPUT));
  const [analyzedSources, setAnalyzedSources] = useState<AnalyzedSources>(sampleSources);
  const [selectedId, setSelectedId] = useState('');
  const [isSample, setIsSample] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceCollapsed, setSourceCollapsed] = useState(false);
  const [infoPanel, setInfoPanel] = useState<InfoPanelKind>(null);

  useEffect(() => {
    const preferred = result?.assessments.find((assessment) => assessment.state === 'Contradicted') ?? result?.assessments[0];
    if (preferred) setSelectedId(preferred.criterion.id);
  }, [result]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setInfoPanel(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const selectedAssessment = useMemo(
    () => result?.assessments.find((assessment) => assessment.criterion.id === selectedId) ?? result?.assessments[0],
    [result, selectedId],
  );

  const selectedIndex = result && selectedAssessment
    ? result.assessments.findIndex((assessment) => assessment.criterion.id === selectedAssessment.criterion.id)
    : 0;

  function startNewAnalysis() {
    setResult(null);
    setError(null);
    setInfoPanel(null);
    setIssueUrl('');
    setPullRequestUrl('');
    setIsSample(false);
  }

  async function loadSample() {
    setLoading(true);
    setError(null);
    setIssueUrl(sampleIssueUrl);
    setPullRequestUrl(samplePullRequestUrl);
    await new Promise((resolve) => window.setTimeout(resolve, 650));
    setAnalyzedSources(sampleSources);
    setResult(analyzeIssueToPr(SAMPLE_ANALYSIS_INPUT));
    setIsSample(true);
    setLoading(false);
  }

  async function analyzePublicUrls() {
    const submittedIssueUrl = issueUrl.trim();
    const submittedPullRequestUrl = pullRequestUrl.trim();

    if (!submittedIssueUrl || !submittedPullRequestUrl) {
      setError('Add one public GitHub issue URL and one pull request URL.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueUrl: submittedIssueUrl, pullRequestUrl: submittedPullRequestUrl }),
      });
      const payload = await response.json() as AnalysisResult | { error?: string | { code?: string; message?: string; details?: unknown } };
      if (!response.ok || !('schemaVersion' in payload)) {
        const apiError = 'error' in payload
          ? typeof payload.error === 'string'
            ? payload.error
            : payload.error?.message
          : undefined;
        throw new Error(apiError || 'GitHub analysis failed.');
      }
      setAnalyzedSources({ issueUrl: submittedIssueUrl, pullRequestUrl: submittedPullRequestUrl });
      setResult(payload as AnalysisResult);
      setIsSample(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'GitHub analysis failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app-shell">
      <AppHeader
        infoPanel={infoPanel}
        loading={loading}
        onInfoPanel={setInfoPanel}
        onNewAnalysis={startNewAnalysis}
      />
      <WorkflowRail active={result ? 'Evidence' : 'Issue'} />

      {!result ? (
        <AnalysisForm
          issueUrl={issueUrl}
          pullRequestUrl={pullRequestUrl}
          loading={loading}
          error={error}
          onIssueUrlChange={setIssueUrl}
          onPullRequestUrlChange={setPullRequestUrl}
          onAnalyze={analyzePublicUrls}
          onSample={loadSample}
        />
      ) : (
        <main className={`analysis-workspace${sourceCollapsed ? ' source-collapsed' : ''}`} id="analysis">
          <SourceRail
            result={result}
            issueUrl={analyzedSources.issueUrl}
            pullRequestUrl={analyzedSources.pullRequestUrl}
            isSample={isSample}
            collapsed={sourceCollapsed}
            onToggle={() => setSourceCollapsed((value) => !value)}
          />

          <div className="analysis-main">
            <section className="analysis-title">
              <h1>Does this pull request keep every promise?</h1>
              <p>Acceptance criteria mapped against visible diffs, test/check signals, documentation changes, and PR context.</p>
            </section>
            <AnalysisGuardrails items={result.guardrails} />
            <CriteriaTable assessments={result.assessments} selectedId={selectedAssessment?.criterion.id ?? ''} onSelect={setSelectedId} />
            <MaintainerBrief result={result} />
          </div>

          {selectedAssessment && <EvidenceInspector assessment={selectedAssessment} index={selectedIndex} />}
        </main>
      )}

      {infoPanel && <InfoPanel kind={infoPanel} onClose={() => setInfoPanel(null)} />}
    </div>
  );
}
