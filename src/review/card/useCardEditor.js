// useCardEditor.js — the state behind one card's editor: open, change, save
// (with its follow-up writes to the matching card) and close.
import { useEffect, useMemo, useRef, useState } from 'react';
import { facilityAnswersNotOnCard, markFacilitiesNotSet } from '../../cardLayout';
import { readCard } from '../../cardRead';
import { describeEditorChanges } from '../../editor/changes';
import { facilityLabel } from '../../lookup/liveExams';
import { canonicalText, portalCardHtml } from '../../publish/canonical';
import { linkTargets } from '../../publish/roundTrip';
import {
  approvalWho, cardKind, cardLabel, discardConfirmText, otherPage, plainError, sameEditorState,
} from '../../reviewHelpers';
import { confirmDialog, toast } from '../../ui/feedback';
import { LINKS_NOT_READY_MSG } from '../shared';
import { buildCard, planSave, readSibling } from './savePlan';
import { dropStaleWording, staleWordingEntities } from '../../performsText';

const FIELD = { SCH: 'Scheduling_x0020_Instructions', CR: 'Clinical_x0020_Review_x0020_Notes' };

const NO_CHANGES = [];
const SAME = { linksChanged: false, textChanged: false };

// How the stored card would differ if it were saved again with no edits.
const rebuildDiff = (item, page, links) => {
  try {
    const stored = portalCardHtml(item);
    const rebuilt = buildCard(page, readCard(page, stored), links);
    return {
      linksChanged: linkTargets(stored).join('\n') !== linkTargets(rebuilt).join('\n'),
      textChanged: canonicalText(stored) !== canonicalText(rebuilt),
    };
  } catch {
    return SAME;
  }
};

// The stored card as an editor value, or null when its layout can't be read.
const readForEditing = (html, page, examName) => {
  try {
    const parsed = readCard(page, html);
    // Pre-fill the exam name if the parser missed it.
    if (!parsed.procedureName) parsed.procedureName = examName;
    return parsed;
  } catch (e) {
    console.error('Parser error:', e);
    return null;
  }
};

export const useCardEditor = (props) => {
  const { group, page, item, sibling, contentHTML, entityLinks, startInEdit } = props;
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

  // Nothing on the stored card gives its facility answers, so the editor's answers were filled in by the
  // parser. Stays true until answers have been stored on the card.
  const [assumed, setAssumed] = useState(() => facilityAnswersNotOnCard(contentHTML, first?.value));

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
  const rebuild = useMemo(() => (start && item ? rebuildDiff(item, page, entityLinks) : SAME), [start, item, page, entityLinks]);
  const dirty = changed || (isOpen && rebuild.linksChanged);
  // No facility table on the matching card: changed answers are not copied to it.
  const siblingNoList = useMemo(() => {
    if (!isOpen || !sibling) return false;
    try { return readSibling(page, sibling).noList; } catch { return false; }
  }, [isOpen, page, sibling]);

  const open = () => {
    const parsed = readForEditing(contentHTML, page, examName);
    setOpenError(parsed ? '' : cantOpen);
    if (!parsed) return;
    baseHtml.current = contentHTML;
    savedMatrix.current = parsed.entityMatrix || [];
    setAssumed(facilityAnswersNotOnCard(contentHTML, parsed));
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
        ...latest.current, examName, value: snapshot, start, assumed, savedMatrix: savedMatrix.current, baseHtml: baseHtml.current,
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
    const stale = staleWordingEntities(snapshot);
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
        // Built without dropped words, so they aren't kept in an out-of-scope
        // card's hidden copy of its answers either.
        const newHTML = buildCard(page, markFacilitiesNotSet(dropStaleWording(snapshot, stale), assumed), links);
        await onSaveProcedureContent(item.Procedure, FIELD[page], newHTML);
        baseHtml.current = newHTML;
        // Words that went with a changed answer are off the stored card now:
        // forget them at once (even if a follow-up write fails), so changing
        // the answer back later can't bring them back. Edits typed while the
        // save was on its way are kept.
        if (stale.size) setValue((v) => dropStaleWording(v, stale));
        // An out-of-scope card shows no facility answers, so none are stored yet.
        if (!snapshot.outOfScope) setAssumed(false);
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
          await onSaveProcedureContent(sibling.Procedure, FIELD[sibPage], buildCard(sibPage, sibData, links));
          notes.push(`Also updated on the ${sibKind}: ${places}.${sibApprovalNote}`);
          savedMatrix.current = snapshot.entityMatrix || [];
        } catch (e) {
          console.error(e);
          problems.push(`Saved this card, but couldn't update the ${sibKind}, so the two may now disagree about ${places}. Choose Save again to retry. ${plainError(e)}`);
        }
      } else {
        savedMatrix.current = snapshot.entityMatrix || [];
      }

      if (plan.notCopied.length) {
        notes.push(`Not copied to the ${sibKind}, which has no facility table: ${plan.notCopied.map(facilityLabel).join(', ')}. Set its answers on that card.`);
      }

      if (oosSiblingParsed) {
        try {
          const sibData = {
            ...oosSiblingParsed,
            procedureName: oosSiblingParsed.procedureName || examName,
            outOfScope: true,
            outOfScopeReason: snapshot.outOfScopeReason || '',
          };
          await onSaveProcedureContent(sibling.Procedure, FIELD[sibPage], buildCard(sibPage, sibData, links));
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
      if (stale.size) savedMatrix.current = dropStaleWording(snapshot, stale).entityMatrix || [];
      setStart(structuredClone(dropStaleWording(snapshot, stale)));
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
    const stale = staleWordingEntities(saving);
    if (!(await save())) return;
    // Anything typed while the save was on its way isn't saved yet: stay open.
    // Clearing the dropped words after the save is not such an edit.
    if (sameEditorState(dropStaleWording(latest.current.value, stale), dropStaleWording(saving, stale))) close();
  };

  return {
    isOpen, value, setValue, start, changed, dirty, changes, phase, error, openError, assumed, siblingNoList,
    // An old-layout card, for reading while its editor is open: its facility
    // text is not carried into the form.
    oldCardHtml: assumed && !start?.outOfScope ? contentHTML : '',
    // Saving without edits would do more than refresh the facility links.
    rebuilds: assumed || rebuild.textChanged,
    saving: phase === 'saving' || phase === 'slow',
    open, discard, save, saveAndClose,
  };
};
