import { Check, Clipboard, Files } from 'lucide-react';
import { useState } from 'react';
import type { AnalysisResult } from '../types';

function briefAsText(result: AnalysisResult) {
  const { brief, assessments, topFiles } = result;
  return [
    `MaintainerShield review — ${result.subject.repository}#${result.subject.pullRequestNumber}`,
    '',
    brief.headline,
    brief.summary,
    '',
    ...assessments.map((assessment) => `- ${assessment.state}: ${assessment.criterion.title} — ${assessment.rationale}`),
    '',
    `Inspect first: ${topFiles.map((file) => file.path).join(', ') || 'No files identified'}`,
    ...brief.nextActions.map((action) => `Next: ${action}`),
    '',
    'Generated from visible evidence. Unverified is not the same as satisfied.',
  ].join('\n');
}

export function MaintainerBrief({ result }: { result: AnalysisResult }) {
  const [copied, setCopied] = useState(false);

  const copyBrief = async () => {
    const text = briefAsText(result);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section className="maintainer-brief" aria-labelledby="brief-heading">
      <div className="brief-copy">
        <h2 id="brief-heading">Maintainer brief</h2>
        <div className="count-line">
          <span className="count-supported">{result.counts.Supported} supported</span><i>·</i>
          <span className="count-partial">{result.counts.Partial} partial</span><i>·</i>
          <span className="count-contradicted">{result.counts.Contradicted} contradicted</span><i>·</i>
          <span>{result.counts.Unverified} unverified</span>
        </div>
        <p>{result.brief.summary}</p>
      </div>

      <div className="brief-actions">
        <div className="inspect-files">
          <Files size={16} />
          <span>Inspect first</span>
          <strong>{result.topFiles.slice(0, 3).map((file) => file.path).join(' · ') || 'No files identified'}</strong>
        </div>
        <button className="copy-brief" type="button" onClick={copyBrief}>
          {copied ? <Check size={18} /> : <Clipboard size={18} />}
          {copied ? 'Copied' : 'Copy review brief'}
        </button>
      </div>
    </section>
  );
}
