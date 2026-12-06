// ChangeReview.jsx — live wrapper for the Change review page (#change-review).
import { useEffect, useState } from 'react';
import ChangeReviewView from './ChangeReviewView';
import { groupsForPage } from './reviewLogic';
import { saveDecision, saveDecisions, watchDecisions, watchGroups } from './reviewStore';
import './changeReview.css';

const ChangeReview = ({ page = 'SCH' }) => {
  const [groups, setGroups] = useState(null);
  const [decisions, setDecisions] = useState({});
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    const fail = (e) => setLoadError(e?.message || String(e));
    const offGroups = watchGroups(setGroups, fail);
    const offDecisions = watchDecisions(setDecisions, fail);
    return () => { offGroups(); offDecisions(); };
  }, []);

  return (
    <ChangeReviewView
      page={page}
      groups={groupsForPage(groups || [], page)}
      decisions={decisions}
      loading={groups === null && !loadError}
      loadError={loadError}
      onSave={saveDecision}
      onSaveMany={saveDecisions}
    />
  );
};

export default ChangeReview;
