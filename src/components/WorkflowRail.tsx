import { ArrowRight } from 'lucide-react';

const stages = ['Issue', 'Criteria', 'Evidence', 'Decision'];

export function WorkflowRail({ active = 'Evidence' }: { active?: (typeof stages)[number] }) {
  return (
    <div className="workflow-rail" aria-label="Analysis workflow">
      {stages.map((stage, index) => (
        <div className="workflow-item" key={stage}>
          <span className={stage === active ? 'active' : ''}>{stage}</span>
          {index < stages.length - 1 && <ArrowRight size={20} aria-hidden="true" />}
        </div>
      ))}
    </div>
  );
}
