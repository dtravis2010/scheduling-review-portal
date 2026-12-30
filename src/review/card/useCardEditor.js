// useCardEditor.js — the state behind one card's editor: open, change, save
// (with its follow-up writes to the matching card) and close.
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildCardHTML, buildCRCardHTML } from '../../cardBuilder';
import { parseCard, parseCRCard } from '../../cardParser';
import { describeEditorChanges } from '../../editor/changes';
import { facilityLabel } from '../../lookup/liveExams';
import { compareRebuild } from '../../publish/roundTrip';
import {
  approvalWho, cardKind, cardLabel, discardConfirmText, otherPage, plainError, sameEditorState,
} from '../../reviewHelpers';
import { confirmDialog, toast } from '../../ui/feedback';
import { LINKS_NOT_READY_MSG } from '../shared';
import { planSave } from './savePlan';

const FIELD = { SCH: 'Scheduling_x0020_Instructions', CR: 'Clinical_x0020_Review_x0020_Notes' };
const build = (page, data, links) => (page === 'SCH' ? buildCardHTML(data, links) : buildCRCardHTML(data, links));

const NO_CHANGES = [];

// The stored card as an editor value, or null when its layout can't be read.
const readForEditing = (html, page, examName) => {
  try {
    const parsed = page === 'SCH' ? parseCard(html) : parseCRCard(html);
    // Pre-fill the exam name if the parser missed it.
    if (!parsed.procedureName) parsed.procedureName = examName;
    return parsed;
  } catch (e) {
    console.error('Parser error:', e);
    return null;
  }
};

export const useCardEditor = (props) => {
  const { group, page, item, contentHTML, entityLinks, startInEdit } = props;
  const examName = group.baseName;
  const cantOpen = `This card's layout couldn't be opened in the editor. Nothing was changed. Tell the portal owner it is ${cardLabel(examName, page)}.`;

  // startInEdit opens the editor on first mount only.
  const [first] = useState(() => (startInEdit && item ? { value: readForEditing(contentHTML, page, examName) } : null));
  const [value, setValue] = useState(first?.value ?? null);
  // What the editor held when it opened (or after the last good save), to skip
  // no-op saves, and the stored card at that point, to spot other people's edits.
  const [start, setStart] = useState(() => (first?.value ? structuredClone(first.value) : null));
  const baseHtml = useRef(contentHTML);
  // The facility answers as last saved, to see which ones this edit changed.
  const savedMatrix = useRef(first?.value?.entityMatrix || []);

  const [openError, setOpenError] = useState(first && !first.value ? cantOpen : '');
  const [error, setError] = useState('');
  // 'idle' | 'saving' | 'slow' | 'saved'
  const [phase, setPhase] = useState('idle');
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // The question before a save doesn't stop the page, so the stored cards can
  // change while it is open. Saves read what is current, not what was drawn.
  const latest = useRef({ ...props, value });
  useEffect(() => { latest.current = { ...props, value }; });

  const isOpen = !!value;
  const changed = isOpen && !sameEditorState(value, start);
  const changes = useMemo(() => (changed ? describeEditorChanges(start, value, page) : NO_CHANGES), [changed, start, value, page]);
  // A card whose facility links are out of date can be saved without other
  // edits, to refresh the links (the export notice tells supervisors to).
  const linksStale = useMemo(() => {
    if (!start || !item) return false;
    try { return compareRebuild(item, entityLinks).linksChanged; } catch { return false; }
  }, [start, item, entityLinks]);
  const dirty = changed || (isOpen && linksStale);

  const open = () => {
    const parsed = readForEditing(contentHTML, page, examName);
    setOpenError(parsed ? '' : cantOpen);
    if (!parsed) return;
    baseHtml.current = contentHTML;
    savedMatrix.current = parsed.entityMatrix || [];
    setValue(parsed);
    setStart(structuredClone(parsed));
    setError('');
    setPhase('idle');
  };

  const close = () => {
    setValue(null);
    setStart(null);
    setError('');
    setPhase('idle');
  };

  const discard = async () => {
    if (busy.current) return;
    if (changed && !(await confirmDialog(discardConfirmText(examName, page, changes)))) return;
    close();
  };

  // Plans the save and asks about its consequences. If they change while the
  // question is open (someone else saved, approved…), asks again with the new
  // ones. Returns the agreed plan, or null.
  const agreeOnPlan = async (snapshot) => {
    let agreed = null;
    for (;;) {
      const plan = planSave({
        ...latest.current, examName, value: snapshot, start, savedMatrix: savedMatrix.current, baseHtml: baseHtml.current,
      });
      const asked = JSON.stringify(plan.question);
      if (!plan.question || asked === agreed) return plan;
      if (!(await confirmDialog(plan.question)) || !mounted.current) return null;
      agreed = asked;
    }
  };

  // Saves the edit. Returns true when everything landed (or there was nothing
  // to save), false otherwise.
  const save = async () => {
    if (!value || busy.current) return false;
    // Nothing changed since the editor opened (or since the last save): don't
    // rewrite the card. A rebuild would change its hash and end approvals.
    if (!dirty) return true;
    if (!latest.current.entityLinksReady) {
      setError(LINKS_NOT_READY_MSG);
      return false;
    }
    busy.current = true;
    const snapshot = value;
    let slowTimer;
    let landed = false;
    try {
      const plan = await agreeOnPlan(snapshot);
      if (!plan) return false;
      const { entityLinks: links, sibling, siblingPublishState, onSaveProcedureContent, onUpdateReview } = latest.current;
      const { syncPlan, oosSiblingParsed } = plan;
      const sibPage = otherPage(page);
      const sibKind = cardKind(sibPage);

      setPhase('saving');
      setError('');
      slowTimer = setTimeout(() => setPhase('slow'), 8000);
      try {
        const newHTML = build(page, snapshot, links);
        await onSaveProcedureContent(item.Procedure, FIELD[page], newHTML);
        baseHtml.current = newHTML;
      } catch (e) {
        console.error(e);
        setError(`Couldn't save ${cardLabel(examName, page)}. ${plainError(e)}`);
        return false;
      }

      // Follow-up writes: this card is already saved, so say exactly what did
      // not land instead of a single "Save failed".
      const problems = [];
      const notes = [];
      const sibApprovalNote = plan.siblingApproved ? ` Its approval (${approvalWho(siblingPublishState)}) no longer applies.` : '';
      if (syncPlan) {
        const places = syncPlan.updated.map(facilityLabel).join(', ');
        try {
          const sibData = { ...syncPlan.sibParsed, procedureName: syncPlan.sibParsed.procedureName || examName, entityMatrix: syncPlan.matrix };
          await onSaveProcedureContent(sibling.Procedure, FIELD[sibPage], build(sibPage, sibData, links));
          notes.push(`Also updated on the ${sibKind}: ${places}.${sibApprovalNote}`);
          savedMatrix.current = snapshot.entityMatrix || [];
        } catch (e) {
          console.error(e);
          problems.push(`Saved this card, but couldn't update the ${sibKind}, so the two may now disagree about ${places}. Choose Save again to retry. ${plainError(e)}`);
        }
      } else {
        savedMatrix.current = snapshot.entityMatrix || [];
      }

      if (oosSiblingParsed) {
        try {
          const sibData = {
            ...oosSiblingParsed,
            procedureName: oosSiblingParsed.procedureName || examName,
            outOfScope: true,
            outOfScopeReason: snapshot.outOfScopeReason || '',
          };
          await onSaveProcedureContent(sibling.Procedure, FIELD[sibPage], build(sibPage, sibData, links));
          notes.push(`The ${sibKind} is now out of scope with the same reason.${sibApprovalNote}`);
        } catch (e) {
          console.error(e);
          problems.push(`Saved this card, but couldn't mark the ${sibKind} out of scope. Choose Save again to retry. ${plainError(e)}`);
        }
      }
      // An out-of-scope exam needs no review attention, so both cards are marked
      // Review done, only on the first switch to out of scope and never
      // unmarked. The write merges, so existing comments stay.
      if (plan.oosFirstTime) {
        const baseId = examName.replace(/\//g, '-');
        try {
          await onUpdateReview(`${baseId}_SCH`, { isFinished: true }, `${examName}_SCH`);
          await onUpdateReview(`${baseId}_CR`, { isFinished: true }, `${examName}_CR`);
          notes.push('Both cards are marked Review done.');
        } catch (e) {
          console.error(e);
          problems.push(`Saved, but couldn't mark both cards Review done. Tick it on each card. ${plainError(e)}`);
        }
      }

      if (plan.thisApproved) notes.push('This card needs approving again before it can be sent to SharePoint.');
      if (problems.length) {
        // `start` is left as it was, so Save stays available for a retry.
        setError([...problems, ...notes].join('\n'));
        return false;
      }
      setStart(structuredClone(snapshot));
      landed = true;
      toast([`Saved ${cardLabel(examName, page)}.`, ...notes].join('\n'), { tone: 'ok', duration: notes.length ? 12000 : undefined });
      return true;
    } finally {
      clearTimeout(slowTimer);
      busy.current = false;
      setPhase(landed ? 'saved' : 'idle');
    }
  };

  const saveAndClose = async () => {
    const saving = value;
    if (!(await save())) return;
    // Anything typed while the save was on its way isn't saved yet: stay open.
    if (sameEditorState(latest.current.value, saving)) close();
  };

  return {
    isOpen, value, setValue, start, changed, dirty, changes, phase, error, openError,
    saving: phase === 'saving' || phase === 'slow',
    open, discard, save, saveAndClose,
  };
};
