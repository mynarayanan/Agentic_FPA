import { AGENTS } from '@fpa/narrative';
import { Section } from './ui';

/** The specialist agents behind the assistant: what each owns and which data it reads. */
export function AgentTeam() {
  return (
    <Section eyebrow="Finance AI Studio" title="The specialist agents">
      <p className="muted">
        A supervisor routes each question to one or two of these by fixed rules. Each agent receives
        only the figures the engine calculated for its own area, so none of them can invent a
        number.
      </p>
      <div className="grid grid-3 agent-grid">
        {AGENTS.map((a) => (
          <div className="card agent-card" key={a.id}>
            <h3>{a.name}</h3>
            <p>{a.job}</p>
            <p className="muted">Reads: {a.data.join(', ')}</p>
            <a href={a.screen}>Open its screen</a>
          </div>
        ))}
      </div>
    </Section>
  );
}
