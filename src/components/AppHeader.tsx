import { Plus, X } from 'lucide-react';
import brandMark from '../assets/brand-mark.svg';

type InfoPanel = 'examples' | 'method' | null;

export function AppHeader({
  infoPanel,
  loading,
  onInfoPanel,
  onNewAnalysis,
}: {
  infoPanel: InfoPanel;
  loading: boolean;
  onInfoPanel: (panel: InfoPanel) => void;
  onNewAnalysis: () => void;
}) {
  return (
    <header className="app-header">
      <button className="brand" type="button" onClick={() => onInfoPanel(null)} aria-label="PatchWitness home">
        <span className="brand-mark-frame" aria-hidden="true">
          <img src={brandMark} alt="" />
        </span>
        <span>PatchWitness</span>
      </button>

      <nav className="top-nav" aria-label="Primary navigation">
        <button className={!infoPanel ? 'active' : ''} type="button" onClick={() => onInfoPanel(null)}>
          Analyze
        </button>
        <button className={infoPanel === 'examples' ? 'active' : ''} type="button" onClick={() => onInfoPanel('examples')}>
          Examples
        </button>
        <button className={infoPanel === 'method' ? 'active' : ''} type="button" onClick={() => onInfoPanel('method')}>
          Method
        </button>
      </nav>

      <button className="new-analysis-button" type="button" disabled={loading} onClick={onNewAnalysis}>
        <Plus size={18} strokeWidth={2.2} />
        <span>New analysis</span>
      </button>

      {infoPanel && (
        <button className="mobile-close-panel" type="button" onClick={() => onInfoPanel(null)} aria-label="Close information panel">
          <X size={20} />
        </button>
      )}
    </header>
  );
}
