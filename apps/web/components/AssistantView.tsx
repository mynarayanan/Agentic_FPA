import type { AssistantData } from '../lib/loaders';
import { monthLabel } from '../lib/format';
import { PeriodEntityForm } from './Controls';
import { AgentTeam } from './AgentTeam';
import { AssistantChat } from './AssistantChat';

import { PageHeader } from './ui';

export function AssistantView({ data }: { data: AssistantData }) {
  return (
    <>
      <PageHeader eyebrow="Finance / Assistant" title="Finance assistant">
        Ask about {monthLabel(data.period)}. Every number in an answer comes from the calculation
        engine.
      </PageHeader>
      <PeriodEntityForm
        controls={data.controls}
        period={data.period}
        entity={data.entity}
        action="/assistant"
      />
      <div className="card">
        <div className="card-head">
          <div>
            <div className="eyebrow">Ask a question</div>
            <h2>Ask about {monthLabel(data.period)}</h2>
          </div>
        </div>
        <AssistantChat period={data.period} entity={data.entity} />
      </div>
      <AgentTeam />
    </>
  );
}
