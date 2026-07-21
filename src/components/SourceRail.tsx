import { ExternalLink, FileText, GitPullRequest, PanelLeftClose } from 'lucide-react';
import type { AnalysisResult } from '../types';

export function SourceRail({
  result,
  issueUrl,
  pullRequestUrl,
  isSample,
  collapsed,
  onToggle,
}: {
  result: AnalysisResult;
  issueUrl: string;
  pullRequestUrl: string;
  isSample: boolean;
  collapsed: boolean;
  onToggle: () => void;
}) {
  if (collapsed) {
    return (
      <aside className="source-rail collapsed">
        <button type="button" onClick={onToggle} aria-label="Expand source rail"><PanelLeftClose size={18} /></button>
      </aside>
    );
  }

  const sourceButton = (url: string) => isSample ? (
    <span className="source-fixture"><FileText size={14} /> Synthetic fixture</span>
  ) : (
    <a className="source-link" href={url} target="_blank" rel="noreferrer">
      <ExternalLink size={14} /> View on GitHub
    </a>
  );

  return (
    <aside className="source-rail" aria-label="Analysis sources">
      <div className="source-block">
        <span className="source-label">ISSUE #{result.subject.issueNumber}</span>
        <span className="source-icon"><FileText size={20} /></span>
        <h2>{result.subject.issueTitle}</h2>
        {sourceButton(issueUrl)}
      </div>

      <div className="source-block">
        <span className="source-label">PULL REQUEST #{result.subject.pullRequestNumber}</span>
        <span className="source-icon"><GitPullRequest size={20} /></span>
        <h2>{result.subject.pullRequestTitle}</h2>
        {sourceButton(pullRequestUrl)}
      </div>

      <button className="collapse-source" type="button" onClick={onToggle}>
        <PanelLeftClose size={17} /> Collapse
      </button>
    </aside>
  );
}
