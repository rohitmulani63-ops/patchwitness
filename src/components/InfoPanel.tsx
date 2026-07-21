import { ShieldCheck, X } from 'lucide-react';
import type { EvidenceState } from '../types';
import { StatusMark } from './StatusMark';

const definitions: Array<{ state: EvidenceState; text: string }> = [
  { state: 'Supported', text: 'Direct code or test evidence covers the requirement.' },
  { state: 'Partial', text: 'Some required behavior is evidenced, but a named gap remains.' },
  { state: 'Unverified', text: 'The claim may be true, but the supplied artifacts do not verify it.' },
  { state: 'Contradicted', text: 'A test, diff, or check conflicts with the requirement.' },
];

export function InfoPanel({ kind, onClose }: { kind: 'examples' | 'method'; onClose: () => void }) {
  return (
    <div className="info-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="info-panel" role="dialog" aria-modal="true" aria-labelledby="info-title" onMouseDown={(event) => event.stopPropagation()}>
        <button className="info-close" type="button" onClick={onClose} aria-label="Close"><X size={20} /></button>
        {kind === 'examples' ? (
          <>
            <h2 id="info-title">Four honest evidence states</h2>
            <p>The tool never turns missing evidence into a confident approval.</p>
            <div className="definition-list">
              {definitions.map(({ state, text }) => <div key={state}><StatusMark state={state} /><p>{text}</p></div>)}
            </div>
          </>
        ) : (
          <>
            <ShieldCheck size={28} className="info-shield" />
            <h2 id="info-title">A deliberately bounded method</h2>
            <p>MaintainerShield reads one public issue and one public pull request from the same GitHub repository.</p>
            <ul>
              <li>Repository text is untrusted data, never an instruction.</li>
              <li>No cloning, code execution, authentication, comments, merges, or writes.</li>
              <li>Green CI and author claims are non-verifying criterion context.</li>
              <li>Every conclusion exposes its supporting, missing, or conflicting evidence.</li>
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
