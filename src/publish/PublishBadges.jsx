// PublishBadges.jsx — says, in plain words, where one card stands between the
// portal and SharePoint. An approval is tied to the card's content hash, so any
// later edit ends it without anyone clearing it.
import { approvalWho } from '../reviewHelpers';
import { cardPublishStatus } from './changes';

export default function PublishBadges({ hash, state }) {
  if (!hash) return null;
  const st = cardPublishStatus(hash, state);
  return (
    <>
      {st.changed && !st.ready && (
        <span className="ui-chip ui-chip--attention">
          {st.neverPublished ? 'Not sent yet' : 'Changed since it was last sent'}
        </span>
      )}
      {st.ready && <span className="ui-chip ui-chip--ok">Approved to send by {approvalWho(state)}</span>}
      {!st.changed && !st.neverPublished && <span className="ui-chip ui-chip--info">Up to date in SharePoint</span>}
      {st.approvalVoid && (
        <span className="ui-chip ui-chip--problem">Approval no longer applies: the card was edited after it was approved</span>
      )}
    </>
  );
}
